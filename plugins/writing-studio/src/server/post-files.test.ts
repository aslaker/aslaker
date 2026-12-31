// @vitest-environment node
// The post list and post reads against a real git repo in a temp folder, and
// the /__studio/posts routes through the handler.
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PostRow, PostView } from "../shared/post.ts";
import { StudioError } from "./files.ts";
import { createGitPort } from "./git.ts";
import { createStudioMiddleware } from "./middleware.ts";
import { assertWritable, listPosts, readPost, worktreePostOf } from "./post-files.ts";
import { defaultRun, type Runner } from "./exec.ts";

const exec = promisify(execFile);
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	while (cleanups.length) await cleanups.pop()!();
});

const post = (title: string, stage = "ready", body = "Text.") => `---\ntitle: ${title}\nstage: ${stage}\n---\n\n${body}\n`;
const seed = (sentence: string, stage = "seed") => `---\nstage: ${stage}\ntitle:\n---\n\n## Seed\n\n${sentence}\n\n## Notes\n\nMore.\n`;
const duet = (slug: string, step = "seed") => [
	"Studio-Author: agent",
	"Studio-Agent: duet",
	`Studio-Step: ${step}`,
	`Studio-Post: ${slug}`,
];

async function makeRepo(branch = "main") {
	const root = await mkdtemp(path.join(tmpdir(), "studio-posts-"));
	cleanups.push(() => rm(root, { recursive: true, force: true }));
	const git = (...args: string[]) => exec("git", ["-C", root, ...args]);
	await git("init", "-q", "-b", branch);
	await git("config", "user.name", "Test Author");
	await git("config", "user.email", "test@example.com");
	await git("config", "commit.gpgsign", "false");
	const write = async (files: Record<string, string>) => {
		for (const [name, text] of Object.entries(files)) {
			const file = path.join(root, "posts", name);
			await mkdir(path.dirname(file), { recursive: true });
			await writeFile(file, text);
		}
	};
	/** Commits everything, dated `day` December 2026. */
	const commit = async (day: number, trailers: string[] = []) => {
		const date = `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`;
		await git("add", "-A");
		await exec("git", ["-C", root, "commit", "-q", "--allow-empty", "-m", "change", ...trailers.flatMap((t) => ["--trailer", t])], {
			env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
		});
	};
	const reader = createGitPort(root, defaultRun);
	const list = () => listPosts(root, reader);
	const row = async (slug: string) => (await list()).find((r) => r.slug === slug)!;
	return { root, git, write, commit, reader, list, row, read: (slug: string) => readPost(root, slug, reader) };
}

