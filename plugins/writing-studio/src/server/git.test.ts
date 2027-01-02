// @vitest-environment node
// The git port: its guard, and its commits, pushes and PRs against a real repo
// with a local bare remote and a gh stub.
import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeStudioRepo, SEED, type StudioRepo } from "./git-fixtures.ts";
import { createGitPort, guardedRun, readChecks, redact, refusal, type PostCommit } from "./git.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const repos: StudioRepo[] = [];
afterEach(async () => {
	for (const repo of repos.splice(0)) await repo.cleanup();
});
async function setup(options?: Parameters<typeof makeStudioRepo>[0]) {
	const repo = await makeStudioRepo(options);
	repos.push(repo);
	return { repo, port: createGitPort(repo.root, repo.run) };
}
const save = (files: Record<string, string>, extra: Partial<PostCommit> = {}): PostCommit => ({
	slug: "a",
	files,
	author: { kind: "human" },
	step: "seed",
	subject: "Save a",
	...extra,
});
const PR_TEXT = { title: "Blog draft: a", body: "Body" };

describe("the guard (INV-5, REQ-97)", () => {
	const commit = ["commit", "--only", "--trailer", "Studio-Author: human", "-m", "Save a"];
	const push = ["push", "-u", "origin"];
	const ref = "refs/heads/blog/a:refs/heads/blog/a";
	const create = ["pr", "create", "--draft", "--base", "main", "--head", "blog/a", "--title", "T", "--body", "B"];

	const put = ({ bucket = "adamslaker-dev-media", key = "blog/a/0123456789ab-hero.png", type = "image/png" } = {}) => ["r2", "object", "put", `${bucket}/${key}`, "--file", "/tmp/x", "--content-type", type, "--remote"];

	it.each([
		["git", [...commit, "--", "posts/a"]],
		["git", [...push, ref]],
		["git", ["add", "-A", "--", "posts/a"]],
		["git", ["show", "--no-textconv", `${"a".repeat(40)}:posts/a/post.md`]],
		["git", ["show", "--no-textconv", `${"a".repeat(40)}:posts/a/seed.md`]],
		["git", ["show", "--no-textconv", `${"a".repeat(40)}:posts/a/notes.md`]],
		["git", ["rev-list", "HEAD", "--not", "--remotes=origin"]],
		["gh", create],
		["gh", ["pr", "ready", "97"]],
		["gh", ["pr", "ready", "97", "--undo"]],
		["gh", ["pr", "view", "97", "--json", "state,mergedAt,mergeable,statusCheckRollup"]],
		["wrangler", ["whoami", "--json"]],
		["wrangler", put()],
		["wrangler", put({ key: "blog/a-1/0123456789ab-x.webp", type: "image/webp" })],
		// A title is a value, whatever it says.
		["gh", [...create.slice(0, -3), "--force", "--body", "B"]],
	])("runs %s %j", (file, args) => {
		expect(refusal(file, args)).toBeNull();
	});

	it.each([
		["git", [...commit, "--amend", "--", "posts/a"]],
		["git", [...commit, "--am", "--", "posts/a"]],
		["git", ["commit", "-m", "x", "--trailer", "a: b", "--", "posts/a"]],
		["git", ["commit", "--only", "-m", "x", "--", "posts/a"]],
		["git", [...commit, "--allow-empty", "--", "posts/a"]],
		["git", commit],
		["git", [...commit, "--", "README.md"]],
		["git", [...commit, "--", "posts/../src"]],
		["git", [...commit, "--", "posts/a", "posts/b"]],
		["git", ["add", "-A", "--", "."]],
		["git", ["add", "-A"]],
		...["--force", "-f", "-fu", "-uf", "--force-with-lease", "--force-with-lease=main", "--force-if-includes", "--forc", "--mirror", "--delete", "-d", "--prune", "--all", "--tags"].map(
			(option) => ["git", [...push, option, ref]] as [string, string[]],
		),
		...["+main", "+refs/heads/blog/a:refs/heads/blog/a", ":blog/a", ":refs/heads/blog/a", "main", "HEAD", "refs/heads/blog/a:refs/heads/main", "refs/heads/main:refs/heads/main"].map(
			(refspec) => ["git", [...push, refspec]] as [string, string[]],
		),
		["git", push],
		["git", [...push, ref, ref]],
		["git", ["push", "-u", "upstream", ref]],
		...["rebase", "merge", "reset", "checkout", "branch", "update-ref", "gc", "stash", "mv", "config"].map((c) => ["git", [c]] as [string, string[]]),
		["git", ["-c", "alias.log=!rm", "log"]],
		["git", ["symbolic-ref", "HEAD", "refs/heads/main"]],
		["git", ["log", "--output=x"]],
		["git", ["rev-list", "HEAD", "--not", "--remotes=other"]],
		...["HEAD:posts/a/post.md", `${"a".repeat(40)}:posts/a/secret.md`, `${"a".repeat(40)}:.dev.vars`, `${"a".repeat(40)}:posts/a/../../x/post.md`, "a".repeat(40)].map(
			(object) => ["git", ["show", "--no-textconv", object]] as [string, string[]],
		),
		["git", ["show", `${"a".repeat(40)}:posts/a/post.md`]],
		["git", ["show", "--no-textconv", "--output=x", `${"a".repeat(40)}:posts/a/post.md`]],
		["git", []],
		["gh", ["pr", "merge", "97"]],
		["gh", ["pr", "merge", "--auto", "--merge", "97"]],
		["gh", ["pr", "ready"]],
		["gh", ["pr", "ready", "97", "98"]],
		["gh", ["pr", "ready", "97", "--undo", "98"]],
		["gh", ["pr", "ready", "blog/b"]],
		["gh", ["pr", "view", "97"]],
		["gh", ["pr", "view", "97", "--json", "state", "--web"]],
		["gh", ["api", "repos"]],
		["gh", create.filter((a) => a !== "--draft")],
		["wrangler", ["whoami"]],
		["wrangler", ["login"]],
		["wrangler", ["deploy"]],
		["wrangler", ["r2", "object", "delete", "adamslaker-dev-media/blog/a/0123456789ab-hero.png", "--remote"]],
		["wrangler", put().filter((a) => a !== "--remote")],
		["wrangler", [...put(), "--jurisdiction", "eu"]],
		["wrangler", put({ bucket: "other" })],
		["wrangler", put({ type: "text/html" })],
		...["blog/a/hero.png", "blog/a/0123456789ab-hero.gif", "blog/../0123456789ab-x.png", "transfers/0123456789ab-x.png", "blog/a/0123456789ab-hero.png/x"].map((key) => ["wrangler", put({ key })] as [string, string[]]),
		["constructor", ["name"]],
	])("refuses %s %j before it runs", async (file, args) => {
		const run = vi.fn();
		await expect(guardedRun("/repo", run, file as "git", args)).rejects.toThrow("The studio doesn't run");
		expect(run).not.toHaveBeenCalled();
	});

	it("keeps credentials and tokens out of messages (INV-7)", async () => {
		const text = "fatal: unable to access 'https://adam:ghp_abc123@github.com/a/b.git/': token github_pat_11AA_bb";
		expect(redact(text)).toBe("fatal: unable to access 'https://github.com/a/b.git/': token [token removed]");
		const run = vi.fn().mockRejectedValue(new Error("Command failed: git push https://x:y@host/r"));
		await expect(guardedRun("/repo", run, "git", ["ls-files", "--unmerged"])).rejects.toThrow("git push https://host/r");
	});

	it("the server never renames a post folder (REQ-81)", async () => {
		for (const name of (await readdir(import.meta.dirname)).filter((n) => /\.(ts|mjs)$/.test(n) && !n.includes("test") && !n.includes("fixtures"))) {
			const source = await readFile(path.join(import.meta.dirname, name), "utf8");
			// saver.ts renames its own temporary file in .studio/.
			for (const call of source.match(/\brename\([^)]*\)/g) ?? []) expect([name, call]).toEqual([expect.stringMatching(/saver|files/), expect.stringMatching(/te?mp/)]);
		}
	});
});

