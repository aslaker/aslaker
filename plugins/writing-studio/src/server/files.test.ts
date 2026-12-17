// @vitest-environment node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
	appendTurn,
	createSession,
	deriveStatus,
	firstDraftSlug,
	gardenTitle,
	linkGardenPost,
	listBlogDrafts,
	listGarden,
	pinVersion,
	readDevVar,
	readGardenFile,
	readGardenItem,
	readSession,
	StudioError,
	updateSession,
	writeFirstDraft,
	writeGardenFile,
} from "./files.ts";
import { parseFrontMatter } from "../shared/garden.ts";
import { GARDEN, makeRepo } from "./test-fixtures.ts";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
	await cleanup?.();
	cleanup = undefined;
});

async function repo(extra?: Record<string, string>) {
	const r = await makeRepo(extra);
	cleanup = r.cleanup;
	return r.root;
}

const sessionPath = (root: string, slug: string, file = "") =>
	path.join(root, ".studio", "sessions", slug, file);

describe("listGarden", () => {
	it("lists the five ideas with their fields and skips the README and template", async () => {
		const root = await repo();
		const garden = await listGarden(root);

		expect(garden.map((g) => g.slug)).toEqual([
			"good-architects",
			"static-today-editable-tomorrow",
			"teaching-an-agent-my-voice",
			"two-way-doors-in-practice",
			"why-emdash",
		]);
		expect(garden.find((g) => g.slug === "good-architects")).toEqual({
			slug: "good-architects",
			stage: "ready",
			status: "ready",
			title: "Good architects, not good architecture",
			seed: "It's not about good architecture, it's about a good architect.",
			point: "Architecture holds up because someone keeps making good calls.",
			audience: "Senior engineers stepping into architect roles",
			tended: "2026-12-14",
			words: expect.any(Number),
		});
	});

	it("maps empty fields to undefined and keeps dates as text", async () => {
		const root = await repo();
		const item = (await listGarden(root)).find((g) => g.slug === "two-way-doors-in-practice");

		expect(item).toMatchObject({ stage: "seed", status: "seed", tended: "2026-12-11" });
		expect(item).not.toHaveProperty("error");
		expect(item && "title" in item ? item.title : "missing").toBeUndefined();
		expect(item && "point" in item ? item.point : "missing").toBeUndefined();
	});

	it("takes the seed from the Seed section only and counts the body's words", async () => {
		const root = await repo();
		const item = (await listGarden(root)).find((g) => g.slug === "teaching-an-agent-my-voice");

		expect(item).toMatchObject({
			seed: "An agent learns my voice better from my edits than from rules.",
			words: 19,
		});
	});

	it("lists a file with broken front matter with an error, and the rest normally", async () => {
		const root = await repo({
			"broken.md": "---\nstage: seed\ntitle: [unclosed\n---\n\n## Seed\n\nHi\n",
			"no-front-matter.md": "## Seed\n\nJust text\n",
			"odd-stage.md": "---\nstage: sprouting\n---\n\n## Seed\n\nHi\n",
			"Bad Name.md": "---\nstage: seed\n---\n",
		});
		const garden = await listGarden(root);

		expect(garden).toHaveLength(9);
		const errors = Object.fromEntries(
			garden.filter((g) => g.error !== undefined).map((g) => [g.slug, g.error]),
		);
		expect(Object.keys(errors).sort()).toEqual(["Bad Name", "broken", "no-front-matter", "odd-stage"]);
		expect(errors["odd-stage"]).toMatch(/stage has to be seed, growing, ready or published/);
		expect(errors["no-front-matter"]).toMatch(/No front matter/);
		expect(garden.find((g) => g.slug === "broken")).toEqual({ slug: "broken", error: expect.any(String) });
		expect(garden.filter((g) => g.error === undefined)).toHaveLength(5);
	});

	it("shows drafting for an idea with a session folder and the stage otherwise", async () => {
		const root = await repo();
		await mkdir(sessionPath(root, "two-way-doors-in-practice"), { recursive: true });
		await mkdir(sessionPath(root, "why-emdash"), { recursive: true });
		const status = Object.fromEntries((await listGarden(root)).map((g) => [g.slug, "status" in g ? g.status : g.error]));

		expect(status).toEqual({
			"good-architects": "ready",
			"static-today-editable-tomorrow": "seed",
			"teaching-an-agent-my-voice": "growing",
			"two-way-doors-in-practice": "drafting",
			"why-emdash": "published",
		});
	});

	it("reads the disk fresh on every call", async () => {
		const root = await repo();
		expect(await listGarden(root)).toHaveLength(5);
		await writeFile(path.join(root, "digital-garden", "new-idea.md"), "---\nstage: seed\n---\n\n## Seed\n\nNew\n");
		expect(await listGarden(root)).toHaveLength(6);
	});

	it("shows in EmDash for a handed-off session, and drafting when session.json won't read (REQ-29)", async () => {
		const root = await repo();
		const handedOff = "teaching-an-agent-my-voice";
		await createSession(root, handedOff);
		await updateSession(root, handedOff, (s) => ({
			...s,
			handoff: { postId: "01P", slug: handedOff, at: "2026-12-16T10:00:00.000Z", firstDraft: "written" },
		}));
		await mkdir(sessionPath(root, "two-way-doors-in-practice"), { recursive: true });
		await writeFile(sessionPath(root, "two-way-doors-in-practice", "session.json"), "{not json");
		const status = Object.fromEntries((await listGarden(root)).map((g) => [g.slug, "status" in g ? g.status : g.error]));

		expect(status[handedOff]).toBe("in EmDash");
		expect(status["two-way-doors-in-practice"]).toBe("drafting");
	});

	it("keeps the stage and marks shaping for an idea with a shaping session (REQ-12)", async () => {
		const root = await repo();
		await createSession(root, "two-way-doors-in-practice", "shaping");
		await createSession(root, "teaching-an-agent-my-voice");
		const garden = await listGarden(root);
		const item = (slug: string) => garden.find((g) => g.slug === slug);

		expect(item("two-way-doors-in-practice")).toMatchObject({ stage: "seed", status: "seed", shaping: true });
		expect(item("teaching-an-agent-my-voice")).toMatchObject({ status: "drafting" });
		expect(item("teaching-an-agent-my-voice")).not.toHaveProperty("shaping");
		expect(item("good-architects")).not.toHaveProperty("shaping");
	});
});

