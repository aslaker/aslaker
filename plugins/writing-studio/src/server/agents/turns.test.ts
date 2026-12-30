// @vitest-environment node
// Agent turns through the /__studio routes: a real repo, a local bare remote,
// a gh stub and a stub of the Agent SDK's query().
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ThreadFile, ThreadView } from "../../shared/agents.ts";
import { splitFile } from "../../shared/front-matter.ts";
import { withFields } from "../../shared/shape.ts";
import { draftPost, makeStudioRepo, type StudioRepo } from "../git-fixtures.ts";
import { fakeClaude, init, resolvedOf, serveAgents, start, untilStopped, type FakeClaude } from "./agent-fixtures.ts";
import { assistant, result, textDelta } from "../test-fixtures.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

type Options = NonNullable<Parameters<typeof serveAgents>[2]>;
async function setup(files: Record<string, string>, options: Options = {}) {
	const repo = await makeStudioRepo({ files });
	cleanups.push(repo.cleanup);
	const claude = fakeClaude();
	const studio = await serveAgents(repo, claude, options);
	cleanups.push(studio.close, studio.settle);
	return { repo, claude, studio };
}
const SEED = "---\nstage: growing\ntitle:\npoint:\naudience:\n---\n\n## Seed\n\nA thought.\n";
const FRONT = '---\ntitle: "A post"  # mine\nstage: ready\npoint: P\naudience: A\n---\n';
const inDraft = (body = "") => ({ "posts/a/post.md": body ? `${FRONT}\n${body}\n` : FRONT, "posts/a/seed.md": SEED });
/** A post at Shape: the seed, moved there by a commit. */
async function inShape(files: Record<string, string> = { "posts/a/seed.md": SEED }, options?: Options) {
	const all = await setup(files, options);
	await all.repo.git("commit", "-q", "--allow-empty", "-m", "To Shape", "-m", "Studio-Step: shape\nStudio-Post: a");
	return all;
}
const subjects = async (repo: StudioRepo) => (await repo.log()).map((c) => c.subject);
const thread = async (repo: StudioRepo, agent: string) => JSON.parse(await repo.read(`.studio/threads/a/${agent}.json`)) as ThreadFile;
const ask = (message = "Go", target = "drafter") => ({ message, target });
const streaming = (claude: FakeClaude, n = 1) => vi.waitFor(() => expect(claude.calls.length).toBeGreaterThanOrEqual(n), { timeout: 10_000 });
const PROPOSALS = {
	clio: 'Because.\n\n<proposal>{"titles": ["One", "Two", "Three"]}</proposal>',
	skeptic: 'Why.\n\n<proposal>{"point": "The point", "audience": "Builders"}</proposal>',
};

const CLIO_OPENING = /Propose titles for it\.$/;
const SKEPTIC_OPENING = /Propose the point and the audience for it\.$/;

