// @vitest-environment node
// Finish → Publish and the publish itself, through the routes: a real repo, a
// local bare remote and a gh stub.
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { parseFrontMatter } from "../shared/front-matter.ts";
import type { PostFiles, Step } from "../shared/post.ts";
import type { Preflight } from "../shared/preflight.ts";
import type { PublishProgress } from "../shared/publish.ts";
import { fakeClaude, serveAgents } from "./agents/agent-fixtures.ts";
import { makeStudioRepo, type GhState, type StudioRepo } from "./git-fixtures.ts";
import type { PublishResult } from "./publish.ts";
import type { SaveResult, StudioState } from "./saver.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const POST = '---\ntitle: "A post"\nstage: draft\ndescription: D\ntags: [ai]\n---\n\nThe draft.\n';
const LIVE = POST.replace("stage: draft", "stage: published\npublishedAt: 2026-12-01\nupdatedAt: 2026-12-02");

async function serve(repo: StudioRepo, run = repo.run, idleMs?: number) {
	const status = { of: {} as Record<string, number> };
	const studio = await serveAgents(repo, fakeClaude(), {
		fetch: (async (url: URL) => new Response(null, { status: status.of[url.href] ?? 200 })) as never,
		lookup: async () => [{ address: "93.184.216.34" }],
		run,
		...(idleMs ? { idleMs } : {}),
	});
	cleanups.push(studio.close, studio.settle);
	const send = async <T>(action: string, files: PostFiles = {}, extra: object = {}) => studio.call<T>("POST", `/posts/a/${action}`, { base: (await studio.view()).contentHash, files, ...extra });
	return {
		...studio,
		status,
		send,
		step: (to: Step, files?: PostFiles) => send<SaveResult>("step", files, { to }),
		publish: (files?: PostFiles) => send<PublishResult & { error?: string; code?: string }>("publish", files),
		rows: async () => (await studio.call<PublishProgress>("GET", "/posts/a/publish/progress")).body.rows,
	};
}

async function setup({ post = POST, to = "publish" }: { post?: string; to?: "finish" | "publish" } = {}) {
	const repo = await makeStudioRepo({ files: { "posts/a/post.md": post } });
	cleanups.push(repo.cleanup);
	const studio = await serve(repo);
	expect((await studio.step("finish")).status).toBe(200);
	if (to === "publish") expect((await studio.step("publish")).status).toBe(200);
	await studio.settle();
	return { repo, studio };
}
const states = (rows: PublishProgress["rows"]) => rows.map((r) => r.state);
const dataOf = async (repo: StudioRepo) => parseFrontMatter(await repo.read("posts/a/post.md")).data;
/** Lets the 10 seconds between two questions to GitHub pass. */
const later = () => {
	const now = Date.now();
	vi.spyOn(Date, "now").mockReturnValue(now + 11_000);
};
const HUMAN = ["Studio-Author: human", "Studio-Step: publish", "Studio-Post: a"];

describe("Finish → Publish (REQ-11)", () => {
	it("commits the fields once, with no push and no PR", async () => {
		const { repo, studio } = await setup({ to: "finish" });
		const moved = await studio.step("publish", { "post.md": POST.replace("D\n", "Better\n") });
		expect(moved.body.view.step).toBe("publish");
		await studio.settle();
		expect(await repo.log()).toEqual([{ subject: "Save a", trailers: HUMAN, paths: ["posts/a/post.md"] }]);
		expect(repo.pushes()).toBe(0);
		expect(await repo.gh.calls("pr create")).toEqual([]);
		expect((await studio.view()).stage).toBe("draft");
	});

	it("makes no commit with nothing to save", async () => {
		const { repo, studio } = await setup();
		expect((await studio.view()).step).toBe("publish");
		expect(await repo.log()).toEqual([]);
		expect(repo.pushes()).toBe(0);
	});

	it("refuses while a row fails, a link too, and commits nothing (REQ-72.1)", async () => {
		const { repo, studio } = await setup({ to: "finish" });
		studio.status.of["https://x.dev/gone"] = 404;
		for (const [file, problem] of [
			[POST.replace("tags: [ai]\n", ""), "Preflight has 1 fail: Tags"],
			[POST.replace("The draft.", "[x](https://x.dev/gone)"), "Preflight has 1 fail: Links"],
		] as const) {
			expect(await studio.step("publish", { "post.md": file })).toMatchObject({ status: 409, body: { error: problem, code: "preflight" } });
		}
		expect(await repo.log()).toEqual([]);
		// Only a warning.
		studio.status.of["https://x.dev/gone"] = 500;
		const { body } = await studio.call<Preflight>("GET", "/posts/a/preflight?fresh=1");
		expect(body.contentHash).toBe((await studio.view()).contentHash);
		expect(body.rows.map((r) => r.id)).toEqual(["title", "description", "excerpt", "tags", "tag-list", "hero", "todos", "links"]);
	});
});