describe("deriveStatus", () => {
	const handoff = { postId: "01P", slug: "p", at: "2026-12-16T10:00:00.000Z", firstDraft: "kept" as const };

	it("keeps the stage for a shaping session, and published stays published", () => {
		expect(deriveStatus("seed", { phase: "shaping" })).toBe("seed");
		expect(deriveStatus("growing", { phase: "shaping" })).toBe("growing");
		expect(deriveStatus("ready", { phase: "shaping" })).toBe("ready");
		expect(deriveStatus("published", { phase: "shaping" })).toBe("published");
		expect(deriveStatus("ready", { phase: "drafting" })).toBe("drafting");
	});

	it("keeps published, shows in EmDash once handed off, drafting with a session, else the stage", () => {
		expect(deriveStatus("published", {})).toBe("published");
		expect(deriveStatus("published", { handoff })).toBe("published");
		expect(deriveStatus("ready", { handoff })).toBe("in EmDash");
		expect(deriveStatus("seed", {})).toBe("drafting");
		expect(deriveStatus("ready", {})).toBe("drafting");
		expect(deriveStatus("growing", null)).toBe("growing");
		expect(deriveStatus("ready", undefined)).toBe("ready");
	});
});

describe("listBlogDrafts", () => {
	it("lists drafts with title and created date, newest first, without the README", async () => {
		const root = await repo();
		expect(await listBlogDrafts(root)).toEqual([
			{ slug: "attention-is-the-currency-now", title: "Attention is the currency now", created: "2026-12-10", words: 10 },
			{ slug: "the-patterns-didnt-change", title: "The patterns didn't change. The speed did.", created: "2026-12-08", words: 2 },
		]);
	});

	it("lists a draft without readable front matter under its file name", async () => {
		const root = await repo();
		await writeFile(path.join(root, "blog-drafts", "no-front-matter.md"), "# A post\n\nNo block at all.\n");
		await writeFile(path.join(root, "blog-drafts", "broken-front-matter.md"), "---\ntitle: [unclosed\n---\n\nThree words here.\n");

		expect(await listBlogDrafts(root)).toEqual([
			{ slug: "attention-is-the-currency-now", title: "Attention is the currency now", created: "2026-12-10", words: 10 },
			{ slug: "the-patterns-didnt-change", title: "The patterns didn't change. The speed did.", created: "2026-12-08", words: 2 },
			{ slug: "broken-front-matter", title: "broken-front-matter", words: 5 },
			{ slug: "no-front-matter", title: "no-front-matter", words: 6 },
		]);
	});
});