describe("Shape", () => {
	it("asks for the same proposals again on Retry (REQ-36.1, REQ-41)", async () => {
		const { claude, studio } = await inShape();
		claude.state.scripts = { skeptic: new Error("Overloaded") };
		const { replies, round } = await studio.turn({ opening: true });
		expect(replies.skeptic).toMatchObject({ outcome: "error" });
		claude.state.scripts = PROPOSALS;
		const again = await studio.turn({ retry: { round: round!.round.id, agent: "skeptic" } });
		expect(again.replies.skeptic).toMatchObject({ outcome: "done", proposals: { point: ["The point"] } });
		expect(claude.of("skeptic")).toHaveLength(2);
		for (const { prompt } of claude.of("skeptic")) expect(prompt).toMatch(SKEPTIC_OPENING);
	});

	it("goes from proposals to a post in Draft, two versions, a stop and a kept draft, end to end", async () => {
		const { repo, claude, studio } = await setup({ "posts/a/seed.md": SEED });
		const save = async (action: string, files: object, extra = {}) =>
			studio.call<{ sha?: string; error?: string }>("POST", `/posts/a/${action}`, { base: (await studio.view()).contentHash, files, ...extra });
		expect((await save("step", {}, { to: "shape" })).status).toBe(200);

		Object.assign(claude.state.scripts, PROPOSALS);
		const { replies, round } = await studio.turn({ opening: true });
		expect(round).toMatchObject({ agents: ["clio", "skeptic"], round: { opening: true, step: "shape" } });
		expect(replies.clio).toMatchObject({ text: "Because.", proposals: { title: ["One", "Two", "Three"] } });
		expect(replies.skeptic).toMatchObject({ proposals: { point: ["The point"], audience: ["Builders"] } });
		expect(claude.of("clio")[0]!.prompt).toMatch(CLIO_OPENING);
		expect(claude.of("skeptic")[0]!.prompt).toMatch(SKEPTIC_OPENING);

		// No title: the fields wait in the seed (REQ-36.5).
		await save("save", { "seed.md": SEED.replace("point:", "point: The point") });
		expect(Object.keys((await studio.view()).files)).toEqual(["seed.md"]);
		expect(await save("step", {}, { to: "draft" })).toMatchObject({ status: 409, body: { error: "Needs a title, point and audience" } });

		// The seed's own fields make post.md on the way to Draft (REQ-36.4).
		expect((await save("step", { "seed.md": SEED.replace("title:", "title: One").replace("point:", "point: The point").replace("audience:", "audience: Builders") }, { to: "draft" })).status).toBe(200);
		const front = "---\ntitle: One\nstage: ready\npoint: The point\naudience: Builders\n---\n";
		expect(await repo.read("posts/a/post.md")).toBe(front);
		expect((await studio.view()).step).toBe("draft");

		claude.state.scripts.drafter = "First text.\n\n<!-- change: First draft -->";
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "done", version: { n: 1, note: "First draft" } });
		claude.state.scripts.drafter = "Second text.\n\n<!-- change: Tighter intro -->";
		await studio.turn(ask("Tighten it"));
		claude.state.scripts.drafter = untilStopped("Third te");
		const stopped = await studio.begin(ask("More"));
		await vi.waitFor(() => expect(stopped.events.some((e) => e.type === "delta")).toBe(true));
		expect((await studio.call("POST", "/posts/a/stop", {})).body).toEqual({ stopped: true });
		await stopped.done;
		expect(await repo.read("posts/a/post.md")).toBe(`${front}\nSecond text.\n`);
		expect((await save("keep-partial", {})).body.sha).toBeTruthy();
		expect(await repo.read("posts/a/post.md")).toBe(`${front}\nThird te\n`);

		expect((await subjects(repo)).slice(0, 3)).toEqual(["Draft v3 of a (stopped)", "Draft v2 of a: Tighter intro", "Draft v1 of a: First draft"]);
		expect((await studio.view()).versions.map((v) => [v.n, v.note])).toEqual([[1, "First draft"], [2, "Tighter intro"], [3, "Stopped"]]);
		expect((await studio.call("GET", "/posts/a/versions/1")).body).toMatchObject({ text: "First text.\n" });
		expect((await studio.call("GET", "/posts/a/versions/9")).status).toBe(404);
	});

	it("keeps an emptied point out of a schema error, and never touches the title (REQ-36.5)", async () => {
		const { studio } = await inShape({ "posts/a/post.md": FRONT.replace("point: P", 'point: ""') });
		expect(await studio.view()).toMatchObject({ step: "shape", title: "A post" });
		expect(await studio.view()).not.toHaveProperty("frontMatterError");
	});

	it("refuses agents that don't work there, and openings elsewhere", async () => {
		const { claude, studio } = await inShape();
		expect(await studio.turn(ask("Go", "drafter"))).toMatchObject({ status: 409, error: { error: "The Drafter doesn't work in Shape" } });
		await studio.turn(ask("Go", "all"));
		expect(claude.calls.map((c) => c.agent).sort()).toEqual(["clio", "skeptic"]);
	});

	it("commits the post.md the page builds from the fields (REQ-36.4)", async () => {
		const { repo, studio } = await inShape();
		const { contentHash: base, files } = await studio.view();
		const sent = withFields(files, { title: "T", point: "P", audience: "A" });
		expect(Object.keys(sent)).toEqual(["post.md"]);
		await studio.call("POST", "/posts/a/save", { base, files: sent });
		expect(await repo.git("show", "HEAD:posts/a/post.md")).toBe("---\ntitle: T\nstage: growing\npoint: P\naudience: A\n---\n");
		expect((await repo.log())[0]).toMatchObject({ subject: "Save a", paths: ["posts/a/post.md"] });
	});

	it("gives a resumed agent the seed and notes as Adam left them", async () => {
		const { claude, studio } = await inShape();
		await studio.turn(ask("One", "clio"));
		await studio.turn(ask("Two", "clio"), { "seed.md": SEED.replace("A thought.", "A better thought."), "notes.md": "New note" });
		const { options, prompt } = claude.of("clio")[1]!;
		expect(options.resume).toBeTruthy();
		expect(prompt).toContain("A better thought.");
		expect(prompt).toContain("New note");
	});

	it("creates post.md when a titled seed is edited (REQ-36.4)", async () => {
		const { repo, studio } = await inShape({ "posts/a/seed.md": SEED.replace("title:", "title: T") });
		const { contentHash: base, files } = await studio.view();
		await studio.call("POST", "/posts/a/save", { base, files: { "seed.md": `${files["seed.md"]}More.\n` } });
		expect(await repo.read("posts/a/post.md")).toBe("---\ntitle: T\nstage: growing\n---\n");
	});
});

