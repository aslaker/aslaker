// @vitest-environment node
// Saving through the /__studio routes: a real repo, a local bare remote and a
// gh stub. Nothing here is stubbed above the network.
import { EventEmitter } from "node:events";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PostFiles, PostView } from "../shared/post.ts";
import { draftPost, makeStudioRepo, SEED, type StudioRepo } from "./git-fixtures.ts";
import { createStudioMiddleware } from "./middleware.ts";
import { defaultRun } from "./exec.ts";
import type { SaveResult, StudioEvent, StudioState } from "./saver.ts";

// Each test starts dozens of git processes.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function serve(repo: StudioRepo, { idleMs, run = repo.run }: { idleMs?: number; run?: StudioRepo["run"] } = {}) {
	const watcher = new EventEmitter();
	const handle = createStudioMiddleware({ root: repo.root, query: vi.fn() as never, run, watcher, idleMs });
	const server = createServer((req, res) => handle(req, res, () => res.end()));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	cleanups.push(() => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/__studio`;

	async function call<T>(method: string, route: string, body?: unknown): Promise<{ status: number; body: T }> {
		const res = await fetch(`${base}${route}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const text = await res.text();
		return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
	}
	const view = async (slug = "a") => (await call<PostView>("GET", `/posts/${slug}`)).body;
	const state = async () => (await call<StudioState>("GET", "/state")).body;
	const write = async <T = SaveResult>(action: string, files: PostFiles, extra: object = {}, slug = "a") =>
		call<T>(action === "buffer" ? "PUT" : "POST", `/posts/${slug}/${action}`, { base: (await view(slug)).contentHash, files, ...extra });

	/** Resolves once nothing has been pushing for a while. */
	async function settle() {
		for (let quiet = 0; quiet < 2; quiet++) {
			if ((await state()).git.pushing) quiet = -1;
			await new Promise((resolve) => setTimeout(resolve, 60));
		}
	}
	cleanups.push(settle);

	const events: StudioEvent[] = [];
	const abort = new AbortController();
	cleanups.push(() => abort.abort());
	const stream = await fetch(`${base}/events`, { signal: abort.signal });
	void (async () => {
		let text = "";
		for await (const chunk of stream.body!.pipeThrough(new TextDecoderStream())) {
			text += chunk;
			const parts = text.split("\n\n");
			text = parts.pop()!;
			for (const part of parts) {
				const m = /^event: (.+)\ndata: (.+)$/.exec(part);
				if (m) events.push({ type: m[1], data: JSON.parse(m[2]!) } as StudioEvent);
			}
		}
	})().catch(() => {});

	return {
		call,
		view,
		state,
		write,
		events,
		of: <T extends StudioEvent["type"]>(type: T) => events.filter((e): e is Extract<StudioEvent, { type: T }> => e.type === type),
		/** Waits for the push and PR that go on after an answer, then gives the badge. */
		badge: async () => {
			await settle();
			return (await state()).badge;
		},
		/** Changes a file outside the studio, as Vite's watcher tells it. */
		outside: async (name: string, text: string) => {
			await repo.write(name, text);
			watcher.emit("all", "change", path.join(repo.root, name));
		},
	};
}

async function setup(options?: Parameters<typeof makeStudioRepo>[0], serving?: Parameters<typeof serve>[1]) {
	const repo = await makeStudioRepo(options);
	cleanups.push(repo.cleanup);
	return { repo, studio: await serve(repo, serving) };
}
const EDITED = SEED.replace("A thought.", "A better thought.");
const published = { files: { "posts/a/post.md": draftPost("published") } };
const local = (repo: StudioRepo, kind: "buffer" | "step") => readdir(path.join(repo.root, ".studio", kind)).catch(() => []);
const step = (n: number, log: Awaited<ReturnType<StudioRepo["log"]>>) => log[n]!.trailers.find((t) => t.startsWith("Studio-Step"));