describe("commit", () => {
	it("commits only the post folder, with three trailers, and leaves hand-staged files staged (REQ-15, REQ-96, INV-1, INV-2)", async () => {
		const { repo, port } = await setup();
		await repo.write("README.md", "Changed\n");
		await repo.git("add", "README.md");
		await repo.write("src/other.ts", "x\n");

		const result = await port.commit(save({ "seed.md": SEED.replace("More.", "More and more."), "notes.md": "New" }));

		expect(result).toEqual({ sha: (await repo.git("rev-parse", "HEAD")).trim() });
		expect(await repo.log()).toEqual([
			{
				subject: "Save a",
				trailers: ["Studio-Author: human", "Studio-Step: seed", "Studio-Post: a"],
				paths: ["posts/a/notes.md", "posts/a/seed.md"],
			},
		]);
		expect(await repo.git("status", "--porcelain")).toBe("M  README.md\n?? src/\n");
	});

	it("labels an agent's commit with the agent and its setting, and reads it back (REQ-37.1, INV-2)", async () => {
		const { repo, port } = await setup();
		const author = { kind: "agent", agent: "drafter", setting: "claude/opus · high" } as const;
		await port.commit(save({ "post.md": "Text\n" }, { author, step: "draft", subject: "Draft v1 of a: First" }));
		expect((await repo.log())[0]!.trailers).toEqual(["Studio-Author: agent", "Studio-Agent: drafter", "Studio-Setting: claude/opus · high", "Studio-Step: draft", "Studio-Post: a"]);
		const [commit] = await port.commits();
		expect(commit).toMatchObject({ subject: "Draft v1 of a: First", author: "agent", agent: "drafter", step: "draft", post: "a" });
		expect(await port.show(commit!.sha, "posts/a/post.md")).toBe("Text\n");
		expect(await port.show(commit!.sha, "posts/b/post.md")).toBeNull();
	});

	it("makes no empty commit (REQ-32)", async () => {
		const { repo, port } = await setup();
		expect(await port.commit(save({ "seed.md": SEED }))).toEqual({ noop: true });
		expect(await port.commit(save({}))).toEqual({ noop: true });
		expect(await repo.log()).toEqual([]);
	});

	it.each(["../../README.md", "../b/post.md", "/etc/hosts", ".git/config", "sub/post.md", ""])("refuses the file name %j before writing (INV-1)", async (name) => {
		const { repo, port } = await setup();
		await expect(port.commit(save({ "seed.md": "changed", [name]: "x" }))).rejects.toThrow(`not "${name}"`);
		expect(await repo.git("status", "--porcelain")).toBe("");
	});

	it("refuses a symlinked file, folder or posts/ before writing (INV-1)", async () => {
		const { repo, port } = await setup();
		const at = (name: string) => path.join(repo.root, name);
		await symlink("../../README.md", at("posts/a/notes.md"));
		await expect(port.commit(save({ "seed.md": "changed", "notes.md": "x" }))).rejects.toThrow("posts/a/notes.md isn't a regular file");
		await expect(port.commit(save({ "seed.md": "changed" }))).rejects.toThrow("posts/a/notes.md isn't a regular file");
		expect(await repo.read("README.md")).toBe("Hello\n");
		expect(await repo.read("posts/a/seed.md")).toBe(SEED);

		await rm(at("posts/a"), { recursive: true });
		await mkdir(at("elsewhere"));
		await symlink("../elsewhere", at("posts/a"));
		await expect(port.commit(save({ "seed.md": "changed" }))).rejects.toThrow("posts/a isn't a regular folder");
		await rm(at("posts"), { recursive: true });
		await mkdir(at("elsewhere/a"));
		await symlink("elsewhere", at("posts"));
		await expect(port.commit(save({ "seed.md": "changed" }))).rejects.toThrow("posts isn't a regular folder");
		expect(await readdir(at("elsewhere/a"))).toEqual([]);
	});

	it("refuses another post (INV-4)", async () => {
		const { port } = await setup({ files: { "posts/a/seed.md": SEED, "posts/b/seed.md": SEED } });
		await expect(port.commit(save({ "seed.md": "x" }, { slug: "b" }))).rejects.toMatchObject({ status: 403 });
	});

	it("puts the files back when git refuses the commit", async () => {
		const { repo, port } = await setup();
		await writeFile(path.join(repo.root, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'error: no commits today' >&2\nexit 1\n", { mode: 0o755 });
		await expect(port.commit(save({ "seed.md": "changed", "notes.md": "new" }))).rejects.toThrow("Couldn't commit: no commits today");
		expect(await repo.read("posts/a/seed.md")).toBe(SEED);
		expect(await repo.git("status", "--porcelain")).toBe("");
	});

	it("runs one write at a time, and a failed one doesn't stop the next (AD-10)", async () => {
		const { repo, port } = await setup();
		const results = await Promise.allSettled([
			port.commit(save({ "seed.md": `${SEED}1` })),
			port.commit(save({ "../x": "" })),
			port.commit(save({ "seed.md": `${SEED}2` })),
			port.commit(save({ "seed.md": `${SEED}3` })),
		]);
		expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled"]);
		expect(await repo.log()).toHaveLength(3);
		expect(await repo.read("posts/a/seed.md")).toBe(`${SEED}3`);
	});
});

describe("state (REQ-24, REQ-25)", () => {
	async function conflicted() {
		const { repo, port } = await setup();
		await repo.write("posts/a/seed.md", "mine\n");
		await repo.git("commit", "-qam", "Mine");
		await repo.git("checkout", "-q", "-b", "other", "main");
		await repo.write("posts/a/seed.md", "theirs\n");
		await repo.git("commit", "-qam", "Theirs");
		await repo.write("clean.md", "x\n");
		await repo.git("add", "-A");
		await repo.git("commit", "-qm", "Clean");
		await repo.git("checkout", "-q", "blog/a");
		return { repo, port };
	}

	it("counts what origin doesn't have, against main until the first push", async () => {
		const { repo, port } = await setup();
		await repo.git("fetch", "-q");
		expect(await port.state()).toMatchObject({ unavailable: null, blocked: null, branch: "blog/a", worktreePost: "a", unpushed: 0, dirty: false, lastPush: null });
		await port.commit(save({ "seed.md": `${SEED}1` }));
		expect(await port.state()).toMatchObject({ unpushed: 1 });
		expect(await port.push()).toEqual({ ok: true });
		expect(await port.state()).toMatchObject({ unpushed: 0, lastPush: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
		await repo.write("posts/a/notes.md", "by hand");
		expect(await port.state()).toMatchObject({ dirty: true });
	});

	it("knows a rebase, and keeps the branch being rebased", async () => {
		const { repo, port } = await conflicted();
		await repo.git("rebase", "other").catch(() => {});
		expect(await port.state()).toMatchObject({ blocked: "rebase", branch: "blog/a", worktreePost: "a" });
		await expect(port.commit(save({ "seed.md": "x" }))).rejects.toMatchObject({ status: 409, code: "blocked", message: "Can't save · rebase in progress" });
	});

	it.each([
		["merge-conflict", ["merge", "other"]],
		["merge", ["merge", "--no-commit", "-s", "ours", "other"]],
		["cherry-pick", ["cherry-pick", "--no-commit", "other"]],
		["revert", ["revert", "--no-commit", "HEAD"]],
	])("knows a %s", async (blocked, args) => {
		const { repo, port } = await conflicted();
		await repo.git(...args).catch(() => {});
		// --no-commit leaves no marker for a cherry-pick, so stand in for one that stopped.
		if (blocked === "cherry-pick") await repo.git("update-ref", "CHERRY_PICK_HEAD", "other");
		if (blocked === "revert") await repo.git("update-ref", "REVERT_HEAD", "HEAD");
		expect(await port.state()).toMatchObject({ blocked, branch: "blog/a" });
		await expect(port.commit(save({ "seed.md": "x" }))).rejects.toMatchObject({ status: 409 });
	});

	it("knows a detached HEAD", async () => {
		const { repo, port } = await setup();
		await repo.git("checkout", "-q", "--detach");
		expect(await port.state()).toMatchObject({ blocked: "detached", branch: null, worktreePost: null });
	});

	it("says why git can't be used: outside a worktree, below its top, or not installed", async () => {
		const { repo } = await setup();
		expect((await createGitPort(repo.dir, repo.run).state()).unavailable).toMatch(/not a git repository/);
		expect((await createGitPort(path.join(repo.root, "posts"), repo.run).state()).unavailable).toMatch(/not at its top/);
		const missing = createGitPort(repo.root, () => Promise.reject(Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" })));
		expect((await missing.state()).unavailable).toBe("git isn't installed or isn't on PATH");
	});
});

describe("push and PR", () => {
	it("says why a push failed, and whether it was the network (REQ-21)", async () => {
		const { repo, port } = await setup();
		await repo.breakPush(true);
		expect(await port.push()).toEqual({ error: { reason: expect.stringContaining("does not appear to be a git repository") } });
		await repo.git("remote", "set-url", "origin", "https://user:secret@studio.invalid/x.git");
		const offline = await port.push();
		expect(offline).toEqual({ error: { offline: true, reason: expect.stringContaining("https://studio.invalid/x.git") } });
		expect(JSON.stringify(offline)).not.toContain("secret");
	});

	it("never forces past commits it doesn't have", async () => {
		const { repo, port } = await setup();
		await port.commit(save({ "seed.md": `${SEED}1` }));
		await port.push();
		const pushed = (await repo.git("rev-parse", "HEAD")).trim();
		await repo.git("reset", "-q", "--hard", "HEAD~1");
		await port.commit(save({ "seed.md": `${SEED}2` }));
		expect(await port.push()).toEqual({ error: { reason: expect.stringContaining("rejected") } });
		expect((await repo.git("ls-remote", "origin", "refs/heads/blog/a")).split("\t")[0]).toBe(pushed);
	});

	it("opens a draft once, then finds it (REQ-19.1)", async () => {
		const { repo, port } = await setup();
		expect(await port.ensureDraftPr(PR_TEXT)).toMatchObject({ pr: { number: 97, state: "draft" } });
		expect(await port.ensureDraftPr(PR_TEXT)).toMatchObject({ pr: { number: 97 } });
		expect(await repo.gh.calls("pr create")).toEqual([
			["pr", "create", "--draft", "--base", "main", "--head", "blog/a", "--title", "Blog draft: a", "--body", "Body"],
		]);
		expect((await port.state()).pr).toMatchObject({ number: 97 });
	});

	it("takes the open PR, else the newest merged one, and never a fork's or a closed one", async () => {
		const { repo, port } = await setup();
		const pr = (number: number, state: "OPEN" | "MERGED" | "CLOSED", extra = {}) => ({
			number, url: `u${number}`, state, isDraft: false, isCrossRepository: false, headRefOid: "x", ...extra,
		});
		const lookup = async (...prs: ReturnType<typeof pr>[]) => {
			await repo.gh.update({ prs });
			const found = await port.lookupPr();
			return "pr" in found ? found.pr && [found.pr.number, found.pr.state] : found;
		};
		expect(await lookup(pr(3, "MERGED"), pr(1, "OPEN"), pr(2, "MERGED"))).toEqual([1, "ready"]);
		expect(await lookup(pr(2, "MERGED"), pr(3, "MERGED"), pr(4, "CLOSED"))).toEqual([3, "merged"]);
		expect(await lookup(pr(5, "OPEN", { isCrossRepository: true }), pr(4, "CLOSED"))).toBeNull();
	});

	it("marks the PR ready, and remembers it (REQ-73.3)", async () => {
		const { repo, port } = await setup();
		await port.commit(save({ "seed.md": "changed" }));
		await port.push();
		const opened = await port.ensureDraftPr(PR_TEXT);
		if (!("pr" in opened)) throw new Error("no PR");
		await repo.gh.update({ readyError: "GraphQL: something broke" });
		expect(await port.markReady(opened.pr)).toEqual({ error: { reason: "GraphQL: something broke" } });
		await repo.gh.update({ readyError: undefined });
		expect(await port.markReady(opened.pr)).toEqual({ pr: { ...opened.pr, state: "ready" } });
		expect((await port.state()).pr?.state).toBe("ready");
		expect((await repo.gh.calls("pr ready")).at(-1)).toEqual(["pr", "ready", "97"]);
	});

	it("puts a ready PR back to draft, and remembers it", async () => {
		const { repo, port } = await setup();
		await port.commit(save({ "seed.md": "changed" }));
		await port.push();
		const opened = await port.ensureDraftPr(PR_TEXT);
		if (!("pr" in opened)) throw new Error("no PR");
		const ready = await port.markReady(opened.pr);
		if (!("pr" in ready)) throw new Error("not ready");
		await repo.gh.update({ readyError: "GraphQL: something broke" });
		expect(await port.markDraft(ready.pr)).toEqual({ error: { reason: "GraphQL: something broke" } });
		expect((await port.state()).pr?.state).toBe("ready");
		await repo.gh.update({ readyError: undefined });
		expect(await port.markDraft(ready.pr)).toEqual({ pr: { ...ready.pr, state: "draft" } });
		expect((await port.state()).pr?.state).toBe("draft");
		expect((await repo.gh.calls("pr ready")).at(-1)).toEqual(["pr", "ready", "97", "--undo"]);
		expect((await repo.gh.get()).prs[0]!.isDraft).toBe(true);
	});

	it("reads where origin/main is, and null without it", async () => {
		const { repo, port } = await setup();
		expect(await port.mainHead()).toBe((await repo.git("rev-parse", "origin/main")).trim());
		await repo.git("update-ref", "-d", "refs/remotes/origin/main");
		expect(await port.mainHead()).toBeNull();
	});

	it("reads a PR's checks: the last run of each, and none failed while one runs", () => {
		const run = (name: string, conclusion: string | null, startedAt = "1", workflowName = "CI") => ({ name, workflowName, status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion: conclusion ?? "", startedAt });
		const read = (checks: object[] | null, extra: object = {}) => readChecks(JSON.stringify({ state: "OPEN", mergedAt: null, statusCheckRollup: checks, ...extra }));
		expect(read([run("test", "SUCCESS"), run("lint", null), run("merge", "SKIPPED"), { context: "deploy", state: "PENDING" }])).toEqual({ merged: false, running: 2, total: 4, failed: [], conflicting: false });
		expect(read([run("test", "FAILURE", "1"), run("test", "SUCCESS", "2"), run("lint", "SUCCESS", "2"), run("lint", "TIMED_OUT", "3"), { context: "deploy", state: "ERROR" }])).toEqual({ merged: false, running: 0, total: 3, failed: ["lint", "deploy"], conflicting: false });
		expect(read([], { mergeable: "CONFLICTING" }).conflicting).toBe(true);
		expect(read([], { mergeable: "UNKNOWN" }).conflicting).toBe(false);
		expect(read(null, { state: "MERGED" })).toMatchObject({ merged: true, total: 0 });
	});

	it("tells a missing login from another failure (REQ-22)", async () => {
		const { repo, port } = await setup();
		await repo.gh.update({ loggedIn: false });
		const login = { error: { reason: "gh isn't logged in", login: true } };
		expect(await port.lookupPr()).toEqual(login);
		expect(await port.ensureDraftPr(PR_TEXT)).toEqual(login);
		await repo.gh.update({ loggedIn: true, listError: "HTTP 502: Bad gateway" });
		expect(await port.lookupPr()).toEqual({ error: { reason: "HTTP 502: Bad gateway" } });
	});

	it("keeps the last known PR when a lookup fails", async () => {
		const { repo, port } = await setup();
		await port.ensureDraftPr(PR_TEXT);
		await repo.gh.update({ listError: "HTTP 502" });
		expect(await port.lookupPr()).toHaveProperty("error");
		expect((await port.state()).pr).toMatchObject({ number: 97 });
	});
});