describe("a Drafter round", () => {
	it("commits as the agent, with the front matter's bytes unchanged (REQ-37, REQ-37.1, REQ-37.2, REQ-42)", async () => {
		const { repo, claude, studio } = await setup(inDraft());
		claude.state.scripts.drafter = "---\ntitle: No\n---\n\n# A post\n\nThe text.\n\n<!-- change: First\n draft -->";
		await studio.turn(ask());
		claude.state.scripts.drafter = "Other text.";
		await studio.turn(ask());
		const log = await repo.log();
		expect(log.map((c) => c.subject)).toEqual(["Draft v2 of a: Changed 1 of 1 paragraphs", "Draft v1 of a: First draft"]);
		for (const c of log) {
			expect(c.trailers).toEqual(["Studio-Author: agent", "Studio-Agent: drafter", "Studio-Setting: claude/opus · high", "Studio-Step: draft", "Studio-Post: a"]);
			expect(c.paths).toEqual(["posts/a/post.md"]);
		}
		expect(await repo.read("posts/a/post.md")).toBe(`${FRONT}\nOther text.\n`);
		const { turns } = await thread(repo, "drafter");
		expect(turns.at(-1)).toMatchObject({ text: "", version: { n: 2, sha: expect.stringMatching(/^[0-9a-f]{40}$/) } });
		await studio.settle();
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
	});

	it("keeps CRLF line endings", async () => {
		const { repo, claude, studio } = await setup({ "posts/a/post.md": `${FRONT}\nOld.\n`.replaceAll("\n", "\r\n") });
		claude.state.scripts.drafter = "One.\n\nTwo.";
		await studio.turn(ask());
		expect(await repo.read("posts/a/post.md")).toBe(`${FRONT}\nOne.\n\nTwo.\n`.replaceAll("\n", "\r\n"));
	});

	it("makes no commit for an empty reply or the same text", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = "# A post\n\n<!-- change: x -->";
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "error", error: "The Drafter sent an empty reply" });
		claude.state.scripts.drafter = "Text.\n<!-- change: Nothing -->";
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "done", same: true });
		expect(await repo.log()).toEqual([]);
	});

	/** A Drafter that waits for `during` before it ends. */
	const slow = (during: () => Promise<unknown>, text: string) =>
		async function* () {
			yield init("s");
			yield start("s", resolvedOf("opus"));
			yield textDelta("s", text);
			await during();
			yield result("s");
		};

	it("doesn't commit half a reply when Claude Code goes away without a result (REQ-40.1)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = async function* () {
			yield init("s");
			yield start("s", resolvedOf("opus"));
			yield textDelta("s", "Half a dra");
		};
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "error", error: "Claude Code ended before the reply was complete", text: "Half a dra" });
		expect(await repo.log()).toEqual([]);
	});

	it("sends a reset before a second message, and uses only that one", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = async function* () {
			yield init("s");
			for (const text of ["Let me look.", "New."]) {
				yield start("s", resolvedOf("opus"));
				yield textDelta("s", text);
			}
			yield result("s");
		};
		const { events } = await studio.turn(ask());
		const streamed = events.flatMap((e) => (e.type === "delta" ? [e.data.text] : e.type === "reset" ? ["reset"] : []));
		expect(streamed.slice(-3)).toEqual(["Let me look.", "reset", "New."]);
		expect(await repo.read("posts/a/post.md")).toBe(`${FRONT}\nNew.\n`);
	});

	it("never overwrites a body that changed meanwhile, and keeps its text in the thread", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = slow(() => repo.write("posts/a/post.md", `${FRONT}\nAdam's.\n`), "Mine.");
		const { replies } = await studio.turn(ask());
		expect(replies.drafter).toMatchObject({ outcome: "error", text: "Mine.", error: expect.stringContaining("The post changed") });
		expect(await repo.read("posts/a/post.md")).toBe(`${FRONT}\nAdam's.\n`);
		expect(await repo.log()).toEqual([]);
	});

	it("commits changed notes and front matter as Adam's first (INV-3)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		const front = FRONT.replace("point: P", "point: Q");
		claude.state.scripts.drafter = slow(async () => {
			await repo.write("posts/a/notes.md", "By hand");
			await repo.write("posts/a/post.md", `${front}\nText.\n`);
		}, "New.");
		await studio.turn(ask());
		const log = await repo.log();
		expect(log.map((c) => [c.subject, c.trailers[0], c.paths])).toEqual([
			["Draft v1 of a: Changed 1 of 1 paragraphs", "Studio-Author: agent", ["posts/a/post.md"]],
			["Save a before drafter", "Studio-Author: human", ["posts/a/notes.md", "posts/a/post.md"]],
		]);
		expect(await repo.read("posts/a/post.md")).toBe(`${front}\nNew.\n`);
	});

	it("makes post.md in its first commit for a titled seed, and asks for a title without one", async () => {
		const ready = SEED.replace("growing", "ready");
		const { repo, claude, studio } = await setup({ "posts/a/seed.md": ready.replace("title:", "title: T") });
		claude.state.scripts.drafter = "Text.";
		await studio.turn(ask());
		expect(await repo.read("posts/a/post.md")).toBe("---\ntitle: T\nstage: ready\n---\n\nText.\n");

		const other = await setup({ "posts/a/seed.md": ready });
		expect(await other.studio.turn(ask())).toMatchObject({ status: 409, error: { error: "Give the post a title in Shape first" } });
		expect(other.claude.calls).toEqual([]);
	});
});

