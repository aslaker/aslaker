// @vitest-environment node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
	appendTurn,
	createSession,
	deriveStatus,
	listBlogDrafts,
	listGarden,
	parseFrontMatter,
	readSession,
	saveSdkSessionId,
	StudioError,
} from "./files.ts";
import { makeRepo } from "./test-fixtures.ts";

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
});

describe("deriveStatus", () => {
	it("keeps published, shows drafting when a session exists, else the stage", () => {
		expect(deriveStatus("published", true)).toBe("published");
		expect(deriveStatus("seed", true)).toBe("drafting");
		expect(deriveStatus("ready", true)).toBe("drafting");
		expect(deriveStatus("growing", false)).toBe("growing");
		expect(deriveStatus("ready", false)).toBe("ready");
	});
});

describe("parseFrontMatter", () => {
	it("returns the fields and the body", () => {
		expect(parseFrontMatter("---\nstage: seed\ntitle:\n---\n\nBody\n")).toEqual({
			data: { stage: "seed", title: null },
			body: "\nBody\n",
		});
	});

	it("throws when the block is missing or isn't a set of fields", () => {
		expect(() => parseFrontMatter("No block")).toThrow(/No front matter/);
		expect(() => parseFrontMatter("---\n- a\n- b\n---\n")).toThrow(/isn't a set of fields/);
		expect(() => parseFrontMatter("---\n---\n")).toThrow(/isn't a set of fields/);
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
			agents: { drafter: {} },
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
		});
		expect(JSON.parse(await readFile(sessionPath(root, slug, "session.json"), "utf8"))).toEqual(view.session);
		expect(await readFile(sessionPath(root, slug, "turns.jsonl"), "utf8")).toBe("");
		expect(await readFile(sessionPath(root, slug, "current.md"), "utf8")).toBe("");
		expect(await readSession(root, slug)).toEqual(view);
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

	it("saves the SDK session id in session.json", async () => {
		const root = await repo();
		const { session } = await createSession(root, slug);
		await saveSdkSessionId(root, slug, "sdk-123");

		expect((await readSession(root, slug))?.session).toEqual({
			...session,
			agents: { drafter: { sdkSessionId: "sdk-123" } },
		});
	});
});