it("lets a link to another post pass only when this worktree publishes it (REQ-91)", async () => {
	const { repo, studio } = await setup({ to: "finish" });
	studio.status.of["https://adamslaker.dev/blog/b"] = 404;
	const linked = { "post.md": POST.replace("The draft.", "[b](/blog/b)") };
	await repo.write("posts/b/post.md", POST);
	expect(await studio.step("publish", linked)).toMatchObject({ status: 409, body: { error: "Preflight has 1 fail: Links" } });
	await repo.write("posts/b/post.md", LIVE);
	expect((await studio.step("publish", linked)).status).toBe(200);
});

describe("publish", () => {
	it("commits once, pushes once and marks the PR ready (REQ-73, REQ-73.2, REQ-73.3, REQ-88)", async () => {
		const { repo, studio } = await setup();
		const before = new Date().toISOString();
		const { status, body } = await studio.publish();
		expect(status).toBe(200);
		expect(await repo.log()).toEqual([{ subject: "Publish a", trailers: HUMAN, paths: ["posts/a/post.md"] }]);
		const { publishedAt, ...rest } = await dataOf(repo);
		expect(rest).toEqual({ title: "A post", stage: "published", description: "D", tags: ["ai"] });
		expect((publishedAt as string) >= before).toBe(true);
		expect(body.sha).toBe((await repo.git("rev-parse", "HEAD")).trim());
		expect((await repo.git("ls-remote", "origin", "refs/heads/blog/a")).split("\t")[0]).toBe(body.sha);
		expect(repo.pushes()).toBe(1);
		expect((await repo.gh.calls("pr create"))[0]).toContain("--draft");
		expect(await repo.gh.calls("pr ready")).toEqual([["pr", "ready", "97"]]);
		expect(await repo.gh.calls("pr merge")).toEqual([]);
		expect(body.rows).toMatchObject([
			{ id: "commit", state: "done" },
			{ id: "push", state: "done", why: "blog/a" },
			{ id: "ready", state: "done", why: "PR #97" },
			{ id: "checks", state: "running" },
			{ id: "merged", state: "pending" },
		]);
		expect(body.state.badge.text).toBe("blog/a · PR #97 ready · auto-merge on");
	});

	it("marks the open PR ready, with the edits in the one commit", async () => {
		const { repo, studio } = await setup({ to: "finish" });
		await studio.send("save", { "post.md": POST.replace("D\n", "E\n") });
		await studio.settle();
		await studio.step("publish");
		await studio.publish({ "post.md": POST.replace("D\n", "F\n") });
		expect((await repo.log()).map((c) => c.subject)).toEqual(["Publish a", "Save a"]);
		expect(await dataOf(repo)).toMatchObject({ description: "F" });
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
		expect(await repo.gh.calls("pr ready")).toHaveLength(1);
	});

	it("still publishes after a commit made outside the studio, as /finish-writing's for new tags", async () => {
		const { repo, studio } = await setup();
		await repo.write("src/data/tags.json", '["ai"]\n');
		await repo.git("add", "src/data/tags.json");
		await repo.git("commit", "-q", "-m", "Add tags: ai");
		// The step had no commit to be in, so it's gone.
		expect((await studio.view()).step).toBe("revise");
		expect(states((await studio.publish()).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect((await repo.log()).map((c) => [c.subject, c.paths])).toEqual([["Publish a", ["posts/a/post.md"]], ["Add tags: ai", ["src/data/tags.json"]]]);
		expect((await studio.view()).step).toBe("publish");
	});

	it("keeps publishedAt of a published post, byte for byte, and sets updatedAt (REQ-73.1)", async () => {
		const { repo, studio } = await setup({ post: LIVE });
		await studio.publish({ "post.md": LIVE.replace("The draft.", "Edited.") });
		const now = await repo.read("posts/a/post.md");
		expect(now.replace(/updatedAt: .*/, "")).toBe(LIVE.replace("The draft.", "Edited.").replace(/updatedAt: .*/, ""));
		expect(Date.parse(String((await dataOf(repo)).updatedAt))).toBeGreaterThan(Date.now() - 60_000);
	});

	it("drops an updatedAt older than the first publish", async () => {
		const { repo, studio } = await setup({ post: POST.replace("tags:", "updatedAt: 2026-01-01\ntags:") });
		await studio.publish();
		expect(await dataOf(repo)).not.toHaveProperty("updatedAt");
	});

	it("opens a new PR when the last one merged (REQ-73.3)", async () => {
		const { repo, studio } = await setup();
		const head = (await repo.git("rev-parse", "HEAD")).trim();
		await repo.gh.update({ prs: [{ number: 90, url: "https://github.com/x/pull/90", state: "MERGED", isDraft: false, isCrossRepository: false, headRefOid: head }] });
		const { body } = await studio.publish();
		expect(body.rows[2]).toMatchObject({ state: "done", why: "PR #97" });
		expect(await repo.gh.calls("pr ready")).toEqual([["pr", "ready", "97"]]);
	});

	it("refuses before the commit: a failing row, no text, another version, another post", async () => {
		const { repo, studio } = await setup();
		expect(await studio.publish({ "post.md": POST.replace("The draft.", "TODO") })).toMatchObject({ status: 409, body: { code: "preflight", error: "Preflight has 1 fail: No TODOs" } });
		expect(await studio.call("POST", "/posts/a/publish", { base: "0", files: {} })).toMatchObject({ status: 409, body: { code: "disk-changed" } });
		await repo.write("posts/b/post.md", POST);
		expect(await studio.call("POST", "/posts/b/publish", { base: "0", files: {} })).toMatchObject({ status: 403 });
		expect(await studio.rows()).toEqual([]);
		expect(await studio.publish({ "post.md": POST.replace("The draft.\n", "") })).toMatchObject({ status: 409, body: { error: "Needs text in post.md" } });
		expect(await repo.log()).toEqual([]);
	});
});

describe("failures and Retry (REQ-74, REQ-74.1)", () => {
	it("shows why gh pr ready failed, and Retry does only that", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ readyError: "GraphQL: something broke" });
		const failed = await studio.publish();
		expect(failed.status).toBe(200);
		expect(states(failed.body.rows)).toEqual(["done", "done", "failed", "pending", "pending"]);
		expect(failed.body.rows[2]!.why).toBe("GraphQL: something broke");
		expect(await studio.rows()).toEqual(failed.body.rows);

		await repo.gh.update({ readyError: undefined });
		const again = await studio.publish();
		expect(states(again.body.rows)).toEqual(["done", "done", "done", "running", "pending"]);
		expect(await repo.log()).toHaveLength(1);
		expect(repo.pushes()).toBe(1);
		expect(await repo.gh.calls("pr create")).toHaveLength(1);
	});

	it("never shows an answer from before the PR was marked ready", async () => {
		const { repo } = await setup();
		let held: Promise<void> | null = null;
		let reached = () => {};
		const studio = await serve(repo, async (...args) => {
			// Only the first command after it's set: the publish's own.
			const wait = held;
			held = null;
			if (wait) {
				reached();
				await wait;
			}
			return repo.run(...args);
		});
		await repo.gh.update({ readyError: "broke" });
		await studio.publish();
		await repo.gh.update({ readyError: undefined });
		const { contentHash } = await studio.view();
		let go = () => {};
		const started = new Promise<void>((resolve) => (reached = resolve));
		held = new Promise<void>((resolve) => (go = resolve));
		const retried = studio.call<PublishResult>("POST", "/posts/a/publish", { base: contentHash, files: {} });
		await started;
		// The page looks just then, and GitHub still has a draft.
		expect((await studio.rows())[2]!.state).toBe("failed");
		go();
		expect(states((await retried).body.rows)).toEqual(["done", "done", "done", "running", "pending"]);
	});

	it("shows a failed push on its row and on the badge", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		const { body } = await studio.publish();
		expect(states(body.rows)).toEqual(["done", "failed", "pending", "pending", "pending"]);
		expect(body.rows[1]!.why).toContain("does not appear to be a git repository");
		expect(body.state.badge.id).toBe("push-failed");
		await repo.breakPush(false);
		expect(states((await studio.publish()).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect(await repo.log()).toHaveLength(1);
	});

	it("shows a refused commit on its row, with the text put back", async () => {
		const { repo, studio } = await setup();
		const hook = path.join(repo.root, ".git/hooks/pre-commit");
		await writeFile(hook, "#!/bin/sh\necho 'error: not today' >&2\nexit 1\n", { mode: 0o755 });
		const { status, body } = await studio.publish();
		expect(status).toBe(200);
		expect(body.rows[0]).toMatchObject({ state: "failed", why: "Couldn't commit: not today" });
		expect(await repo.read("posts/a/post.md")).toBe(POST);
		expect(await studio.rows()).toEqual([]);
		await rm(hook);
		expect((await studio.publish()).body.rows[0]!.state).toBe("done");
	});

	it("names gh's login (REQ-73.3)", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ loggedIn: false });
		const { body } = await studio.publish();
		expect(body.rows[2]).toMatchObject({ state: "failed", why: expect.stringContaining("gh isn't logged in"), fix: "gh auth login" });
	});

	it("says it stopped when the dev server restarted halfway (REQ-73.4)", async () => {
		const { repo, studio } = await setup();
		await repo.gh.update({ readyError: "broke" });
		await studio.publish();
		const restarted = await serve(repo);
		expect((await restarted.rows())[2]).toMatchObject({ state: "failed", why: "Stopped before this finished" });
		await repo.gh.update({ readyError: undefined });
		expect(states((await restarted.publish()).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect(await repo.log()).toHaveLength(1);
	});
});