describe("the human-first gate (INV-3, REQ-43)", () => {
	const EDITED = { "post.md": `${FRONT}\nAdam's edit.\n` };

	it("commits the edits before the agent's draft, and the agent gets them", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = "New.\n<!-- change: Redone -->";
		const { round } = await studio.turn(ask(), EDITED);
		const log = await repo.log();
		expect(log.map((c) => [c.subject, c.trailers[0]])).toEqual([
			["Draft v1 of a: Redone", "Studio-Author: agent"],
			["Save a before drafter", "Studio-Author: human"],
		]);
		const sha = (await repo.git("rev-parse", "HEAD~1")).trim();
		expect(round!.round.gate).toBe(sha);
		expect((await studio.call<ThreadView>("GET", "/posts/a/thread")).body.rounds[0]!.gate).toBe(sha);
		expect(claude.of("drafter")[0]!.prompt).toContain("Adam's edit.");
		await studio.settle();
		expect(repo.pushes()).toBe(1);
	});

	it("sends and stores nothing for a stale base", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		const { contentHash: base } = await studio.view();
		await repo.write("posts/a/post.md", `${FRONT}\nOutside.\n`);
		expect(await studio.turn(ask(), EDITED, { base })).toMatchObject({ status: 409, error: { code: "disk-changed" } });
		expect(claude.calls).toEqual([]);
		expect((await studio.call<ThreadView>("GET", "/posts/a/thread")).body.rounds).toEqual([]);
		expect(await repo.log()).toEqual([]);
	});
});

