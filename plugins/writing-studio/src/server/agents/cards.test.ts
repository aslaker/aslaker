// @vitest-environment node
// Suggestion cards and Restore through the /__studio routes: a real repo, a
// local bare remote, a gh stub and a stub of the Agent SDK's query().
import { chmod, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { Askable, Card, CardEvent, CardsView } from "../../shared/cards.ts";
import type { HistoryRow } from "../../shared/history.ts";
import type { PostFiles } from "../../shared/post.ts";
import { trailerReport } from "../../../../../scripts/trailer-report.mjs";
import type { SaveResult } from "../saver.ts";
import { makeStudioRepo, type StudioRepo } from "../git-fixtures.ts";
import { fakeClaude, serveAgents, untilStopped, type FakeClaude } from "./agent-fixtures.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const FRONT = '---\ntitle: "A post"  # mine\nstage: draft\npoint: P\naudience: A\n---\n\n';
const BODY = "The first paragraph opens the post.\n\nAgents always leave comments. Nobody reads them.\n\nThe last paragraph closes it.\n";
const PASSAGE = "Agents always leave comments.";
const REPLY = "“Always” claims too much.\n\n<replacement>\nAgents often leave comments.\n</replacement>";
const POST = FRONT + BODY;
const AFTER = POST.replace(PASSAGE, "Agents often leave comments.");
const HUMAN = ["Studio-Author: human", "Studio-Step: revise", "Studio-Post: a"];
const SKEPTIC = ["Studio-Author: agent", "Studio-Agent: skeptic", "Studio-Setting: claude/sonnet · high", "Studio-Step: revise", "Studio-Post: a"];

async function setup(text = POST, options: Parameters<typeof serveAgents>[2] = {}) {
	const repo = await makeStudioRepo({ files: { "posts/a/post.md": text, "posts/b/post.md": POST } });
	cleanups.push(repo.cleanup);
	const claude = fakeClaude();
	claude.state.scripts = { skeptic: REPLY };
	const studio = await serveAgents(repo, claude, options);
	cleanups.push(studio.close, studio.settle);

	const begin = (request: object, files?: PostFiles, where: { slug?: string; base?: string } = {}) => studio.begin<CardEvent>(request, files, { ...where, route: "ask" });
	/** What the page sends for `passage`, in the body with the edits. */
	const about = (passage = PASSAGE, agent: Askable = "skeptic", file = text) => ({ agent, from: file.slice(FRONT.length).indexOf(passage), text: passage });
	return {
		repo,
		claude,
		studio,
		begin,
		about,
		/** Asks to the end, and gives the last card. */
		async ask(request: object = about(), files?: PostFiles, where?: Parameters<typeof begin>[2]) {
			const asked = await begin(request, files, where);
			await asked.done;
			const cards = asked.events.flatMap((e) => (e.type === "card" ? [e.data.card] : []));
			return { ...asked, card: cards.at(-1)!, first: cards[0]! };
		},
		cards: async () => (await studio.call<CardsView>("GET", "/posts/a/cards")).body.cards,
		async send<T = SaveResult & { error?: string; code?: string }>(route: string, files: PostFiles = {}, extra: object = {}) {
			return studio.call<T>("POST", `/posts/a/${route}`, { base: (await studio.view()).contentHash, files, ...extra });
		},
		head: async () => (await repo.git("rev-parse", "HEAD")).trim(),
	};
}
const subjects = async (repo: StudioRepo) => (await repo.log()).map((c) => c.subject);
const streaming = (claude: FakeClaude) => vi.waitFor(() => expect(claude.calls.length).toBeGreaterThan(0), { timeout: 10_000 });

describe("asking about a selection", () => {
	it("commits unsaved edits as human, then answers with a card that survives a reload (REQ-44.2, REQ-44.3, INV-3)", async () => {
		const { repo, claude, about, ask, cards } = await setup();
		const edited = POST.replace("opens the post", "opens this post");
		const { events, first, card } = await ask(about(PASSAGE, "skeptic", edited), { "post.md": edited });

		expect(await repo.log()).toEqual([{ subject: "Save a before skeptic", trailers: HUMAN, paths: ["posts/a/post.md"] }]);
		const sha = (await repo.git("rev-parse", "HEAD")).trim();
		expect(first).toMatchObject({ agent: "skeptic", outcome: "running", gate: sha, anchor: { text: PASSAGE, from: edited.indexOf(PASSAGE) - FRONT.length } });
		expect(card).toMatchObject({ id: first.id, outcome: "done", reason: "“Always” claims too much.", replacement: "Agents often leave comments.", gate: sha, setting: { provider: "claude", model: "sonnet", effort: "high" } });
		expect(events.map((e) => e.type).filter((t, i, all) => t !== all[i - 1])).toEqual(["card", "start", "reset", "delta", "card", "done"]);
		expect(await cards()).toEqual([card]);

		const [{ prompt, options }] = claude.of("skeptic") as [FakeClaude["calls"][number]];
		expect(prompt).toContain(`<selection>\n${PASSAGE}\n</selection>`);
		expect(prompt).toContain("opens this post");
		expect(options.resume).toBeUndefined();
		expect((options.systemPrompt as { append: string }).append).toContain("<replacement>");
		expect(await repo.git("status", "--porcelain")).not.toContain(".studio");
	});

	it("tells the agent which copy is meant when the words are there twice", async () => {
		const text = `${FRONT}- Yes\n- Yes\n- Yes\n`;
		const { claude, ask } = await setup(text);
		await ask({ agent: "skeptic", from: 8, text: "Yes" });
		expect(claude.of("skeptic")[0]!.prompt).toContain("- Yes\n- [the passage]\n- Yes");
	});

	it("runs nothing on its own in Revise, and refuses a turn there (REQ-44)", async () => {
		const { claude, studio, send } = await setup();
		await send("save", { "post.md": POST.replace("closes it", "ends it") });
		const { status, error } = await studio.turn({ message: "Go", target: "all" });
		expect([status, error?.error]).toEqual([409, "Agents work in Shape and Draft"]);
		expect(claude.calls).toEqual([]);
	});

	it("refuses to move on to Finish without text (REQ-12.4)", async () => {
		const { send, studio } = await setup(FRONT);
		expect(await send("step", {}, { to: "finish" })).toMatchObject({ status: 409, body: { error: "Needs text in post.md" } });
		expect((await studio.view()).step).toBe("revise");
	});

	it.each([
		["no block", "Just a thought.", "Just a thought."],
		["two blocks", "Why.\n<replacement>A</replacement><replacement>B</replacement>", "Why."],
	])("makes a reply with %s an error card, and Retry replaces it (REQ-44.3)", async (_name, reply, reason) => {
		const { claude, ask, cards, send } = await setup();
		claude.state.scripts = { skeptic: reply };
		const { card } = await ask();
		expect(card).toMatchObject({ outcome: "error", reason, error: expect.stringContaining("exactly one replacement") });
		expect((await send(`cards/${card.id}/accept`)).status).toBe(409);

		claude.state.scripts = { skeptic: REPLY };
		const again = await ask({ retry: card.id });
		expect(again.card).toMatchObject({ id: card.id, outcome: "done" });
		expect(await cards()).toEqual([again.card]);
		expect((await ask({ retry: card.id })).status).toBe(409);
	});

	it("keeps a repeated passage as a card without a change", async () => {
		const { claude, ask, send, repo } = await setup();
		claude.state.scripts = { skeptic: `It holds up.\n<replacement>\n${PASSAGE}\n</replacement>` };
		const { card } = await ask();
		expect(card).toMatchObject({ outcome: "done", reason: "It holds up.", replacement: PASSAGE });
		expect((await send(`cards/${card.id}/accept`)).status).toBe(409);
		expect(await repo.log()).toEqual([]);
	});

	it("says a failure and a bad setting on the card, and sends nothing for the bad setting", async () => {
		const { repo, claude, studio, ask, about } = await setup();
		claude.state.scripts = { skeptic: new Error("Overloaded") };
		expect((await ask()).card).toMatchObject({ outcome: "error", error: expect.stringContaining("Overloaded"), setting: { model: "sonnet" } });
		const before = claude.calls.length;
		await repo.write(".studio/agents.json", '{"agents": {"editor": {"provider": "openai", "model": "x", "effort": "high"}}}');
		const { card } = await ask(about(PASSAGE, "editor"));
		expect(card).toMatchObject({ outcome: "error", error: expect.stringContaining("unknown provider 'openai'") });
		expect(card.setting).toBeUndefined();
		expect(claude.calls).toHaveLength(before);
		await studio.override({ editor: { provider: "codex", model: "m", effort: "high" } });
		expect((await ask({ retry: card.id })).card).toMatchObject({ outcome: "error", error: expect.stringContaining("proof:codex") });
	});

	it("stops, refuses anything else meanwhile, and lets Adam save (REQ-13)", async () => {
		const { repo, claude, studio, begin, about, send, cards, head } = await setup();
		claude.state.scripts = { skeptic: untilStopped("Half a thou") };
		const asked = await begin(about());
		await streaming(claude);
		expect((await studio.call<CardsView>("GET", "/posts/a/cards")).body).toEqual({ cards: [], running: true });
		const sha = await head();
		for (const [route, extra] of [["step", { to: "finish" }], ["restore", { sha }], ["cards/x/accept", {}]] as const) {
			expect(await send(route, {}, extra)).toMatchObject({ status: 409, body: { code: "busy" } });
		}
		expect((await begin(about())).status).toBe(409);
		expect((await send("save", { "post.md": POST.replace("closes it", "ends it") })).status).toBe(200);
		expect((await studio.call("POST", "/posts/a/stop", { agent: "skeptic" })).body).toEqual({ stopped: true });
		await asked.done;
		expect(await cards()).toMatchObject([{ outcome: "stopped", reason: "Half a thou" }]);
		expect(await subjects(repo)).toEqual(["Save a"]);
	});

	it("counts a closed tab as Stop, and a slow reply as an error", async () => {
		const { claude, begin, about, cards, ask } = await setup(POST, { limits: { drafter: 60_000, others: 300 } });
		claude.state.scripts = { skeptic: untilStopped("Hm"), drafter: untilStopped("Hm") };
		const asked = await begin(about(PASSAGE, "drafter"));
		await streaming(claude);
		asked.leave();
		await vi.waitFor(async () => expect(await cards()).toMatchObject([{ agent: "drafter", outcome: "stopped" }]), { timeout: 10_000 });
		expect((await ask()).card).toMatchObject({ outcome: "error", error: expect.stringContaining("timed out") });
	});

	it("refuses before anything is committed or sent: another post, a stale base, a text that isn't there, Clio (REQ-29.3)", async () => {
		const { repo, claude, ask, about, studio, send } = await setup();
		const edits = { "post.md": `${POST}More.\n` };
		expect((await ask(about(), edits, { slug: "b" })).status).toBe(403);
		expect(await ask(about(), edits, { base: "old" })).toMatchObject({ status: 409, error: { code: "disk-changed" } });
		expect(await ask({ ...about(), from: 3 }, edits)).toMatchObject({ status: 409, error: { error: expect.stringContaining("selected text changed") } });
		for (const request of [{ ...about(), agent: "clio" }, { ...about(), text: "  " }, { ...about(), from: -1 }, {}]) expect((await ask(request, edits)).status).toBe(400);
		await send("step", {}, { to: "draft" });
		expect((await ask(about(), edits)).status).toBe(409);
		expect(claude.calls).toEqual([]);
		expect(await repo.log()).toEqual([]);
		expect(await studio.view()).toMatchObject({ files: { "post.md": POST } });
	});

	it("names a cards file it can't read, and leaves it alone", async () => {
		const { repo, claude, studio, ask, about } = await setup();
		await repo.write(".studio/cards/a.json", "{oops");
		expect(await studio.call("GET", "/posts/a/cards")).toMatchObject({ status: 500, body: { error: expect.stringContaining(".studio/cards/a.json") } });
		// Refused before the gate: nothing is committed or sent.
		expect(await ask(about(), { "post.md": `${POST}More.\n` })).toMatchObject({ status: 500, error: { error: expect.stringContaining(".studio/cards/a.json") }, events: [] });
		expect(await repo.log()).toEqual([]);
		expect(claude.calls).toEqual([]);
		expect(await repo.read(".studio/cards/a.json")).toBe("{oops");
	});
});

describe("accepting a card", () => {
	it("is one agent commit that changes only the passage, and the card goes (REQ-46, REQ-46.1, INV-1, INV-2)", async () => {
		const { repo, studio, ask, send, cards, head } = await setup();
		await repo.write("README.md", "Changed\n");
		await repo.git("add", "README.md");
		const { card } = await ask();
		// The card keeps the setting it ran on.
		await studio.override({ skeptic: { provider: "claude", model: "opus", effort: "max" } });
		const { status, body } = await send(`cards/${card.id}/accept`);

		expect(status).toBe(200);
		expect(body).toMatchObject({ sha: await head(), view: { files: { "post.md": AFTER } } });
		expect(await repo.log()).toEqual([{ subject: "Accept skeptic suggestion on a", trailers: SKEPTIC, paths: ["posts/a/post.md"] }]);
		expect(await repo.read("posts/a/post.md")).toBe(AFTER);
		expect(await cards()).toEqual([]);
		expect((await send(`cards/${card.id}/accept`)).status).toBe(404);
		await studio.settle();
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
	});

	it("commits unsaved edits and what's uncommitted on disk as human first, and follows the passage (INV-3, REQ-45)", async () => {
		const { repo, ask, send } = await setup();
		const { card } = await ask();
		await repo.write("posts/a/notes.md", "By hand\n");
		const edited = POST.replace("The first", "A new line.\n\nThe first");
		expect((await send(`cards/${card.id}/accept`, { "post.md": edited })).status).toBe(200);
		const log = await repo.log();
		expect(log.map((c) => [c.subject, c.trailers[0], c.paths])).toEqual([
			["Accept skeptic suggestion on a", "Studio-Author: agent", ["posts/a/post.md"]],
			["Save a before skeptic", "Studio-Author: human", ["posts/a/notes.md", "posts/a/post.md"]],
		]);
		expect(await repo.git("diff", "-U0", "HEAD~1", "HEAD")).toMatch(/\n-Agents always leave comments\. Nobody reads them\.\n\+Agents often leave comments\. Nobody reads them\.\n$/);
	});

	it("commits the agent's text, then Adam's, for an edited card (REQ-47, REQ-47.1, REQ-56)", async () => {
		const { repo, studio, ask, send } = await setup();
		const { card } = await ask();
		const { body } = await send(`cards/${card.id}/accept`, {}, { edited: "Agents sometimes\nleave comments." });
		expect((await repo.log()).map((c) => [c.subject, c.trailers])).toEqual([["Save a", HUMAN], ["Accept skeptic suggestion on a", SKEPTIC]]);
		expect(await repo.git("show", "HEAD~1:posts/a/post.md")).toBe(AFTER);
		expect(await repo.read("posts/a/post.md")).toBe(POST.replace(PASSAGE, "Agents sometimes\nleave comments."));
		const { body: rows } = await studio.call<HistoryRow[]>("GET", "/posts/a/history");
		expect(rows.map((r) => r.yourEdit)).toEqual([true, false, false]);
		// The learning loop counts the same edits (OKR-3).
		expect((await trailerReport(repo.root)).posts.find((p) => p.slug === "a")).toMatchObject({ humanAfterAgent: 1 });
		expect(rows[0]!.sha).toBe(body.sha);
	});

	it("makes one commit when the edit is the agent's text, in a CRLF file too", async () => {
		const crlf = POST.replaceAll("\n", "\r\n");
		const { repo, claude, ask, send } = await setup(crlf);
		claude.state.scripts = { skeptic: "Split it.\n<replacement>\nAgents leave comments.\n\nOften.\n</replacement>" };
		const body = crlf.slice(FRONT.replaceAll("\n", "\r\n").length);
		const { card } = await ask({ agent: "skeptic", from: body.indexOf(PASSAGE), text: PASSAGE });
		expect((await send(`cards/${card.id}/accept`, {}, { edited: "Agents leave comments.\n\nOften." })).status).toBe(200);
		expect(await subjects(repo)).toEqual(["Accept skeptic suggestion on a"]);
		expect(await repo.read("posts/a/post.md")).toBe(crlf.replace(PASSAGE, "Agents leave comments.\r\n\r\nOften."));
	});

	it("keeps the first commit and the card when Adam's own commit fails, and never applies the text twice (REQ-47)", async () => {
		const { repo, claude, ask, send, cards } = await setup();
		// The passage is still in the suggestion, so its words alone don't tell that it's in.
		claude.state.scripts = { skeptic: `Say why.\n<replacement>\n${PASSAGE} It's a habit.\n</replacement>` };
		const { card } = await ask();
		const hook = path.join(repo.root, ".git/hooks/commit-msg");
		await writeFile(hook, '#!/bin/sh\nif grep -q "^Save a$" "$1"; then echo "no more" >&2; exit 1; fi\n');
		await chmod(hook, 0o755);
		const edited = `${POST}More.\n`;
		const { status, body } = await send(`cards/${card.id}/accept`, { "post.md": edited }, { edited: "Mine." });
		expect(status).toBe(500);
		expect(body).toMatchObject({ code: "half-saved", error: expect.stringContaining("no more") });
		expect(await subjects(repo)).toEqual(["Accept skeptic suggestion on a", "Save a before skeptic"]);
		expect(await repo.read("posts/a/post.md")).toBe(edited.replace(PASSAGE, `${PASSAGE} It's a habit.`));
		expect(await cards()).toEqual([{ ...card, applied: true }]);
		expect((await send(`cards/${card.id}/accept`)).status).toBe(409);
	});

	it("refuses a card whose text changed, in the edits or on disk, and commits nothing (REQ-45.1)", async () => {
		const { repo, ask, send, cards } = await setup();
		const { card } = await ask();
		const changed = POST.replace(PASSAGE, "Agents never leave comments.");
		expect(await send(`cards/${card.id}/accept`, { "post.md": changed })).toMatchObject({ status: 409, body: { error: expect.stringContaining("changed") } });
		await repo.write("posts/a/post.md", changed);
		expect((await send(`cards/${card.id}/accept`)).status).toBe(409);
		expect(await repo.log()).toEqual([]);
		expect(await cards()).toHaveLength(1);
	});
});

describe("dismissing a card (REQ-48)", () => {
	it("removes it for good, makes no commit, and works while another is asked", async () => {
		const { repo, claude, studio, begin, about, ask, cards } = await setup();
		const { card } = await ask();
		claude.state.scripts = { editor: untilStopped("Hm") };
		const asked = await begin(about(PASSAGE, "editor"));
		await vi.waitFor(() => expect(claude.of("editor")).toHaveLength(1), { timeout: 10_000 });
		const [dismissed] = await Promise.all([studio.call("POST", `/posts/a/cards/${card.id}/dismiss`, {}), studio.call("POST", "/posts/a/stop", {})]);
		expect(dismissed.status).toBe(204);
		await asked.done;
		expect((await cards()).map((c: Card) => c.agent)).toEqual(["editor"]);
		expect(await repo.log()).toEqual([]);
		expect((await studio.call("POST", "/posts/b/cards/x/dismiss", {})).status).toBe(403);
	});
});

describe("restoring a version (REQ-59, INV-5)", () => {
	it("writes the version byte for byte as a new human commit, after the unsaved edits, and rewrites nothing", async () => {
		const { repo, claude, studio, send, ask, head } = await setup();
		await repo.write("posts/a/notes.md", "Kept\n");
		const first = await head();
		const { card } = await ask();
		await send(`cards/${card.id}/accept`);
		const accepted = await head();
		const before = (await repo.git("rev-list", "HEAD")).trim().split("\n");

		const edited = AFTER.replace("closes it", "ends it");
		const { status, body } = await send("restore", { "post.md": edited }, { sha: first });
		expect(status).toBe(200);
		expect(body).toMatchObject({ sha: await head(), view: { files: { "post.md": POST, "notes.md": "Kept\n" }, step: "revise" } });
		expect(await repo.read("posts/a/post.md")).toBe(POST);
		const log = await repo.log();
		expect(log.map((c) => c.subject)).toEqual([`Restore ${first.slice(0, 7)}`, "Save a", "Accept skeptic suggestion on a", "Save a before skeptic"]);
		expect(log[0]).toMatchObject({ trailers: HUMAN, paths: ["posts/a/post.md"] });
		expect((await repo.git("rev-list", "HEAD")).trim().split("\n").slice(2)).toEqual(before);
		expect(repo.commands.map(([, command]) => command)).not.toEqual(expect.arrayContaining(["reset"]));

		// Nothing differs: no commit.
		expect((await send("restore", {}, { sha: first })).body.sha).toBeUndefined();
		expect((await repo.log())).toHaveLength(4);
		expect(claude.calls).toHaveLength(1);
		expect((await send("restore", {}, { sha: accepted })).body.view.files["post.md"]).toBe(AFTER);
		await studio.settle();
	});

	it("fixes a post with broken front matter", async () => {
		const { repo, send, head } = await setup();
		const good = await head();
		await repo.write("posts/a/post.md", "---\ntitle: 'open\n---\n\nText\n");
		expect((await send("restore", {}, { sha: good })).status).toBe(200);
		expect(await repo.read("posts/a/post.md")).toBe(POST);
		expect(await subjects(repo)).toEqual([`Restore ${good.slice(0, 7)}`, "Save a"]);
	});

	it.each([["draft", "revise"], ["ready", "draft"], ["drafting", "seed"]])("gives a post without a step the one of the restored version's stage: %s → %s", async (stage, step) => {
		const { repo, studio, send, head } = await setup(POST.replace("stage: draft", `stage: ${stage}`));
		const good = await head();
		await repo.write("posts/a/post.md", "---\ntitle: 'open\n---\n\nText\n");
		expect((await studio.view()).step).toBeNull();
		expect((await send("restore", {}, { sha: good })).body.view.step).toBe(step);
		const trailers = ["Studio-Author: human", `Studio-Step: ${step}`, "Studio-Post: a"];
		expect((await repo.log()).map((c) => [c.subject, c.trailers])).toEqual([[`Restore ${good.slice(0, 7)}`, trailers], ["Save a", trailers]]);
	});

	it("refuses another post, a stale base and a commit that isn't the post's, and changes nothing (REQ-29.3)", async () => {
		const { repo, studio, send, head } = await setup();
		const sha = await head();
		const edits = { "post.md": `${POST}More.\n` };
		expect((await studio.call("POST", "/posts/b/restore", { base: "x", files: {}, sha })).status).toBe(403);
		expect(await studio.call("POST", "/posts/a/restore", { base: "x", files: edits, sha })).toMatchObject({ status: 409, body: { code: "disk-changed" } });
		for (const wrong of ["f".repeat(40), "HEAD", sha.slice(0, 7)]) expect((await send("restore", edits, { sha: wrong })).status).toBe(404);
		expect((await send("restore", edits)).status).toBe(400);
		expect(await repo.log()).toEqual([]);
		expect(await repo.read("posts/a/post.md")).toBe(POST);
	});
});