describe("the first save to the pushed step, end to end", () => {
	it("save → push → draft PR → step change → push, with gh found on PATH", async () => {
		const repo = await makeStudioRepo();
		cleanups.push(repo.cleanup);
		vi.stubEnv("PATH", `${path.dirname(repo.gh.file)}${path.delimiter}${process.env.PATH}`);
		const studio = await serve(repo, { run: defaultRun });
		expect((await studio.state()).badge.text).toBe("blog/a · no PR yet · opens on first save");

		const saved = await studio.write("save", { "seed.md": EDITED });
		expect(saved.status).toBe(200);
		expect(saved.body.state.badge.text).toBe("blog/a · pushing…");
		expect(saved.body.view).toMatchObject({ stage: "growing", step: "seed" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · up to date");
		expect((await repo.gh.calls("pr create"))[0]).toEqual(expect.arrayContaining(["--draft", "--base", "main", "--head", "blog/a"]));

		const moved = await studio.write("step", {}, { to: "shape" });
		expect(moved.body.view.step).toBe("shape");
		await studio.write("step", { "seed.md": `${EDITED.replace("stage: seed", "stage: growing")}\nMore.\n` }, { to: "seed" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · up to date");

		expect(await repo.gh.calls("pr create")).toHaveLength(1);
		const log = await repo.log();
		expect(log.map((c) => c.subject)).toEqual(["Save a", "Save a"]);
		for (const commit of log) {
			expect(commit.trailers).toEqual(["Studio-Author: human", "Studio-Step: seed", "Studio-Post: a"]);
			expect(commit.paths).toEqual(["posts/a/seed.md"]);
		}
		expect((await repo.git("ls-remote", "origin", "refs/heads/blog/a")).split("\t")[0]).toBe((await repo.git("rev-parse", "HEAD")).trim());
	});
});

describe("save", () => {
	it("pushes and opens the PR on the first save only (REQ-19, REQ-19.1, REQ-19.2)", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		await studio.write("save", { "notes.md": "A note" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · 1 unpushed");
		expect(repo.pushes()).toBe(1);
		expect(await repo.gh.calls("pr create")).toHaveLength(1);

		// Sync pushes, and that's all (REQ-20).
		expect((await studio.call<StudioState>("POST", "/sync")).body.badge.text).toBe("blog/a · draft PR #97 · up to date");
		expect(repo.pushes()).toBe(2);
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
	});

	it("makes no commit for files saved as they are (REQ-32)", async () => {
		const { repo, studio } = await setup();
		const { files } = await studio.view();
		for (const same of [{}, files]) expect((await studio.write("save", same)).body).not.toHaveProperty("sha");
		expect(await repo.log()).toEqual([]);
		expect(await repo.read("posts/a/seed.md")).toBe(SEED);
		await studio.badge();
		expect(repo.pushes()).toBe(0);
	});

	it("commits a change made outside the studio with nothing else to save", async () => {
		const { repo, studio } = await setup();
		await repo.write("posts/a/notes.md", "By hand");
		expect((await studio.state()).badge.id).toBe("unsaved");
		expect((await studio.write("save", {})).body.sha).toBeTruthy();
		expect((await repo.log())[0]!.paths).toEqual(["posts/a/notes.md", "posts/a/seed.md"]);
	});

	it.each([
		["a real edit to a seed", SEED, EDITED, "growing"],
		["an empty seed", SEED.replace("A thought.", "").replace("More.", ""), undefined, "seed"],
		["a seed further along", SEED.replace("stage: seed", "stage: ready"), undefined, "ready"],
	])("moves the stage only from seed to growing: %s (REQ-14.1)", async (_name, before, after, stage) => {
		const { studio } = await setup({ files: { "posts/a/seed.md": before } });
		const { body } = await studio.write("save", after ? { "seed.md": after } : { "notes.md": "x" });
		expect(body.sha).toBeTruthy();
		expect(body.view.stage).toBe(stage);
	});

	it("opens a new draft PR after the last one merged, with no rebase (REQ-33)", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		const { prs } = await repo.gh.get();
		await repo.gh.update({ prs: prs.map((p) => ({ ...p, state: "MERGED" as const })) });
		expect((await studio.state()).badge.text).toBe("PR #97 merged · next save opens a new draft PR");

		// Nothing new since the merge: no PR.
		await studio.write("save", {});
		expect((await studio.badge()).id).toBe("pr-merged");
		expect(repo.pushes()).toBe(1);

		await studio.write("save", { "notes.md": "After the merge" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #98 · up to date");
		expect(repo.pushes()).toBe(2);
		expect(repo.commands.some((c) => ["rebase", "merge", "reset"].includes(c[1]!))).toBe(false);
	});

	it("puts the text back and says why when git refuses (REQ-15)", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { repo, studio } = await setup();
		await writeFile(path.join(repo.root, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'error: no' >&2\nexit 1\n", { mode: 0o755 });
		expect(await studio.write("save", { "seed.md": EDITED })).toMatchObject({ status: 500, body: { error: "Couldn't commit: no" } });
		expect(await repo.read("posts/a/seed.md")).toBe(SEED);
	});

	it("answers 409 for a stale base, and tells its own writes from others' (REQ-31.1)", async () => {
		const { repo, studio } = await setup();
		const { contentHash: base } = await studio.view();
		await studio.write("save", { "seed.md": EDITED });
		const stale = { base, files: { "seed.md": SEED } };
		expect(await studio.call("POST", "/posts/a/save", stale)).toMatchObject({ status: 409, body: { code: "moved" } });
		await repo.write("posts/a/seed.md", "---\nstage: seed\n---\n\nOutside.\n");
		for (const [method, action] of [["POST", "save"], ["POST", "step"], ["PUT", "buffer"]] as const) {
			expect(await studio.call(method, `/posts/a/${action}`, { ...stale, to: "shape" })).toMatchObject({ status: 409, body: { code: "disk-changed" } });
		}
		expect(await repo.read("posts/a/seed.md")).toContain("Outside.");
	});

	it("refuses other posts, other files and bad bodies, and writes nothing (INV-1, INV-4)", async () => {
		const { repo, studio } = await setup({ files: { "posts/a/seed.md": SEED, "posts/b/seed.md": SEED } });
		for (const action of ["save", "step", "buffer"]) {
			expect(await studio.write(action, { "seed.md": EDITED }, { to: "shape" }, "b")).toMatchObject({ status: 403 });
			expect(await studio.write(action, { "../b/seed.md": "x" } as PostFiles, { to: "shape" })).toMatchObject({
				status: 400,
				body: { error: expect.stringContaining('"../b/seed.md"') },
			});
		}
		expect((await studio.call("POST", "/posts/a/save", { files: {} })).status).toBe(400);
		expect((await studio.call("POST", "/posts/a/save", { base: "x", files: { "seed.md": 1 } })).status).toBe(400);
		expect((await studio.write("step", {}, { to: "polish" })).status).toBe(400);
		expect(await repo.git("status", "--porcelain")).toBe("");
		expect(await local(repo, "buffer")).toEqual([]);
	});
});

describe("pushes and PRs that fail", () => {
	it("keeps the commit, then retries what the save asked for (REQ-21, REQ-23)", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		await studio.write("save", { "seed.md": EDITED });
		expect(await studio.badge()).toMatchObject({ id: "push-failed", text: "Saved locally · push failed", retry: true });
		expect(await repo.log()).toHaveLength(1);

		expect((await studio.call<StudioState>("POST", "/retry")).body.badge.id).toBe("push-failed");
		await repo.breakPush(false);
		expect((await studio.call<StudioState>("POST", "/retry")).body.badge.text).toBe("blog/a · draft PR #97 · up to date");
	});

	it("commits without a gh login, and says how to log in (REQ-22)", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ loggedIn: false });
		await studio.write("save", { "seed.md": EDITED });
		expect(await studio.badge()).toMatchObject({ text: "Saved locally · PR not opened (gh isn't logged in)", fix: "gh auth login", retry: true });
		expect(await repo.log()).toHaveLength(1);
		await repo.gh.update({ loggedIn: true });
		expect((await studio.call<StudioState>("POST", "/retry")).body.badge.text).toBe("blog/a · draft PR #97 · up to date");
		expect(repo.pushes()).toBe(1);
	});

	it("opens the PR when another gh account has a bad token (REQ-19.1)", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ badAccount: true });
		await studio.write("save", { "seed.md": EDITED });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · up to date");
	});

	it("goes by the last known PR when GitHub doesn't answer (REQ-19.2)", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		await repo.gh.update({ listError: "HTTP 502" });
		expect((await studio.state()).badge.text).toBe("blog/a · draft PR #97 · up to date");
		await studio.write("save", { "notes.md": "x" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · 1 unpushed");
		expect(repo.pushes()).toBe(1);
	});

	it("only looks again when nothing was asked for", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ listError: "HTTP 502" });
		expect((await studio.state()).badge.text).toBe("Saved locally · PR not opened (HTTP 502)");
		await repo.gh.update({ listError: undefined });
		expect((await studio.call<StudioState>("POST", "/retry")).body.badge.id).toBe("no-pr");
		expect(repo.pushes()).toBe(0);
		expect(await repo.gh.calls("pr create")).toEqual([]);
	});

	it("tells the page when the push and PR end, well or not", async () => {
		const { repo, studio } = await setup();
		const last = () => studio.of("state").at(-1)?.data.badge;
		await studio.write("save", { "seed.md": EDITED });
		await vi.waitFor(() => expect(last()?.text).toBe("blog/a · draft PR #97 · up to date"), { timeout: 10_000 });
		await repo.breakPush(true);
		await studio.write("step", { "notes.md": "x" }, { to: "shape" });
		await vi.waitFor(() => expect(last()?.id).toBe("push-failed"), { timeout: 10_000 });
	});

	/** Checks out blog/c, a post of its own, with one commit to push. */
	async function switchBranch(repo: StudioRepo) {
		await repo.git("checkout", "-q", "-b", "blog/c", "origin/main");
		await repo.write("posts/c/seed.md", SEED);
		await repo.git("add", "-A");
		await repo.git("commit", "-qm", "Another post");
	}

	it("Sync pushes the branch checked out since the last state (REQ-20)", async () => {
		const { repo, studio } = await setup();
		await studio.state();
		await switchBranch(repo);
		await studio.call("POST", "/sync");
		expect(repo.pushes()).toBe(1);
		expect((await repo.git("ls-remote", "origin", "refs/heads/blog/c")).split("\t")[0]).toBe((await repo.git("rev-parse", "HEAD")).trim());
	});

	it("leaves a failed push behind on another branch", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		await studio.write("save", { "seed.md": EDITED });
		expect((await studio.badge()).id).toBe("push-failed");
		const before = repo.pushes();
		await switchBranch(repo);
		expect((await studio.state()).badge.text).toBe("blog/c · no PR yet · opens on first save");
		expect((await studio.call<StudioState>("POST", "/retry")).body.badge.id).toBe("no-pr");
		expect(repo.pushes()).toBe(before);
		expect(await repo.gh.calls("pr create")).toEqual([]);
	});

	it("runs one retry at a time", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		const before = repo.pushes();
		await Promise.all([1, 2, 3].map(() => studio.call("POST", "/retry")));
		expect(repo.pushes()).toBe(before + 1);
	});

	it("keeps the new step when its push fails, and a later save doesn't push it (REQ-21.1, REQ-19.2)", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		await repo.breakPush(true);
		await studio.write("step", { "notes.md": "x" }, { to: "shape" });
		expect((await studio.badge()).text).toBe("Saved locally · push failed");
		expect((await studio.view()).step).toBe("shape");

		await repo.breakPush(false);
		const before = repo.pushes();
		expect((await studio.write("save", { "notes.md": "y" })).body.sha).toBeTruthy();
		await studio.badge();
		expect(repo.pushes()).toBe(before);
	});
});