async function serve(root: string, run?: Runner) {
	const handle = createStudioMiddleware({ root, query: vi.fn() as never, ...(run ? { run } : {}) });
	const server = createServer((req, res) => handle(req, res, () => res.end()));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	cleanups.push(() => new Promise((resolve) => server.close(resolve)));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/__studio`;
	return (route: string, init?: RequestInit) => fetch(`${base}${route}`, { ...init, headers: { Connection: "close", ...init?.headers } });
}

describe("GET /__studio/posts", () => {
	it("lists every folder, this worktree's post first and then the newest (REQ-01, REQ-01.1, REQ-02)", async () => {
		const repo = await makeRepo("blog/b");
		await repo.write({ "README.md": "Not a post", "b/post.md": post("B") });
		await repo.commit(1);
		await repo.write({ "a/post.md": post("A") });
		await repo.commit(2);
		await repo.write({ "c/seed.md": seed("A thought\nover two lines.") });
		await repo.commit(3, duet("c"));

		const call = await serve(repo.root);
		const res = await call("/posts");
		const rows = (await res.json()) as PostRow[];

		expect(res.status).toBe(200);
		expect(rows.map((r) => r.slug)).toEqual(["b", "c", "a"]);
		expect(rows[0]).toEqual({
			slug: "b",
			title: "B",
			seed: null,
			stage: "ready",
			step: "draft",
			provenance: { kind: "outside", author: "Test Author", at: expect.any(String) },
			updatedAt: expect.any(String),
			readOnly: false,
		});
		expect(Date.parse(rows[0]!.updatedAt!)).toBe(Date.parse("2026-12-01T10:00:00Z"));
		expect(rows[1]).toMatchObject({
			title: null,
			seed: "A thought over two lines.",
			stage: "seed",
			step: "seed",
			readOnly: { reason: "wrong-post", worktreePost: "b", branch: "blog/b" },
		});
	});

	it("is read-only everywhere off a blog branch (REQ-29.2)", async () => {
		const repo = await makeRepo("main");
		await repo.write({ "a/post.md": post("A") });
		await repo.commit(1);
		expect((await repo.row("a")).readOnly).toEqual({ reason: "not-blog-branch", branch: "main" });

		await repo.git("checkout", "-q", "--detach");
		expect((await repo.row("a")).readOnly).toEqual({ reason: "not-blog-branch", branch: null });
	});

	it("answers 500 with no rows when posts/ is missing (REQ-06)", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const repo = await makeRepo();
		const res = await (await serve(repo.root))("/posts");
		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({ error: "posts/ doesn't exist" });
	});

	it("answers 500 with no rows when posts/ exists but can't be read (REQ-06)", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const repo = await makeRepo();
		await writeFile(path.join(repo.root, "posts"), "Not a folder");
		const res = await (await serve(repo.root))("/posts");
		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({ error: "Can't read posts/ (ENOTDIR)" });
	});

	it("answers 500 when git fails, instead of rows with wrong history", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const repo = await makeRepo();
		await repo.write({ "a/post.md": post("A") });
		const failing: Runner = (file, args, options) =>
			args.includes("log") ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal: bad object HEAD\n" }) : defaultRun(file, args, options);
		await repo.commit(1);
		const res = await (await serve(repo.root, failing))("/posts");
		expect(res.status).toBe(500);
		expect(((await res.json()) as { error: string }).error).toContain("exited with code 128: fatal: bad object HEAD");
	});

	it("still reads posts outside a git worktree, all of them read-only (REQ-25)", async () => {
		const repo = await makeRepo("blog/a");
		await repo.write({ "a/post.md": post("A") });
		await rm(path.join(repo.root, ".git"), { recursive: true });
		const readOnly = { reason: "no-git", branch: null };
		expect(await repo.list()).toMatchObject([{ slug: "a", title: "A", step: "draft", readOnly, provenance: null }]);
		expect(await repo.read("a")).toMatchObject({ body: "\nText.\n", readOnly });
	});

	it("refuses another origin", async () => {
		const repo = await makeRepo();
		const res = await (await serve(repo.root))("/posts", { headers: { Origin: "https://example.com" } });
		expect(res.status).toBe(403);
	});
});

describe("GET /__studio/posts/:slug", () => {
	it("gives the raw files, the front matter and the body apart", async () => {
		const repo = await makeRepo("blog/a");
		const text = `---\ntitle: A\nstage: published\npublishedAt: 2026-12-01\n---\n\nHello.\n`;
		await repo.write({ "a/post.md": text, "a/seed.md": seed("Before.") });
		await repo.commit(1);

		const call = await serve(repo.root);
		const view = (await (await call("/posts/a")).json()) as PostView;

		expect(view.files).toEqual({ "post.md": text, "seed.md": seed("Before.") });
		expect(view).toMatchObject({ file: "post.md", body: "\nHello.\n", readOnly: false, stage: "published", step: "revise" });
		expect(view.frontMatter).toMatchObject({ title: "A", description: "", publishedAt: "2026-12-01T00:00:00.000Z" });
		expect(view.contentHash).toMatch(/^[0-9a-f]{64}$/);

		await repo.write({ "a/notes.md": "New" });
		expect((await repo.read("a")).contentHash).not.toBe(view.contentHash);
	});

	it.each(["nope", "..%2F..", "%2E%2E%2Fsecret", "README.md", "%E0%A4%A"])("answers 404 for %s", async (slug) => {
		const repo = await makeRepo();
		await repo.write({ "README.md": "x", "a/post.md": post("A") });
		expect((await (await serve(repo.root))(`/posts/${slug}`)).status).toBe(404);
	});

	it("takes no writes at the post's own URL (REQ-81)", async () => {
		const repo = await makeRepo("blog/a");
		await repo.write({ "a/post.md": post("A") });
		const call = await serve(repo.root);
		for (const method of ["POST", "PUT", "DELETE"]) expect((await call("/posts/a", { method })).status).toBe(404);
	});
});

describe("front matter errors (REQ-05, REQ-05.1)", () => {
	const cases: [string, Record<string, string>, { field: string; message: string | RegExp }][] = [
		["an unknown stage", { "post.md": post("A", "drafting") }, { field: "stage", message: "'drafting' isn't a stage" }],
		["an unknown stage in seed.md", { "seed.md": seed("S", "drafting") }, { field: "stage", message: "'drafting' isn't a stage" }],
		["no stage", { "post.md": "---\ntitle: A\n---\n" }, { field: "stage", message: "missing" }],
		["no title", { "post.md": "---\ntitle:\nstage: draft\n---\n" }, { field: "title", message: "missing" }],
		["published without a date", { "post.md": post("A", "published") }, { field: "publishedAt", message: "missing" }],
		["a blank optional field", { "post.md": "---\ntitle: A\nstage: draft\npoint:\n---\n" }, { field: "point", message: "empty. Fill it in or delete the line" }],
		["an empty optional field", { "post.md": '---\ntitle: A\nstage: draft\nhero: ""\n---\n' }, { field: "hero", message: "empty. Fill it in or delete the line" }],
		["YAML that doesn't parse", { "post.md": '---\ntitle: "A\nstage: draft\n---\n' }, { field: "front matter", message: /\w/ }],
		["no front matter", { "post.md": "Just text" }, { field: "front matter", message: "the file has to start with a --- block" }],
		["neither post.md nor seed.md", { "notes.md": "Notes" }, { field: "folder", message: "no post.md or seed.md" }],
	];
	it.each(cases)("keeps the row and names the field: %s", async (_name, files, error) => {
		const repo = await makeRepo("blog/a");
		await repo.write(Object.fromEntries(Object.entries(files).map(([name, text]) => [`a/${name}`, text])));

		const expected = { ...error, message: error.message instanceof RegExp ? expect.stringMatching(error.message) : error.message };
		expect((await repo.row("a")).frontMatterError).toEqual(expected);
		const view = await repo.read("a");
		expect(view.files).toEqual(files);
		expect(view.frontMatterError).toEqual(expected);
	});

	it("has no stage or step for an invalid stage", async () => {
		const repo = await makeRepo();
		await repo.write({ "a/post.md": post("A", "drafting") });
		expect(await repo.row("a")).toMatchObject({ title: "A", stage: null, step: null });
	});

	it("only checks stage in seed.md", async () => {
		const repo = await makeRepo();
		await repo.write({ "a/seed.md": "---\nstage: seed\nplanted: 2026-12-29\ntags: nope\n---\n" });
		expect(await repo.row("a")).not.toHaveProperty("frontMatterError");
	});

	it("lists a folder whose name isn't a slug", async () => {
		const repo = await makeRepo();
		await repo.write({ "My Post/post.md": post("A") });
		expect((await repo.row("My Post")).frontMatterError?.field).toBe("folder name");
		expect((await repo.read("My Post")).title).toBe("A");
	});

	it("keeps an unreadable post file to its own row, and never follows a symlink out", async () => {
		const repo = await makeRepo();
		await repo.write({ "a/post.md": post("A"), "b/notes.md": "", "c/notes.md": "" });
		await mkdir(path.join(repo.root, "posts/b/post.md"));
		await writeFile(path.join(repo.root, ".dev.vars"), "TOKEN=not-real");
		await symlink("../../.dev.vars", path.join(repo.root, "posts/c/post.md"));

		expect(await repo.row("a")).not.toHaveProperty("frontMatterError");
		expect((await repo.row("b")).frontMatterError).toEqual({ field: "post.md", message: "isn't a regular file" });
		expect((await repo.row("c")).frontMatterError?.field).toBe("post.md");
		expect(JSON.stringify(await repo.read("c"))).not.toContain("not-real");
	});
});

describe("unreadable files beside the main one", () => {
	it.each(["notes.md", "seed.md"])("reports %s, unless the post has an earlier error", async (name) => {
		const repo = await makeRepo();
		await repo.write({ "a/post.md": post("A"), "b/post.md": post("B", "drafting") });
		for (const slug of ["a", "b"]) await mkdir(path.join(repo.root, "posts", slug, name));

		expect(await repo.row("a")).toMatchObject({ title: "A", frontMatterError: { field: name, message: "isn't a regular file" } });
		expect((await repo.row("b")).frontMatterError?.field).toBe("stage");
	});
});

describe("history", () => {
	it.each([
		["main", 3, 4, 2, 5],
		["the merged branch", 2, 5, 3, 4],
	])("takes the newest commit by date when it's on %s", async (_where, side1, side2, main1, main2) => {
		const repo = await makeRepo();
		const step = (day: number) => [`Studio-Step: ${day === 5 ? "finish" : "shape"}`, "Studio-Post: a"];
		await repo.write({ "a/post.md": post("A") });
		await repo.commit(1);
		await repo.git("checkout", "-q", "-b", "side");
		for (const day of [side1, side2]) {
			await repo.write({ "a/notes.md": `Day ${day}` });
			await repo.commit(day, step(day));
		}
		await repo.git("checkout", "-q", "main");
		for (const day of [main1, main2]) {
			await repo.write({ "a/seed.md": seed(`Day ${day}`) });
			await repo.commit(day, step(day));
		}
		await repo.git("merge", "-q", "--no-ff", "side", "-m", "Merge");

		const row = await repo.row("a");
		expect(row.step).toBe("finish");
		expect(Date.parse(row.updatedAt!)).toBe(Date.parse("2026-12-05T10:00:00Z"));
	});

	it("reads who planted a post and its newest valid step (REQ-07, REQ-09.1)", async () => {
		const repo = await makeRepo();
		await repo.write({ "a/seed.md": seed("S") });
		await repo.commit(1, duet("a"));
		await repo.write({ "a/seed.md": seed("S2") });
		await repo.commit(2, ["Studio-Author: human", "Studio-Step: shape", "Studio-Post: a"]);
		// Touches no file in the folder, but names the post (AD-5). Its step is unknown.
		await repo.commit(3, ["Studio-Author: human", "Studio-Step: polish", "Studio-Post: a"]);

		const row = await repo.row("a");
		expect(row).toMatchObject({ step: "shape", provenance: { kind: "agent", author: "duet" } });
		expect(Date.parse(row.provenance!.at)).toBe(Date.parse("2026-12-01T10:00:00Z"));
		expect(Date.parse(row.updatedAt!)).toBe(Date.parse("2026-12-03T10:00:00Z"));
	});

	it("follows the folder's rename back to the seed (REQ-07)", async () => {
		const repo = await makeRepo();
		await repo.write({ "old/seed.md": seed("S") });
		await repo.commit(1, duet("old"));
		await repo.git("mv", "posts/old", "posts/new");
		await repo.commit(2, ["Studio-Author: agent", "Studio-Agent: start-writing", "Studio-Step: seed", "Studio-Post: new"]);

		expect((await repo.row("new")).provenance).toMatchObject({ kind: "agent", author: "duet" });
	});

	it("reads a Drafter version from before the rename (REQ-42)", async () => {
		const repo = await makeRepo();
		await repo.write({ "old/post.md": post("T", "ready", "First text.") });
		await repo.git("add", "-A");
		const trailers = ["Studio-Author: agent", "Studio-Agent: drafter", "Studio-Step: draft", "Studio-Post: old"].flatMap((t) => ["--trailer", t]);
		await repo.git("commit", "-q", "-m", "Draft v1 of old: First draft", ...trailers);
		await repo.git("mv", "posts/old", "posts/new");
		await repo.commit(2, ["Studio-Author: agent", "Studio-Agent: start-writing", "Studio-Step: draft", "Studio-Post: new"]);

		const res = await (await serve(repo.root))("/posts/new/versions/1");
		expect(await res.json()).toMatchObject({ version: { n: 1, note: "First draft" }, text: "First text.\n" });
	});

	it("doesn't follow a rename to a folder that's still a post", async () => {
		const repo = await makeRepo();
		await repo.write({ "old/seed.md": seed("S"), "old/post.md": post("Old") });
		await repo.commit(1, duet("old"));
		await mkdir(path.join(repo.root, "posts/new"));
		await repo.git("mv", "posts/old/seed.md", "posts/new/seed.md");
		await repo.commit(2);

		expect((await repo.row("new")).provenance).toMatchObject({ kind: "outside" });
		expect((await repo.row("old")).provenance).toMatchObject({ author: "duet" });
	});

	it("names the git author without trailers, and skips merges (REQ-79)", async () => {
		const repo = await makeRepo();
		await repo.write({ "a/post.md": post("A") });
		await repo.commit(1);
		await repo.git("checkout", "-q", "-b", "side");
		await repo.write({ "b/post.md": post("B") });
		await repo.commit(2);
		await repo.git("checkout", "-q", "main");
		await repo.git("merge", "-q", "--no-ff", "side", "-m", "Merge", "-m", "Studio-Step: publish\nStudio-Post: b");

		expect(await repo.row("b")).toMatchObject({ step: "draft", provenance: { kind: "outside", author: "Test Author" } });
	});

	it("falls back to the file's time for a post with no commits, even in an empty repo", async () => {
		const repo = await makeRepo("blog/a");
		await repo.write({ "a/post.md": post("A") });
		const when = new Date("2026-12-05T00:00:00Z");
		await utimes(path.join(repo.root, "posts/a/post.md"), when, when);
		expect(await repo.row("a")).toMatchObject({ provenance: null, updatedAt: when.toISOString(), step: "draft", readOnly: false });
	});
});

describe("History", () => {
	const human = ["Studio-Author: human", "Studio-Step: Revise", "Studio-Post: a"];
	const shas = async (repo: Awaited<ReturnType<typeof makeRepo>>) => (await repo.git("log", "--format=%H")).stdout.trim().split("\n");

	it("lists agent, human, outside and unpushed commits, newest first (REQ-55, REQ-55.1, REQ-56)", async () => {
		const repo = await makeRepo("blog/a");
		await repo.write({ "a/post.md": post("A") });
		await repo.commit(1, duet("a", "draft"));
		await repo.write({ "a/post.md": post("A", "ready", "Mine.") });
		await repo.commit(2, human);
		// A ref of origin with a slash in it, as a pushed blog branch is.
		await repo.git("update-ref", "refs/remotes/origin/blog/a", "HEAD");
		await repo.write({ "a/notes.md": "Notes" });
		await repo.commit(3);
		await repo.write({ "b/post.md": post("B") });
		await repo.commit(4);
		// Names the post and touches nothing in its folder.
		await repo.commit(5, human);

		const res = await (await serve(repo.root))("/posts/a/history");
		expect(res.status).toBe(200);
		const [, , third, second, first] = await shas(repo);
		expect(await res.json()).toEqual([
			{ sha: third, at: expect.stringMatching(/^2026-12-03/), by: { kind: "outside", author: "Test Author" }, step: null, subject: "change", pushed: false, yourEdit: false },
			{ sha: second, at: expect.stringMatching(/^2026-12-02/), by: { kind: "human", author: "Test Author" }, step: "revise", subject: "change", pushed: true, yourEdit: true },
			{ sha: first, at: expect.stringMatching(/^2026-12-01/), by: { kind: "agent", author: "duet" }, step: "draft", subject: "change", pushed: true, yourEdit: false },
		]);
	});

	it("is empty without commits, and 404 for no post", async () => {
		const repo = await makeRepo("blog/a");
		await repo.write({ "a/post.md": post("A") });
		const get = await serve(repo.root);
		expect(await (await get("/posts/a/history")).json()).toEqual([]);
		expect((await get("/posts/nope/history")).status).toBe(404);
	});

	it("gives what a commit changed, and two versions with the older first, through a rename (REQ-57, REQ-58)", async () => {
		const repo = await makeRepo();
		await repo.write({ "old/post.md": post("T", "ready", "One.") });
		await repo.commit(1, duet("old"));
		await repo.git("mv", "posts/old", "posts/new");
		await repo.commit(2, duet("new"));
		await repo.write({ "new/post.md": post("T", "ready", "Two."), "new/notes.md": "N", "b/post.md": post("B") });
		await repo.commit(3);
		await repo.write({ "b/post.md": post("B2") });
		await repo.commit(4);
		const [other, third, renamed, first] = await shas(repo);
		const get = await serve(repo.root);
		const diff = async (query: string) => (await get(`/posts/new/diff?${query}`)).json();

		expect(await diff(`b=${first}`)).toEqual({ a: { sha: null, files: {} }, b: { sha: first, files: { "post.md": post("T", "ready", "One.") } } });
		const same = { "post.md": post("T", "ready", "One.") };
		expect(await diff(`b=${renamed}`)).toEqual({ a: { sha: first, files: same }, b: { sha: renamed, files: same } });
		const pair = { a: { sha: first, files: same }, b: { sha: third, files: { "post.md": post("T", "ready", "Two."), "notes.md": "N" } } };
		expect(await diff(`a=${first}&b=${third}`)).toEqual(pair);
		expect(await diff(`a=${third}&b=${first}`)).toEqual(pair);
		for (const query of [`b=${other}`, `a=${other}&b=${first}`, "b=HEAD", `b=${first!.slice(0, 7)}`]) expect((await get(`/posts/new/diff?${query}`)).status).toBe(404);
		expect((await get("/posts/new/diff")).status).toBe(400);
	});
});

describe("guards", () => {
	it("takes the writable post from blog/<slug> only (AD-2)", () => {
		expect(["blog/b", "blog/", "blog/a/b", "blog/A", "main", "my-blog/b", null].map(worktreePostOf)).toEqual([
			"b",
			null,
			null,
			null,
			null,
			null,
			null,
		]);
	});

	it.each([
		["a", "blog/b", "Read-only · this worktree is for b"],
		["b", "main", "Read-only · on main, not blog/<slug>"],
		["b", null, "Read-only · on a detached HEAD, not blog/<slug>"],
	])("refuses to write %s on %s with 403 (INV-4)", (slug, branch, message) => {
		let error: unknown;
		try {
			assertWritable(slug, branch);
		} catch (err) {
			error = err;
		}
		expect(error).toBeInstanceOf(StudioError);
		expect(error).toMatchObject({ status: 403, message });
	});

	it("lets this worktree's post through", () => {
		expect(() => assertWritable("b", "blog/b")).not.toThrow();
	});
});