describe("sessions", () => {
	const slug = "two-way-doors-in-practice";

	it("creates the session folder with session.json, turns.jsonl and current.md", async () => {
		const root = await repo();
		const view = await createSession(root, slug);

		expect(view.turns).toEqual([]);
		expect(view.session).toEqual({
			slug,
			source: { garden: slug },
			agents: {},
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
		});
		expect(JSON.parse(await readFile(sessionPath(root, slug, "session.json"), "utf8"))).toEqual(view.session);
		expect(await readFile(sessionPath(root, slug, "turns.jsonl"), "utf8")).toBe("");
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("");
		expect(await readSession(root, slug)).toEqual(view);
	});

	it("records a shaping phase, and none for drafting (REQ-12)", async () => {
		const root = await repo();
		const view = await createSession(root, slug, "shaping");
		expect(view.session).toEqual({
			slug,
			source: { garden: slug },
			agents: {},
			createdAt: expect.any(String),
			phase: "shaping",
		});
		expect((await readSession(root, slug))?.session.phase).toBe("shaping");
		expect((await createSession(root, "good-architects", "drafting")).session).not.toHaveProperty("phase");
	});

	it("refuses an unknown idea with 404 and an existing session with 409", async () => {
		const root = await repo();
		for (const bad of ["no-such-idea", "README", "_template", "../digital-garden", "Two-Way"]) {
			await expect(createSession(root, bad)).rejects.toMatchObject({ status: 404 });
		}
		await createSession(root, slug);
		const again = createSession(root, slug);
		await expect(again).rejects.toBeInstanceOf(StudioError);
		await expect(again).rejects.toMatchObject({ status: 409 });
	});

	it("returns null for an idea without a session", async () => {
		const root = await repo();
		expect(await readSession(root, slug)).toBeNull();
		expect(await readSession(root, "../etc")).toBeNull();
	});

	it("appends turns and skips a line cut short", async () => {
		const root = await repo();
		await createSession(root, slug);
		await appendTurn(root, slug, { role: "user", text: "Write the first draft.", at: "2026-12-16T10:00:00.000Z" });
		await writeFile(sessionPath(root, slug, "turns.jsonl"), '{"role":"agent","te', { flag: "a" });
		await writeFile(sessionPath(root, slug, "turns.jsonl"), "\n", { flag: "a" });
		await appendTurn(root, slug, {
			role: "agent",
			agentId: "drafter",
			text: "# Draft",
			at: "2026-12-16T10:01:00.000Z",
			stopped: true,
		});

		expect((await readSession(root, slug))?.turns).toEqual([
			{ role: "user", text: "Write the first draft.", at: "2026-12-16T10:00:00.000Z" },
			{ role: "agent", agentId: "drafter", text: "# Draft", at: "2026-12-16T10:01:00.000Z", stopped: true },
		]);
	});

	it("still reads a story 1 session: only agents.drafter, lines without target or version", async () => {
		const root = await repo();
		await mkdir(sessionPath(root, slug), { recursive: true });
		const old = { slug, source: { garden: slug }, agents: { drafter: { sdkSessionId: "sdk-1" } }, createdAt: "2026-12-16T09:00:00.000Z" };
		await writeFile(sessionPath(root, slug, "session.json"), JSON.stringify(old));
		await writeFile(
			sessionPath(root, slug, "turns.jsonl"),
			'{"role":"user","text":"Write the first draft.","at":"t"}\n{"role":"agent","agentId":"drafter","text":"# v1","at":"t"}\n',
		);
		expect(await readSession(root, slug)).toEqual({
			session: old,
			turns: [
				{ role: "user", text: "Write the first draft.", at: "t" },
				{ role: "agent", agentId: "drafter", text: "# v1", at: "t" },
			],
		});
		// And it pins by story 1's numbering.
		await pinVersion(root, slug, 1);
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("# v1\n");
	});
});

describe("updateSession", () => {
	const slug = "two-way-doors-in-practice";

	it("runs concurrent updates one after another, so none is lost", async () => {
		const root = await repo();
		await createSession(root, slug);
		await Promise.all([
			updateSession(root, slug, async (s) => {
				await new Promise((r) => setTimeout(r, 20));
				return { ...s, agents: { ...s.agents, drafter: { sdkSessionId: "sdk-d" } } };
			}),
			updateSession(root, slug, (s) => ({ ...s, agents: { ...s.agents, clio: { sdkSessionId: "sdk-c" } } })),
			updateSession(root, slug, (s) => ({ ...s, pinned: 1 })),
		]);
		expect((await readSession(root, slug))?.session).toMatchObject({
			agents: { drafter: { sdkSessionId: "sdk-d" }, clio: { sdkSessionId: "sdk-c" } },
			pinned: 1,
		});
	});

	it("keeps going after a failed update, and answers 404 without a session", async () => {
		const root = await repo();
		await expect(updateSession(root, slug, (s) => s)).rejects.toMatchObject({ status: 404 });
		await createSession(root, slug);
		await expect(
			updateSession(root, slug, () => {
				throw new Error("nope");
			}),
		).rejects.toThrow("nope");
		await expect(updateSession(root, slug, (s) => ({ ...s, pinned: 2 }))).resolves.toMatchObject({ pinned: 2 });
	});
});