describe("the panel", () => {
	it("comments without a change to the post folder (REQ-38), and the Drafter hears it next time", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		const { replies } = await studio.turn(ask("Thoughts?", "clio"));
		expect(replies.clio).toMatchObject({ outcome: "done", text: "clio says hello", setting: { provider: "claude", model: "sonnet", effort: "high" } });
		expect(await repo.git("status", "--porcelain", "posts")).toBe("");
		expect(await repo.log()).toEqual([]);

		await studio.turn(ask("Go", "all"));
		expect(claude.of("drafter")[0]!.prompt).toContain("Clio (before v1): clio says hello");
		await studio.turn(ask("Again"));
		// Of its own round: said beside it, so not seen yet. The first one was.
		const { prompt } = claude.of("drafter")[1]!;
		expect(prompt).toContain("Skeptic (before v1): skeptic says hello");
		expect(prompt.match(/clio says hello/g)).toHaveLength(1);
		await studio.turn(ask("Once more"));
		expect(claude.of("drafter")[2]!.prompt).not.toContain("says hello\n</panel");
	});

	it("shows one agent's failure on its turn only, and Retry asks that agent alone (REQ-40, REQ-41)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts = { skeptic: new Error("Overloaded"), drafter: new Error("Down") };
		const { replies, round } = await studio.turn(ask("Look", "all"));
		expect(replies).toMatchObject({ skeptic: { outcome: "error", error: "Overloaded" }, drafter: { outcome: "error" }, clio: { outcome: "done" }, editor: { outcome: "done" } });
		expect(await repo.log()).toEqual([]);

		claude.state.scripts = {};
		claude.calls.length = 0;
		const retry = (agent: string, files = {}) => studio.turn({ retry: { round: round!.round.id, agent } }, files);
		const { replies: again } = await retry("skeptic", { "notes.md": "Mine" });
		const sha = (await repo.git("rev-parse", "HEAD")).trim();
		expect(again.skeptic!.gate).toBe(sha);
		expect((await repo.log())[0]).toMatchObject({ subject: "Save a before skeptic", trailers: expect.arrayContaining(["Studio-Author: human"]) });
		expect(claude.calls.map((c) => c.agent)).toEqual(["skeptic"]);
		expect(claude.calls[0]!.prompt).toMatch(/Look$/);
		const { rounds } = (await studio.call<ThreadView>("GET", "/posts/a/thread")).body;
		expect(rounds).toHaveLength(1);
		expect(rounds[0]!.replies.skeptic).toMatchObject({ outcome: "done", text: "skeptic says hello", gate: sha });
		expect(await retry("clio")).toMatchObject({ status: 409 });
	});

	it("retries a turn the dev server never finished (REQ-41)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		const line = { role: "user", round: "r1", at: "2026-01-01T00:00:00.000Z", step: "draft", text: "Look", target: "clio" };
		await repo.write(".studio/threads/a/clio.json", JSON.stringify({ conversation: null, turns: [line] }));
		expect((await studio.turn({ retry: { round: "r1", agent: "clio" } })).replies.clio).toMatchObject({ outcome: "done" });
		expect(claude.of("clio")[0]!.prompt).toMatch(/Look$/);
	});

	it("doesn't retry a message from another step, where the agent has another role", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.clio = new Error("Down");
		const { round } = await studio.turn(ask("Look", "clio"));
		await studio.call("POST", "/posts/a/step", { base: (await studio.view()).contentHash, files: {}, to: "shape" });
		claude.calls.length = 0;
		const before = await repo.read(".studio/threads/a/clio.json");
		expect(await studio.turn({ retry: { round: round!.round.id, agent: "clio" } })).toMatchObject({ status: 409, error: { error: "That was asked in Draft. Send a new message instead." } });
		expect(claude.calls).toEqual([]);
		expect(await repo.read(".studio/threads/a/clio.json")).toBe(before);
	});

	it("ends with an error when a reply can't be stored", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		vi.spyOn(console, "error").mockImplementation(() => {});
		claude.state.scripts.clio = async function* () {
			yield init("s");
			yield start("s", resolvedOf("sonnet"));
			yield textDelta("s", "Hm");
			// A folder in the file's place: the write fails.
			await rm(path.join(repo.root, ".studio/threads/a/clio.json"));
			await mkdir(path.join(repo.root, ".studio/threads/a/clio.json"));
			yield result("s");
		};
		const { events, replies } = await studio.turn(ask("Go", "clio"));
		expect(replies).toEqual({});
		expect(events.at(-1)).toMatchObject({ type: "error", data: { message: expect.any(String) } });
	});
});