describe("progress on GitHub (REQ-73.4)", () => {
	const check = (name: string, conclusion: string | null) => ({ name, workflowName: "CI", status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion, startedAt: "1" });

	it("follows the checks to the merge, and asks GitHub at most every 10 seconds", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		const asked = (await repo.gh.calls("pr view")).length;
		await studio.rows();
		expect(await repo.gh.calls("pr view")).toHaveLength(asked);

		const next = async (change: Partial<GhState>) => {
			await repo.gh.update(change);
			later();
			return (await studio.rows()).slice(3);
		};
		expect(await next({ checks: [check("test", null), check("lint", "FAILURE")] })).toMatchObject([{ state: "running", why: "1 of 2 still running" }, { state: "pending" }]);
		expect(await next({ checks: [check("test", "SUCCESS"), check("lint", "FAILURE")] })).toMatchObject([{ state: "failed", why: "Failed on GitHub: lint" }, { state: "pending" }]);
		expect(await next({ checks: [check("test", "SUCCESS"), check("lint", "SUCCESS")] })).toMatchObject([{ state: "done" }, { state: "running" }]);
		// Offline for a moment: what's known stays.
		expect(await next({ listError: "error connecting to api.github.com" })).toMatchObject([{ state: "running", why: expect.stringContaining("Couldn't ask GitHub") }, { state: "pending" }]);
		const prs = (await repo.gh.get()).prs.map((pr) => ({ ...pr, state: "MERGED" as const }));
		expect(await next({ listError: undefined, prs })).toMatchObject([{ state: "done" }, { state: "done" }]);
		// A merged publish has nothing left to do.
		const { body } = await studio.publish();
		expect(states(body.rows)).toEqual(Array(5).fill("done"));
		expect(await repo.log()).toHaveLength(1);
	});

	it("fails the checks row when the PR conflicts with main, which starts no checks", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.gh.update({ mergeable: "CONFLICTING" });
		later();
		expect((await studio.rows()).slice(3)).toMatchObject([{ state: "failed", why: expect.stringMatching(/conflicts with main.*by hand.*merge commit/) }, { state: "pending" }]);
	});

	describe("a merged publish, when HEAD isn't the merged PR's head", () => {
		const DONE = Array(5).fill("done");
		const merge = async (repo: StudioRepo, change: { headRefOid?: string; mergedAt?: string }) =>
			repo.gh.update({ prs: (await repo.gh.get()).prs.map((pr) => ({ ...pr, state: "MERGED" as const, ...change })) });
		/** Retry has nothing to do: no second PR. */
		const expectMerged = async ({ repo, studio }: Awaited<ReturnType<typeof setup>>) => {
			later();
			expect(states(await studio.rows())).toEqual(DONE);
			expect(states((await studio.publish()).body.rows)).toEqual(DONE);
			expect(await repo.gh.calls("pr create")).toHaveLength(1);
		};

		it("counts a publish that's on main, in a worktree made or updated from it", async () => {
			const at = await setup();
			const { repo } = at;
			await at.studio.publish();
			await repo.git("checkout", "-q", "main");
			await repo.git("merge", "-q", "--no-ff", "blog/a", "-m", "Merge PR");
			await repo.git("push", "-q", "origin", "main");
			await repo.git("checkout", "-q", "-B", "blog/a", "main");
			// Not even GitHub has to know.
			await repo.gh.update({ prs: [] });
			await expectMerged(at);
		});

		it("counts one that the merged PR's head has", async () => {
			const at = await setup();
			await at.studio.publish();
			await merge(at.repo, {});
			await at.repo.write("src/x.ts", "x\n");
			await at.repo.git("add", "src/x.ts");
			await at.repo.git("commit", "-q", "-m", "fix: x");
			await expectMerged(at);
		});

		it("counts one that was pushed before 'Update branch' gave the PR a head this repo doesn't have", async () => {
			const at = await setup();
			await at.studio.publish();
			await merge(at.repo, { headRefOid: "f".repeat(40), mergedAt: new Date(Date.now() + 2000).toISOString() });
			await expectMerged(at);
		});

		it("doesn't count one that was pushed after that merge", async () => {
			const { repo, studio } = await setup();
			await repo.gh.update({ prs: [{ number: 90, url: "https://github.com/x/pull/90", state: "MERGED", isDraft: false, isCrossRepository: false, headRefOid: "f".repeat(40), mergedAt: "2026-01-01T00:00:00Z" }] });
			expect((await studio.publish()).body.rows[2]).toMatchObject({ state: "done", why: "PR #97" });
			expect(await repo.gh.calls("pr ready")).toEqual([["pr", "ready", "97"]]);
		});
	});

	it("counts an edit on disk that isn't committed as not published", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.write("posts/a/post.md", (await repo.read("posts/a/post.md")).replace("The draft.", "Edited."));
		expect(await studio.rows()).toEqual([]);
		expect((await studio.publish()).body.rows[0]!.state).toBe("done");
		expect((await repo.log()).map((c) => c.subject)).toEqual(["Publish a", "Publish a"]);
		expect(await repo.git("show", "HEAD:posts/a/post.md")).toContain("Edited.");
	});

	it("shows a PR that was closed without a merge, and Retry opens another", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.gh.update({ prs: (await repo.gh.get()).prs.map((pr) => ({ ...pr, state: "CLOSED" as const })) });
		later();
		expect((await studio.rows())[3]).toMatchObject({ state: "failed", why: "PR #97 was closed without a merge" });
		expect((await studio.publish()).body.rows[2]).toMatchObject({ state: "done", why: "PR #98" });
	});

	it("has no rows once something newer than the publish is saved, or for another post", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await studio.step("finish", { "post.md": (await repo.read("posts/a/post.md")).replace("D\n", "E\n") });
		await studio.settle();
		expect(await studio.rows()).toEqual([]);
		await repo.write("posts/b/post.md", LIVE);
		expect((await studio.call<PublishProgress>("GET", "/posts/b/publish/progress")).body).toEqual({ rows: [] });
	});

	it("keeps the post busy while it publishes, and shows the running row", async () => {
		const { studio } = await setup();
		const publishing = studio.publish();
		await vi.waitFor(async () => expect(states(await studio.rows())).toContain("running"), { interval: 5 });
		expect(await studio.step("finish")).toMatchObject({ status: 409, body: { error: "The post is being published" } });
		await publishing;
	});
});