describe("pinVersion", () => {
	const slug = "two-way-doors-in-practice";
	const at = "2026-12-16T10:00:00.000Z";

	async function withVersions() {
		const root = await repo();
		await createSession(root, slug);
		await appendTurn(root, slug, { role: "user", text: "Write the first draft.", at, target: "all" });
		await appendTurn(root, slug, { role: "agent", agentId: "drafter", text: "# One", at, version: 1, summary: "First draft" });
		await appendTurn(root, slug, { role: "agent", agentId: "clio", text: "Comment", at });
		await appendTurn(root, slug, { role: "user", text: "Again", at, target: "drafter" });
		await appendTurn(root, slug, { role: "agent", agentId: "drafter", text: "# Two", at, version: 2, summary: "Tightened" });
		return root;
	}

	it("writes the pinned version to current.md and re-pins (REQ-24)", async () => {
		const root = await withVersions();
		expect((await pinVersion(root, slug, 1)).session.pinned).toBe(1);
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("# One\n");

		const view = await pinVersion(root, slug, 2);
		expect(view.session.pinned).toBe(2);
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("# Two\n");
		expect((await readSession(root, slug))?.session.pinned).toBe(2);
	});

	it("answers 404 for an unknown version or no session, 409 once handed off", async () => {
		const root = await withVersions();
		await expect(pinVersion(root, slug, 3)).rejects.toMatchObject({ status: 404 });
		await expect(pinVersion(root, "good-architects", 1)).rejects.toMatchObject({ status: 404 });
		await updateSession(root, slug, (s) => ({
			...s,
			handoff: { postId: "01P", slug: "p", at, firstDraft: "written" },
		}));
		await expect(pinVersion(root, slug, 1)).rejects.toMatchObject({ status: 409 });
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("");
	});
});

describe("firstDraftSlug", () => {
	it("makes the slug the post will publish under", () => {
		expect(firstDraftSlug("The patterns didn't change. The speed did.")).toBe("the-patterns-didnt-change-the-speed-did");
		expect(firstDraftSlug("Teaching an agent my voice")).toBe("teaching-an-agent-my-voice");
		expect(firstDraftSlug("  Café — naïve’s résumé!  ")).toBe("cafe-naives-resume");
		expect(firstDraftSlug("Who gets hurt if this merges?")).toBe("who-gets-hurt-if-this-merges");
		expect(firstDraftSlug("!!! ???")).toBe("");
	});
});

describe("writeFirstDraft", () => {
	const draft = {
		slug: "teaching-an-agent-my-voice",
		title: "Teaching an agent my voice",
		garden: "teaching-an-agent-my-voice",
		text: "# Teaching an agent my voice\n\nBody.\n",
		now: new Date(2026, 11, 16, 23, 30),
	};

	it("writes the front matter and the pinned text (REQ-26, REQ-27)", async () => {
		const root = await repo();
		expect(await writeFirstDraft(root, draft)).toBe("written");
		const text = await readFile(path.join(root, "blog-drafts", `${draft.slug}.md`), "utf8");
		expect(text).toBe(
			"---\ntitle: Teaching an agent my voice\ncreated: 2026-12-16\nsource: writing-studio\ngarden: teaching-an-agent-my-voice\n---\n\n# Teaching an agent my voice\n\nBody.\n",
		);
		expect(parseFrontMatter(text).data).toEqual({
			title: "Teaching an agent my voice",
			created: "2026-12-16",
			source: "writing-studio",
			garden: "teaching-an-agent-my-voice",
		});
	});

	it("quotes a title YAML would misread", async () => {
		const root = await repo();
		await writeFirstDraft(root, { ...draft, slug: "x", title: "Agents: a field guide #1" });
		const { data } = parseFrontMatter(await readFile(path.join(root, "blog-drafts", "x.md"), "utf8"));
		expect(data.title).toBe("Agents: a field guide #1");
	});

	it("never rewrites a file that's there (INV-2)", async () => {
		const root = await repo();
		const file = path.join(root, "blog-drafts", "attention-is-the-currency-now.md");
		const before = await readFile(file);
		expect(await writeFirstDraft(root, { ...draft, slug: "attention-is-the-currency-now" })).toBe("kept");
		expect((await readFile(file)).equals(before)).toBe(true);
	});
});