describe("stopping", () => {
	it("stops one agent and lets the others go on; keeps a partial draft once (REQ-39, REQ-39.1)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts = { drafter: untilStopped("Half a dra"), clio: untilStopped("Hm") };
		const turn = await studio.begin(ask("Go", "all"));
		await vi.waitFor(() => expect(turn.events.filter((e) => e.type === "reply")).toHaveLength(2), { timeout: 10_000 });
		expect((await studio.call<ThreadView>("GET", "/posts/a/thread")).body.running).toBe(true);
		await studio.call("POST", "/posts/a/stop", { agent: "drafter" });
		await vi.waitFor(() => expect(turn.events.filter((e) => e.type === "reply")).toHaveLength(3));
		expect(turn.events.at(-1)).toMatchObject({ data: { reply: { agent: "drafter", outcome: "stopped", text: "Half a dra" } } });
		await studio.call("POST", "/posts/a/stop", {});
		await turn.done;
		expect(await repo.log()).toEqual([]);

		await studio.override({ drafter: { provider: "claude", model: "sonnet", effort: "low" } });
		const keep = async (files = {}) => studio.call("POST", "/posts/a/keep-partial", { base: (await studio.view()).contentHash, files });
		expect((await keep({ "notes.md": "Mine" })).status).toBe(200);
		const log = await repo.log();
		expect(log.map((c) => c.subject)).toEqual(["Draft v1 of a (stopped)", "Save a before drafter"]);
		// The setting it ran on, not today's.
		expect(log[0]!.trailers).toContain("Studio-Setting: claude/opus · high");
		// The gate's commit is said on the draft it was made for (REQ-43).
		const [round] = (await studio.call<ThreadView>("GET", "/posts/a/thread")).body.rounds;
		expect(round!.replies.drafter).toMatchObject({ kept: true, gate: (await repo.git("rev-parse", "HEAD~1")).trim() });
		await studio.settle();
		expect(repo.pushes()).toBe(1);
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
		expect(await keep()).toMatchObject({ status: 409, body: { error: "There's no stopped draft to keep" } });
	});

	it.each(["# A post", "---\ntitle: A post\nsta"])("offers Retry, not Keep, for %j", async (text) => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = untilStopped(text);
		const turn = await studio.begin(ask());
		await vi.waitFor(() => expect(turn.events.some((e) => e.type === "delta")).toBe(true));
		await studio.call("POST", "/posts/a/stop", {});
		await turn.done;
		const [round] = (await studio.call<ThreadView>("GET", "/posts/a/thread")).body.rounds;
		expect(round!.replies.drafter).toMatchObject({ outcome: "stopped", text: "" });
		claude.state.scripts = {};
		expect((await studio.turn({ retry: { round: round!.id, agent: "drafter" } })).replies.drafter).toMatchObject({ outcome: "done" });
	});

	it("never offers an empty one", async () => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = untilStopped("<!-- cha");
		const turn = await studio.begin(ask());
		await vi.waitFor(() => expect(turn.events.some((e) => e.type === "delta")).toBe(true));
		await studio.call("POST", "/posts/a/stop", {});
		await turn.done;
		expect((await studio.call("POST", "/posts/a/keep-partial", { base: (await studio.view()).contentHash, files: {} })).status).toBe(409);
	});

	it("takes a closed tab as Stop, and keeps what streamed", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = untilStopped("Half");
		const turn = await studio.begin(ask());
		await vi.waitFor(() => expect(turn.events.some((e) => e.type === "delta")).toBe(true));
		turn.leave();
		await vi.waitFor(async () => expect((await thread(repo, "drafter")).turns.at(-1)).toMatchObject({ outcome: "stopped", text: "Half" }), { timeout: 10_000 });
	});

	it("ends a reply that takes too long as an error (REQ-40.1)", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."), { limits: { drafter: 300, others: 300 } });
		claude.state.scripts.drafter = untilStopped("Half");
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "error", error: expect.stringMatching(/^timed out/), text: "Half" });
		expect(await repo.log()).toEqual([]);
	});

	it("refuses a step change and a second turn meanwhile (REQ-13)", async () => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.clio = untilStopped("Hm");
		const turn = await studio.begin(ask("Go", "clio"));
		await streaming(claude);
		const { contentHash: base } = await studio.view();
		expect(await studio.call("POST", "/posts/a/step", { base, files: {}, to: "shape" })).toMatchObject({ status: 409, body: { code: "busy" } });
		expect(await studio.turn(ask())).toMatchObject({ status: 409, error: { code: "busy" } });
		// Adam's own save still works.
		expect((await studio.call("POST", "/posts/a/save", { base, files: { "notes.md": "x" } })).status).toBe(200);
		await studio.call("POST", "/posts/a/stop", {});
		await turn.done;
		expect((await studio.view()).step).toBe("draft");
	});
});