/**
 * A run that holds the first `gh pr list` after a push once `trap()` is called:
 * the publish has pushed and is about to mark the PR ready.
 */
function holdAfterPush(repo: StudioRepo) {
	let armed = false;
	let pushed = false;
	let reached = () => {};
	let go = () => {};
	const at = new Promise<void>((resolve) => (reached = resolve));
	const held = new Promise<void>((resolve) => (go = resolve));
	const run: StudioRepo["run"] = async (file, args, options) => {
		if (armed && pushed && file === "gh" && args[0] === "pr" && args[1] === "list") {
			armed = false;
			reached();
			await held;
		}
		const out = await repo.run(file, args, options);
		if (armed && file === "git" && args.includes("push")) pushed = true;
		return out;
	};
	return { run, trap: () => (armed = true), at, release: () => go() };
}

const UNDO = ["pr", "ready", "97", "--undo"];
const isDraft = async (repo: StudioRepo) => (await repo.gh.get()).prs.find((pr) => pr.number === 97)?.isDraft;
/** Where a command first ran, in the order every command ran. */
const indexOf = (repo: StudioRepo, command: string[]) => repo.commands.findIndex((c) => JSON.stringify(c) === JSON.stringify(command));
const lastPush = (repo: StudioRepo) => repo.commands.findLastIndex(([file, command]) => file === "git" && command === "push");