describe("steps", () => {
	it("commits the edit, the step and the stage together, then pushes (REQ-10, REQ-10.1, REQ-14)", async () => {
		const { repo, studio } = await setup();
		const { body } = await studio.write("step", { "seed.md": EDITED }, { to: "shape" });
		expect(body.view).toMatchObject({ step: "shape", stage: "growing" });
		await studio.badge();
		const log = await repo.log();
		expect(log).toHaveLength(1);
		expect(step(0, log)).toBe("Studio-Step: shape");
		expect(repo.pushes()).toBe(1);
	});

	it("commits a step that only raises the stage (REQ-14, REQ-95)", async () => {
		const { repo, studio } = await setup();
		const { body } = await studio.write("step", {}, { to: "shape" });
		expect(body.sha).toBeTruthy();
		expect(body.view).toMatchObject({ step: "shape", stage: "growing" });
		expect(step(0, await repo.log())).toBe("Studio-Step: shape");
		expect(await local(repo, "step")).toEqual([]);
	});

	it("pushes the waiting commits when the step itself makes none (REQ-10.1)", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		await studio.badge();
		await studio.write("save", { "notes.md": "x" });
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · 1 unpushed");
		expect((await studio.write("step", {}, { to: "shape" })).body).not.toHaveProperty("sha");
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · up to date");
		expect(repo.pushes()).toBe(2);
	});

	it("keeps a step with nothing to save until the next save (REQ-09, REQ-95, REQ-95.1)", async () => {
		const { repo, studio } = await setup({ files: { "posts/a/post.md": draftPost("draft").replace("stage", "point: P\naudience: A\nstage") } });
		await studio.write("step", {}, { to: "draft" });
		const { body } = await studio.write("step", {}, { to: "revise" });
		expect(body).not.toHaveProperty("sha");
		expect(await repo.log()).toEqual([]);
		expect(repo.pushes()).toBe(0);
		expect(await local(repo, "step")).toEqual(["a.json"]);
		expect(JSON.parse(await repo.read(".studio/step/a.json"))).toEqual({
			step: "revise",
			at: expect.any(String),
			headSha: (await repo.git("rev-parse", "HEAD")).trim(),
		});
		// A new server, as after a reload.
		expect((await (await serve(repo)).view()).step).toBe("revise");

		await studio.write("save", { "post.md": draftPost("draft", "Changed.") });
		expect(step(0, await repo.log())).toBe("Studio-Step: revise");
		expect(await local(repo, "step")).toEqual([]);
	});

	it.each([
		["another HEAD", { step: "finish", at: "x", headSha: "0000" }],
		["an unknown step", { step: "polish", at: "x" }],
		["not JSON", "{"],
	])("ignores a step file with %s (REQ-09.2)", async (_name, content) => {
		const { repo, studio } = await setup();
		await repo.write(".studio/step/a.json", typeof content === "string" ? content : JSON.stringify(content));
		expect((await studio.view()).step).toBe("seed");
	});

	it("never lowers the stage on the way back (REQ-14)", async () => {
		const { repo, studio } = await setup(published);
		const { body } = await studio.write("step", { "post.md": draftPost("published", "Changed.") }, { to: "draft" });
		expect(body.view).toMatchObject({ step: "draft", stage: "published" });
		expect(step(0, await repo.log())).toBe("Studio-Step: draft");
	});

	it("refuses a move whose gate isn't met, and more than one step forward (REQ-12, REQ-12.1)", async () => {
		const empty = SEED.replace("A thought.", "").replace("More.", "");
		const { repo, studio } = await setup({ files: { "posts/a/seed.md": empty } });
		expect(await studio.write("step", {}, { to: "shape" })).toMatchObject({ status: 409, body: { error: "Needs a seed" } });
		expect(await studio.write("step", { "seed.md": EDITED }, { to: "draft" })).toMatchObject({ status: 409 });
		expect(await repo.git("status", "--porcelain")).toBe("");
		// The edit in the same request can meet the gate.
		expect((await studio.write("step", { "seed.md": EDITED }, { to: "shape" })).status).toBe(200);
		expect(await studio.write("step", {}, { to: "draft" })).toMatchObject({ status: 409, body: { error: "Needs a title, point and audience" } });
	});
});