describe("settings (REQ-49, REQ-51, REQ-52, REQ-53, INV-8, INV-9)", () => {
	it("reads them every turn, keeps the old ones on old replies, and resets only the changed provider's conversation", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		await studio.turn(ask("One", "all"));
		const before = { clio: (await thread(repo, "clio")).conversation, skeptic: (await thread(repo, "skeptic")).conversation };
		expect(before.clio).toMatchObject({ provider: "claude", step: "draft" });

		await studio.override({ clio: { provider: "claude", model: "opus", effort: "low" }, skeptic: { provider: "codex", model: "some-model", effort: "high" } });
		const { replies } = await studio.turn(ask("Two", "all"));
		expect(replies.clio!.setting).toEqual({ provider: "claude", model: "opus", effort: "low" });
		expect(replies.skeptic).toMatchObject({ outcome: "error", error: expect.stringContaining("npm run proof:codex"), setting: { provider: "codex" } });
		expect(replies.editor).toMatchObject({ outcome: "done" });
		expect(claude.of("clio")[1]!.options).toMatchObject({ model: "opus", effort: "low", resume: before.clio!.id });
		expect(claude.of("skeptic")).toHaveLength(1);
		expect((await thread(repo, "clio")).conversation).toEqual(before.clio);
		expect((await thread(repo, "skeptic")).conversation).toBeNull();
		// Nothing but git and gh ever starts.
		expect(new Set(repo.commands.map(([file]) => file))).toEqual(new Set(["git", "gh"]));

		await studio.override({});
		await studio.turn(ask("Three", "skeptic"));
		expect(claude.of("skeptic")[1]!.options).not.toHaveProperty("resume");
		expect(claude.of("skeptic")[1]!.prompt).toContain("<seed>");
		const { rounds } = (await studio.call<ThreadView>("GET", "/posts/a/thread")).body;
		expect(rounds[0]!.replies.clio!.setting!.model).toBe("sonnet");
	});

	it("puts a bad setting on that agent's turn and never runs it", async () => {
		const { claude, studio } = await setup(inDraft("Text."));
		await repoWrite(studio, { skeptic: { provider: "openai", model: "x", effort: "high" } });
		const { replies } = await studio.turn(ask("Go", "all"));
		expect(replies.skeptic).toMatchObject({ outcome: "error", error: "`.studio/agents.json`: unknown provider 'openai' for the Skeptic. Use claude or codex." });
		expect(replies.skeptic).not.toHaveProperty("setting");
		expect(claude.calls.map((c) => c.agent).sort()).toEqual(["clio", "drafter", "editor"]);
	});
	const repoWrite = (studio: Awaited<ReturnType<typeof serveAgents>>, agents: object) => studio.override(agents as never);

	it("sends nothing without a Claude Code login, and Retry checks again (REQ-53.2)", async () => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.account = { tokenSource: "none" };
		const { replies, round } = await studio.turn(ask("Go", "clio"));
		expect(replies.clio!.error).toContain("Claude Code isn't logged in");
		expect(claude.calls).toEqual([]);
		claude.state.account = { email: "x@example.com" };
		expect((await studio.turn({ retry: { round: round!.round.id, agent: "clio" } })).replies.clio).toMatchObject({ outcome: "done" });
	});

	it.each([
		["a message from another model", [init("s"), start("s", "claude-haiku-9"), textDelta("s", "Text"), result("s")], "claude-haiku-9 instead of claude-opus-9"],
		["a refusal fallback", [init("s"), start("s", "claude-opus-9"), textDelta("s", "Te"), { type: "system", subtype: "model_refusal_fallback", fallback_model: "claude-sonnet-9" }], "claude-sonnet-9 instead"],
		["another effort", [init("s", { effort: "low" })], "effort low instead of high"],
	])("doesn't use a reply after %s (INV-8)", async (_name, messages, error) => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = async function* () {
			yield* messages as never[];
		};
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "error", error: expect.stringContaining(error) });
		expect(await repo.log()).toEqual([]);
	});

	it.each(["claude-opus-9-20261201", "claude-opus-9[1m]"])("takes %s as the setting's model", async (model) => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = async function* () {
			yield init("s", { model });
			yield start("s", model);
			yield textDelta("s", "New.");
			yield result("s");
		};
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "done", version: { n: 1 } });
	});

	it("shows an API error, not the stand-in model of its message", async () => {
		const { claude, studio } = await setup(inDraft("Text."));
		claude.state.scripts.drafter = async function* () {
			yield init("s");
			const message = assistant("s", [{ text: "API Error: 529" }]) as unknown as { message: object };
			yield { ...message, message: { ...message.message, model: "<synthetic>" } } as never;
			yield result("s", "success", { is_error: true, result: "API Error: 529 Overloaded" });
		};
		expect((await studio.turn(ask())).replies.drafter).toMatchObject({ outcome: "error", error: "API Error: 529 Overloaded" });
	});

	it("starts over when the conversation is gone, and when the step's role changes", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		await studio.turn(ask("One", "clio"));
		claude.state.scripts.clio = new Error("No conversation found with session ID: x");
		await studio.turn(ask("Two", "clio"));
		expect((await thread(repo, "clio")).conversation).toBeNull();
		claude.state.scripts = {};
		await studio.turn(ask("Three", "clio"));
		await studio.call("POST", "/posts/a/step", { base: (await studio.view()).contentHash, files: {}, to: "shape" });
		await studio.turn(ask("Four", "clio"));
		expect(claude.of("clio").map((c) => Boolean(c.options.resume))).toEqual([false, true, false, false]);
	});
});