describe("after Publish, a new commit puts the PR back to draft (REQ-19, REQ-10, REQ-20)", () => {
	const edited = async (repo: StudioRepo, text = "Fixed after the publish.") => ({ "post.md": (await repo.read("posts/a/post.md")).replace("The draft.", text) });

	it("keeps a save local, puts the PR back to draft and shows it as unpushed", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		expect(await isDraft(repo)).toBe(false);
		expect((await studio.send<SaveResult>("save", await edited(repo))).status).toBe(200);
		await studio.settle();
		await vi.waitFor(async () => expect(await isDraft(repo)).toBe(true));
		expect((await repo.gh.calls("pr ready")).at(-1)).toEqual(UNDO);
		expect(repo.pushes()).toBe(1);
		const { body } = await studio.call<StudioState>("GET", "/state");
		expect(body.badge).toMatchObject({ id: "unpushed", text: "blog/a · draft PR #97 · 1 unpushed" });
		// The Publish pane has nothing to show until Adam publishes again, which runs the preflight again.
		expect(await studio.rows()).toEqual([]);
		expect(states((await studio.publish()).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		// The post never went live, so its dates stay and there's nothing for a second Publish commit to change.
		expect((await repo.log()).map((c) => c.subject)).toEqual(["Save a", "Publish a"]);
		expect(await isDraft(repo)).toBe(false);
		expect(states(await studio.rows()).slice(0, 3)).toEqual(["done", "done", "done"]);
	});

	it("warns with the PR error when it can't put the PR back to draft", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.gh.update({ readyError: "GraphQL: no" });
		await studio.send<SaveResult>("save", await edited(repo));
		await studio.settle();
		await vi.waitFor(async () => {
			const { body } = await studio.call<StudioState>("GET", "/state");
			expect(body.badge).toMatchObject({ id: "unpushed", dot: "warning", text: "blog/a · PR #97 ready · 1 unpushed", reason: "GraphQL: no", retry: true });
		});
		const { body } = await studio.call<StudioState>("GET", "/state");
		expect(repo.pushes()).toBe(1);
		// Retry tries the undo again.
		await repo.gh.update({ readyError: undefined });
		await studio.call("POST", "/retry");
		expect(await isDraft(repo)).toBe(true);
		expect((await studio.call<StudioState>("GET", "/state")).body.badge.text).toBe("blog/a · draft PR #97 · 1 unpushed");
		expect(repo.pushes()).toBe(1);
	});

	it("puts the PR back to draft before a step change pushes", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		expect((await studio.step("revise", await edited(repo))).status).toBe(200);
		await studio.settle();
		expect(repo.pushes()).toBe(2);
		expect(indexOf(repo, ["gh", ...UNDO])).toBeGreaterThan(-1);
		expect(indexOf(repo, ["gh", ...UNDO])).toBeLessThan(lastPush(repo));
		expect(await isDraft(repo)).toBe(true);
		expect((await studio.call<StudioState>("GET", "/state")).body.badge.text).toBe("blog/a · draft PR #97 · up to date");
	});

	it("pushes nothing when a step change can't put the PR back to draft, and says why", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.gh.update({ readyError: "GraphQL: no" });
		await studio.step("revise", await edited(repo));
		await studio.settle();
		expect(repo.pushes()).toBe(1);
		const { body } = await studio.call<StudioState>("GET", "/state");
		expect(body.badge.id).toBe("push-failed");
		expect(body.git.pushError?.reason).toBe("Couldn't turn PR #97 back to draft: GraphQL: no");
	});

	it("Sync puts the PR back to draft first, then pushes", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		await repo.gh.update({ readyError: "GraphQL: no" });
		await studio.send<SaveResult>("save", await edited(repo));
		await studio.settle();
		expect(await isDraft(repo)).toBe(false);
		// Still refused: nothing goes into the ready PR.
		await studio.call("POST", "/sync");
		expect(repo.pushes()).toBe(1);
		await repo.gh.update({ readyError: undefined });
		const before = repo.commands.length;
		await studio.call("POST", "/sync");
		const undo = indexOf(repo, ["gh", ...UNDO]);
		expect(repo.commands.slice(before).some((c) => JSON.stringify(c) === JSON.stringify(["gh", ...UNDO]))).toBe(true);
		expect(undo).toBeLessThan(lastPush(repo));
		expect(repo.pushes()).toBe(2);
		expect(await isDraft(repo)).toBe(true);
	});

	it("puts the PR back to draft on a save after a restart, with no PR known when the commit lands", async () => {
		const { repo, studio } = await setup();
		await studio.publish();
		const restarted = await serve(repo);
		await restarted.send<SaveResult>("save", await edited(repo));
		await restarted.settle();
		await vi.waitFor(async () => expect(await isDraft(repo)).toBe(true));
		expect(repo.pushes()).toBe(1);
	});

	it("leaves the PR ready after a publish with nothing to change, on Sync and on a step with nothing to save", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		await studio.publish();
		await studio.send<SaveResult>("save", await edited(repo));
		await studio.settle();
		await repo.breakPush(false);
		expect(states((await studio.publish()).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect((await repo.log())[0]!.subject).toBe("Save a");
		expect(await isDraft(repo)).toBe(false);
		await studio.call("POST", "/sync");
		expect((await studio.step("finish")).status).toBe(200);
		await studio.settle();
		expect(await isDraft(repo)).toBe(false);
		expect((await repo.gh.calls("pr ready")).filter((c) => c.includes("--undo"))).toEqual([]);
	});
});