describe("linkGardenPost", () => {
	it("sets post in the garden file and changes nothing else (REQ-29)", async () => {
		const root = await repo();
		const file = path.join(root, "digital-garden", "teaching-an-agent-my-voice.md");
		const before = await readFile(file, "utf8");
		await linkGardenPost(root, "teaching-an-agent-my-voice", "teaching-an-agent-my-voice");
		const after = await readFile(file, "utf8");

		const changed = after.split("\n").filter((l, i) => l !== before.split("\n")[i]);
		expect(changed).toEqual(["post: teaching-an-agent-my-voice"]);
		expect(after.split("\n")).toHaveLength(before.split("\n").length);
		expect(parseFrontMatter(after).data).toMatchObject({ stage: "growing", post: "teaching-an-agent-my-voice" });
	});

	it("links a slug YAML would read as a number, and reads it back", async () => {
		const root = await repo();
		await linkGardenPost(root, "teaching-an-agent-my-voice", "007");
		const after = await readFile(path.join(root, "digital-garden", "teaching-an-agent-my-voice.md"), "utf8");
		expect(after).toContain('\npost: "007"\n');
		expect(parseFrontMatter(after).data.post).toBe("007");
	});
});

describe("readGardenFile, readGardenItem and writeGardenFile", () => {
	const slug = "two-way-doors-in-practice";

	it("reads the file's text fresh, 404 for an unknown or malformed slug", async () => {
		const root = await repo();
		expect(await readGardenFile(root, slug)).toBe(GARDEN[`${slug}.md`]);
		for (const bad of ["no-such-idea", "README", "_template", "../etc/passwd"]) {
			await expect(readGardenFile(root, bad)).rejects.toMatchObject({ status: 404 });
		}
	});

	it("writes the file whole and reads the idea back as the list shows it", async () => {
		const root = await repo();
		await createSession(root, slug, "shaping");
		const text = GARDEN[`${slug}.md`]!.replace("stage: seed", "stage: ready").replace("\ntitle:\n", "\ntitle: T\n");
		await writeGardenFile(root, slug, text);

		expect(await readFile(path.join(root, "digital-garden", `${slug}.md`), "utf8")).toBe(text);
		const item = await readGardenItem(root, slug);
		expect(item).toEqual((await listGarden(root)).find((g) => g.slug === slug));
		expect(item).toMatchObject({ stage: "ready", status: "ready", title: "T", shaping: true });
		expect(await readGardenItem(root, "good-architects")).toMatchObject({ status: "ready" });
		await expect(readGardenItem(root, "no-such-idea")).rejects.toMatchObject({ status: 404 });
	});

	it("reads a session folder whose session.json won't read as drafting, as the list does", async () => {
		const root = await repo();
		await mkdir(sessionPath(root, slug), { recursive: true });
		await writeFile(sessionPath(root, slug, "session.json"), "{not json");
		expect(await readGardenItem(root, slug)).toMatchObject({ status: "drafting" });
	});
});

describe("gardenTitle", () => {
	it("reads the title fresh, undefined when empty, 404 for no idea", async () => {
		const root = await repo();
		expect(await gardenTitle(root, "teaching-an-agent-my-voice")).toBe("Teaching an agent my voice");
		expect(await gardenTitle(root, "two-way-doors-in-practice")).toBeUndefined();
		await expect(gardenTitle(root, "no-such-idea")).rejects.toMatchObject({ status: 404 });
	});
});

describe("readDevVar", () => {
	it("reads a variable from .dev.vars, or undefined when the file or variable is missing", async () => {
		const root = await repo();
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "# comment\nOTHER=1\n");
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "EMDASH_TOKEN=\n");
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "# EMDASH_TOKEN=commented\nEMDASH_TOKEN = ec_pat_abc  \r\nX=2\n");
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBe("ec_pat_abc");

		await writeFile(path.join(root, ".dev.vars"), 'export EMDASH_TOKEN="ec_pat_q"\n');
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBe("ec_pat_q");
	});

	it("drops the quotes of a quoted value with a trailing comment", async () => {
		const root = await repo();
		await writeFile(path.join(root, ".dev.vars"), 'EMDASH_TOKEN="abc" # note\n');
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBe("abc");
		await writeFile(path.join(root, ".dev.vars"), "EMDASH_TOKEN='abc'   # note with 'quotes'\n");
		expect(await readDevVar(root, "EMDASH_TOKEN")).toBe("abc");
	});
});