describe("the wrong place (INV-1, INV-2, INV-4)", () => {
	it("refuses another post, blocked git, steps without agents and bad bodies, with nothing sent or written", async () => {
		const { repo, claude, studio } = await setup({ ...inDraft("Text."), "posts/b/post.md": draftPost("ready") });
		const { contentHash: base } = await studio.view("b");
		expect(await studio.turn(ask(), {}, { slug: "b" })).toMatchObject({ status: 403 });
		for (const action of ["stop", "keep-partial"]) expect((await studio.call("POST", `/posts/b/${action}`, { base, files: {} })).status).toBe(403);
		expect(await studio.turn(ask("  "))).toMatchObject({ status: 400 });
		expect(await studio.turn(ask("x", "duet"))).toMatchObject({ status: 400 });
		expect(await studio.turn({ retry: { round: "x", agent: "clio" } })).toMatchObject({ status: 404 });
		expect(await studio.turn({ opening: true })).toMatchObject({ status: 409 });

		await studio.call("POST", "/posts/a/step", { base: (await studio.view()).contentHash, files: {}, to: "revise" });
		expect(await studio.turn(ask())).toMatchObject({ status: 409, error: { error: "Agents work in Shape and Draft" } });
		await repo.git("checkout", "-q", "--detach");
		expect(await studio.turn(ask())).toMatchObject({ status: 409, error: { code: "blocked" } });
		expect(claude.calls).toEqual([]);
		expect(splitFile(await repo.read("posts/a/post.md")).text).toBe("Text.\n");
	});

	it("sends and commits nothing for a post with broken front matter", async () => {
		const { repo, claude, studio } = await setup({ "posts/a/post.md": `${FRONT.replace("point: P", "tags: 5")}\nText.\n` });
		expect(await studio.view()).toMatchObject({ step: "draft", frontMatterError: { field: "tags" } });
		const refused = { status: 409, error: { error: expect.stringMatching(/^Fix the post first: tags/) } };
		expect(await studio.turn(ask())).toMatchObject(refused);
		const kept = await studio.call("POST", "/posts/a/keep-partial", { base: (await studio.view()).contentHash, files: {} });
		expect(kept).toMatchObject({ status: refused.status, body: refused.error });
		expect(claude.calls).toEqual([]);
		expect(await repo.log()).toEqual([]);
		expect((await studio.call<ThreadView>("GET", "/posts/a/thread")).body.rounds).toEqual([]);
	});

	it("doesn't replace a thread it can't read", async () => {
		const { repo, claude, studio } = await setup(inDraft("Text."));
		await repo.write(".studio/threads/a/clio.json", "{ broken");
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(await studio.turn(ask())).toMatchObject({ status: 500, error: { error: expect.stringContaining("clio.json") } });
		expect(claude.calls).toEqual([]);
		expect(await repo.read(".studio/threads/a/clio.json")).toBe("{ broken");
	});
});