describe("while Publish runs (REQ-73, REQ-74)", () => {
	it("answers ⌘S with 409 busy, and keeps the edits", async () => {
		const repo = await makeStudioRepo({ files: { "posts/a/post.md": POST } });
		cleanups.push(repo.cleanup);
		const hold = holdAfterPush(repo);
		const studio = await serve(repo, hold.run);
		await studio.step("finish");
		await studio.step("publish");
		await studio.settle();
		hold.trap();
		const publishing = studio.publish();
		await hold.at;
		const file = { "post.md": (await repo.read("posts/a/post.md")).replace("The draft.", "Typed meanwhile.") };
		expect(await studio.send("save", file)).toMatchObject({ status: 409, body: { code: "busy", error: "The post is being published" } });
		expect((await studio.call("PUT", "/posts/a/buffer", { base: (await studio.view()).contentHash, files: file })).status).toBe(204);
		hold.release();
		expect(states((await publishing).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect((await repo.log()).map((c) => c.subject)).toEqual(["Publish a"]);
		expect(await repo.read(".studio/buffer/a.json")).toContain("Typed meanwhile.");
	});

	it("holds the idle commit until the publish ends", async () => {
		const repo = await makeStudioRepo({ files: { "posts/a/post.md": POST } });
		cleanups.push(repo.cleanup);
		const hold = holdAfterPush(repo);
		const studio = await serve(repo, hold.run, 300);
		await studio.step("finish");
		await studio.step("publish");
		await studio.settle();
		hold.trap();
		const publishing = studio.publish();
		await hold.at;
		const file = { "post.md": (await repo.read("posts/a/post.md")).replace("The draft.", "Typed meanwhile.") };
		expect((await studio.call("PUT", "/posts/a/buffer", { base: (await studio.view()).contentHash, files: file })).status).toBe(204);
		await new Promise((resolve) => setTimeout(resolve, 900));
		expect((await repo.log()).map((c) => c.subject)).toEqual(["Publish a"]);
		hold.release();
		expect(states((await publishing).body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		await vi.waitFor(async () => expect((await repo.log()).map((c) => c.subject)).toEqual(["Save a (idle)", "Publish a"]), { timeout: 5000 });
		// A commit after the publish, so the PR goes back to draft.
		await vi.waitFor(async () => expect(await isDraft(repo)).toBe(true), { timeout: 5000 });
	});

	it("fails the ready row when a commit lands after the publish commit, and Retry publishes again", async () => {
		const repo = await makeStudioRepo({ files: { "posts/a/post.md": POST } });
		cleanups.push(repo.cleanup);
		const hold = holdAfterPush(repo);
		const studio = await serve(repo, hold.run);
		await studio.step("finish");
		await studio.step("publish");
		await studio.settle();
		hold.trap();
		const publishing = studio.publish();
		await hold.at;
		await repo.write("posts/a/notes.md", "A note from outside.\n");
		await repo.git("add", "posts/a/notes.md");
		await repo.git("commit", "-q", "-m", "Outside note");
		hold.release();
		const { body } = await publishing;
		expect(states(body.rows)).toEqual(["done", "done", "failed", "pending", "pending"]);
		expect(body.rows[2]!.why).toBe("A change landed after the publish commit. Publish again.");
		expect(await repo.gh.calls("pr ready")).toEqual([]);
		expect(await isDraft(repo)).toBe(true);

		const again = await studio.publish();
		expect(states(again.body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		expect(await isDraft(repo)).toBe(false);
	});
});

describe("the dates of a publish again (REQ-73)", () => {
	it("keeps publishedAt and adds no updatedAt after a failed push and a save", async () => {
		const { repo, studio } = await setup();
		await repo.breakPush(true);
		expect(states((await studio.publish()).body.rows).slice(0, 2)).toEqual(["done", "failed"]);
		const { publishedAt } = await dataOf(repo);
		await studio.send<SaveResult>("save", { "post.md": (await repo.read("posts/a/post.md")).replace("The draft.", "Fixed.") });
		await studio.settle();
		await repo.breakPush(false);
		const { body } = await studio.publish();
		expect(states(body.rows).slice(0, 3)).toEqual(["done", "done", "done"]);
		const data = await dataOf(repo);
		expect(data.publishedAt).toBe(publishedAt);
		expect(data).not.toHaveProperty("updatedAt");
		expect(await repo.git("show", "origin/blog/a:posts/a/post.md")).toContain("Fixed.");
		// A reload shows the same rows.
		expect(states(await studio.rows()).slice(0, 3)).toEqual(["done", "done", "done"]);
	});

	it("keeps publishedAt and sets updatedAt when origin/main has the post published", async () => {
		const { repo, studio } = await setup({ post: LIVE });
		await studio.publish({ "post.md": LIVE.replace("The draft.", "Edited.") });
		const data = await dataOf(repo);
		expect(data.publishedAt).toBe("2026-12-01");
		expect(Date.parse(String(data.updatedAt))).toBeGreaterThan(Date.now() - 60_000);
	});
});

describe("Restore (REQ-59, REQ-14)", () => {
	it("keeps the current stage, publishedAt and updatedAt, and brings back the rest", async () => {
		const { repo, studio } = await setup({ post: POST.replace("tags:", "updatedAt: 2026-01-01\ntags:"), to: "finish" });
		await studio.send<SaveResult>("save", { "post.md": (await repo.read("posts/a/post.md")).replace("The draft.", "The old text.") });
		await studio.settle();
		const old = (await repo.git("rev-parse", "HEAD")).trim();
		await studio.step("publish");
		await studio.publish({ "post.md": (await repo.read("posts/a/post.md")).replace("The old text.", "The new text.") });
		const { publishedAt } = await dataOf(repo);
		const restored = await studio.send<{ sha?: string }>("restore", {}, { sha: old });
		expect(restored.status).toBe(200);
		expect(restored.body.sha).toBeDefined();
		const file = await repo.read("posts/a/post.md");
		expect(file).toContain("The old text.");
		const data = await dataOf(repo);
		expect(data).toMatchObject({ stage: "published", publishedAt });
		expect(data).not.toHaveProperty("updatedAt");
		expect((await repo.log())[0]!.subject).toBe(`Restore ${old.slice(0, 7)}`);
	});
});