describe("the buffer and the idle commit", () => {
	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	it("keeps edits in .studio/buffer/, which git ignores, and drops them once saved (REQ-16, REQ-16.1)", async () => {
		const { repo, studio } = await setup();
		expect((await studio.write("buffer", { "seed.md": EDITED })).status).toBe(204);
		expect(await studio.view()).toMatchObject({ files: { "seed.md": SEED }, buffer: { files: { "seed.md": EDITED }, savedAt: expect.any(String) } });
		expect((await studio.state()).badge.id).toBe("unsaved");
		expect(await repo.git("status", "--porcelain")).toBe("");

		await studio.write("save", { "seed.md": EDITED });
		expect(await local(repo, "buffer")).toEqual([]);
		expect(await studio.view()).not.toHaveProperty("buffer");
	});

	it("keeps text typed while a save ran", async () => {
		const { repo, studio } = await setup();
		await studio.write("buffer", { "seed.md": `${EDITED}newer` });
		await studio.write("save", { "seed.md": EDITED });
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
	});

	it("keeps a buffered Shape field that a save doesn't have (REQ-16)", async () => {
		const { repo, studio } = await setup();
		await studio.write("buffer", { "seed.md": EDITED.replace("title:", "title: Typed") });
		await studio.write("save", { "seed.md": EDITED });
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
	});

	it.each([
		["description", "description: Typed"],
		["tags", "tags: [ai]"],
		["heroAlt", 'heroAlt: ""'],
	])("keeps a buffered %s that a save doesn't have (REQ-16)", async (_field, line) => {
		const { repo, studio } = await setup({ files: { "posts/a/post.md": draftPost() } });
		const edited = draftPost("draft", "Edited.");
		await studio.write("buffer", { "post.md": edited.replace("stage:", `${line}\nstage:`) });
		await studio.write("save", { "post.md": edited });
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
	});

	it("drops the buffer for no edits, and ignores but keeps one it can't read", async () => {
		const { repo, studio } = await setup();
		await studio.write("buffer", { "seed.md": EDITED });
		await studio.write("buffer", {});
		expect(await local(repo, "buffer")).toEqual([]);
		await repo.write(".studio/buffer/a.json", "{ broken");
		expect(await studio.view()).not.toHaveProperty("buffer");
		await studio.write("save", { "seed.md": EDITED });
		expect(await repo.read(".studio/buffer/a.json")).toBe("{ broken");
	});

	it("commits after the idle time, with no push and no PR (REQ-18)", async () => {
		const { repo, studio } = await setup(undefined, { idleMs: 400 });
		await studio.write("buffer", { "seed.md": EDITED });
		await vi.waitFor(async () => expect(studio.of("committed")).toHaveLength(1), { timeout: 5000 });
		expect(await repo.log()).toMatchObject([{ subject: "Save a (idle)", trailers: ["Studio-Author: human", "Studio-Step: seed", "Studio-Post: a"] }]);
		expect(studio.of("committed")[0]!.data).toMatchObject({ idle: true, contentHash: (await studio.view()).contentHash });
		await vi.waitFor(async () => expect(await local(repo, "buffer")).toEqual([]));
		expect(repo.pushes()).toBe(0);
		expect(await repo.gh.calls("pr create")).toEqual([]);

		// The next ⌘S has nothing to commit, and still opens the PR.
		await studio.write("save", {});
		expect((await studio.badge()).text).toBe("blog/a · draft PR #97 · up to date");
	});

	it("says why an idle commit failed, and keeps the buffer", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { repo, studio } = await setup(undefined, { idleMs: 300 });
		await writeFile(path.join(repo.root, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'error: no' >&2\nexit 1\n", { mode: 0o755 });
		await studio.write("buffer", { "seed.md": EDITED });
		await vi.waitFor(() => expect(studio.of("idle-failed").map((e) => e.data)).toEqual([{ slug: "a", reason: "Couldn't commit: no" }]), { timeout: 5000 });
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
		expect(await repo.read("posts/a/seed.md")).toBe(SEED);
	});

	it("starts the 2 minutes again for new text only", async () => {
		const { studio } = await setup(undefined, { idleMs: 1200 });
		const { contentHash: base } = await studio.view();
		const put = (text: string) => studio.call("PUT", "/posts/a/buffer", { base, files: { "seed.md": text } });
		await put(EDITED);
		await wait(700);
		await put(`${EDITED}more`);
		await wait(700);
		expect(studio.of("committed")).toEqual([]);
		const again = Date.now();
		await put(`${EDITED}more`);
		await vi.waitFor(() => expect(studio.of("committed")).toHaveLength(1), { timeout: 5000 });
		expect(Date.now() - again).toBeLessThan(1000);
	});

	it("skips the commit when the disk changed first, and keeps the buffer (REQ-18.1)", async () => {
		const { repo, studio } = await setup(undefined, { idleMs: 300 });
		await studio.write("buffer", { "seed.md": EDITED });
		await repo.write("posts/a/seed.md", `${SEED}Outside.\n`);
		await wait(900);
		expect(await repo.log()).toEqual([]);
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
	});

	it("writes a buffer with a stale base before it answers 409", async () => {
		const { repo, studio } = await setup();
		const put = await studio.call("PUT", "/posts/a/buffer", { base: "old", files: { "seed.md": EDITED } });
		expect(put).toMatchObject({ status: 409, body: { code: "disk-changed" } });
		expect(await local(repo, "buffer")).toEqual(["a.json"]);
	});

	it("picks up a buffer an earlier server left", async () => {
		const { repo, studio } = await setup();
		await studio.write("buffer", { "seed.md": EDITED });
		const next = await serve(repo, { idleMs: 200 });
		await next.state();
		await vi.waitFor(async () => expect(await repo.log()).toHaveLength(1), { timeout: 5000 });
	});
});

describe("blocked git (REQ-24, REQ-25)", () => {
	it("refuses saves, steps and the idle commit during a rebase, keeps the buffer, then commits it", async () => {
		const { repo, studio } = await setup(undefined, { idleMs: 300 });
		await mkdir(path.join(repo.root, ".git/rebase-merge"));
		for (const action of ["save", "step"]) {
			expect(await studio.write(action, { "seed.md": EDITED }, { to: "shape" })).toMatchObject({
				status: 409,
				body: { error: "Can't save · rebase in progress", code: "blocked" },
			});
		}
		expect((await studio.write("buffer", { "seed.md": EDITED })).status).toBe(204);
		await new Promise((resolve) => setTimeout(resolve, 700));
		expect(await repo.log()).toEqual([]);
		expect((await studio.state()).badge).toMatchObject({ id: "blocked", retry: true });

		await repo.git("rebase", "--quit");
		await vi.waitFor(async () => expect(await repo.log()).toHaveLength(1), { timeout: 5000 });
	});

	it("answers 409 on a detached HEAD, before the 403 for another post", async () => {
		const { repo, studio } = await setup();
		await repo.git("checkout", "-q", "--detach");
		for (const action of ["save", "step", "buffer"]) {
			expect(await studio.write(action, { "seed.md": EDITED }, { to: "shape" })).toMatchObject({ status: 409, body: { code: "blocked" } });
		}
		expect((await studio.state()).badge.text).toBe("Can't save · detached HEAD");
	});

	it("blocks everything outside a worktree", async () => {
		const { repo } = await setup();
		await repo.git("worktree", "list");
		const outside = { ...repo, root: path.join(repo.dir, "plain") };
		await mkdir(path.join(outside.root, "posts/a"), { recursive: true });
		await writeFile(path.join(outside.root, "posts/a/seed.md"), SEED);
		const studio = await serve(outside);
		expect((await studio.state()).badge).toMatchObject({ text: "Can't save · not a git worktree", reason: expect.stringContaining("not a git repository") });
		expect((await studio.write("save", { "seed.md": EDITED })).status).toBe(409);
		expect((await studio.call("POST", "/sync")).status).toBe(409);
	});

	it("git ignores the working folder (AD-11)", async () => {
		const out = await defaultRun("git", ["check-ignore", ".studio/buffer/x"], { cwd: path.resolve(import.meta.dirname, "../../../..") });
		expect(out).toMatchObject({ code: 0 });
	});
});

describe("changes on disk (REQ-30, REQ-31)", () => {
	it("reports a change made outside, and never its own writes", async () => {
		const { repo, studio } = await setup();
		await studio.write("save", { "seed.md": EDITED });
		const own = await repo.read("posts/a/seed.md");
		await studio.outside("posts/a/seed.md", own);
		await studio.outside("posts/README.md", "Not a post");
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(studio.of("disk-changed")).toEqual([]);

		await studio.outside("posts/a/seed.md", `${own}Outside.\n`);
		await vi.waitFor(() => expect(studio.of("disk-changed")).toHaveLength(1), { timeout: 5000 });
		expect(studio.of("disk-changed")[0]!.data).toEqual({ slug: "a", contentHash: (await studio.view()).contentHash });
	});
});
