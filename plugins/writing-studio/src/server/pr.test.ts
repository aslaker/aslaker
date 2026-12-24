// @vitest-environment node
// openDraftPr with git and gh stubbed: the exact commands, in order, and
// every way the PR step can fail without throwing.
import { describe, expect, it } from "vitest";

import { openDraftPr, prBody, type DraftPr } from "./pr.ts";
import { fakeGit, notInstalled, PR_URL } from "./test-fixtures.ts";

const BRANCH = "blog/teaching-an-agent-my-voice";
const FIRST = "blog-drafts/teaching-an-agent-my-voice.md";
const GARDEN = "digital-garden/teaching-an-agent-my-voice.md";
const TITLE = "Teaching an agent my voice";

const input = (git: ReturnType<typeof fakeGit>, extra: Partial<DraftPr> = {}): DraftPr => ({
	root: "/repo",
	run: git.run,
	title: TITLE,
	firstDraft: FIRST,
	garden: GARDEN,
	postId: "01POST",
	...extra,
});

describe("openDraftPr", () => {
	it("commits only the two paths, pushes and opens the PR into main (PR-1)", async () => {
		const git = fakeGit();
		expect(await openDraftPr(input(git, { emdashUrl: "https://adamslaker.dev" }))).toEqual({ url: PR_URL });

		expect(git.calls.map((c) => [c.file, ...c.args])).toEqual([
			["git", "rev-parse", "--abbrev-ref", "HEAD"],
			["gh", "auth", "status", "--hostname", "github.com"],
			["git", "status", "--porcelain", "--", FIRST, GARDEN],
			["git", "add", "--", FIRST, GARDEN],
			["git", "commit", "--only", "-m", `blog: first draft of "${TITLE}"`, "--", FIRST, GARDEN],
			["git", "push", "-u", "origin", "HEAD"],
			["gh", "pr", "list", "--head", BRANCH, "--state", "open", "--json", "url", "--jq", '.[0].url // ""'],
			[
				"gh",
				"pr",
				"create",
				"--base",
				"main",
				"--head",
				BRANCH,
				"--title",
				`Blog draft: ${TITLE}`,
				"--body",
				prBody({ firstDraft: FIRST, garden: GARDEN, emdashUrl: "https://adamslaker.dev", postId: "01POST" }),
			],
		]);
		expect(git.calls.every((c) => c.cwd === "/repo")).toBe(true);
	});

	it("links the PR already open for the branch instead of opening one (PR-3)", async () => {
		const git = fakeGit();
		git.on("gh pr list", { stdout: "https://github.com/o/r/pull/7\n" });
		expect(await openDraftPr(input(git))).toEqual({ url: "https://github.com/o/r/pull/7", existing: true });
		expect(git.keys()).toContain("git push");
		expect(git.of("gh pr create")).toEqual([]);
	});

	it.each([
		["main", "not on a blog/ branch (on main)"],
		["HEAD", "not on a blog/ branch (detached HEAD)"],
	])("stages nothing when not on a blog/ branch: %s (PR-4)", async (branch, error) => {
		const git = fakeGit({ branch });
		expect(await openDraftPr(input(git))).toEqual({ error });
		expect(git.keys()).toEqual(["git rev-parse"]);
	});

	it("stages nothing and says to log in when gh isn't logged in (PR-5)", async () => {
		const git = fakeGit();
		git.on("gh auth status", { code: 1, stderr: "You are not logged into any GitHub hosts." });
		const result = await openDraftPr(input(git));
		expect(result).toEqual({
			error: "gh isn't logged in to github.com (You are not logged into any GitHub hosts.): run `gh auth login`, then Retry",
		});
		expect(git.keys()).toEqual(["git rev-parse", "gh auth status"]);
	});

	it("says nothing to commit when the paths match HEAD and no branch commit touches them (PR-6)", async () => {
		const git = fakeGit();
		git.on("git status", { stdout: "" });
		expect(await openDraftPr(input(git))).toEqual({ error: "nothing to commit" });
		expect(git.of("git rev-list")[0]!.args).toEqual(["rev-list", "--count", "origin/main..HEAD", "--", FIRST, GARDEN]);
		expect(git.keys()).not.toContain("git add");
		expect(git.keys()).not.toContain("git push");
	});

	it("skips the commit when the paths are committed on the branch already, then pushes and opens the PR (PR-7)", async () => {
		const git = fakeGit();
		git.on("git status", { stdout: "" });
		git.on("git rev-list", { stdout: "1\n" });
		expect(await openDraftPr(input(git))).toEqual({ url: PR_URL });
		expect(git.keys()).toEqual([
			"git rev-parse",
			"gh auth status",
			"git status",
			"git rev-list",
			"git push",
			"gh pr list",
			"gh pr create",
		]);
	});

	it.each([
		["git push", { code: 128, stderr: "To github.com:o/r.git\nfatal: could not read Username: terminal prompts disabled\n" }, "git push failed: fatal: could not read Username: terminal prompts disabled"],
		["gh pr create", { code: 1, stderr: "GraphQL: something went wrong\n" }, "gh pr create failed: GraphQL: something went wrong"],
		["git commit", { code: 1, stdout: "nothing added\n" }, "git commit failed: nothing added"],
	])("answers the last line of stderr when %s fails (PR-8)", async (key, reply, error) => {
		const git = fakeGit();
		git.on(key, reply);
		expect(await openDraftPr(input(git))).toEqual({ error });
	});

	it.each(["git", "gh"])("says when %s isn't installed (PR-8)", async (file) => {
		const git = fakeGit();
		git.on(file === "git" ? "git rev-parse" : "gh auth status", notInstalled(file));
		expect(await openDraftPr(input(git))).toEqual({ error: `${file} isn't installed or isn't on PATH` });
		expect(git.keys()).not.toContain("git add");
	});
});

describe("openDraftPr progress", () => {
	const record = () => {
		const steps: unknown[][] = [];
		return { steps, onStep: (...args: unknown[]) => void steps.push(args.filter((x) => x !== undefined)) };
	};

	it("reports commit, push and pr as each starts and ends", async () => {
		const { steps, onStep } = record();
		await openDraftPr(input(fakeGit(), { onStep }));
		expect(steps).toEqual([
			["commit", "running"],
			["commit", "done"],
			["push", "running"],
			["push", "done"],
			["pr", "running"],
			["pr", "done"],
		]);
	});

	it("relabels pr when it links the open PR", async () => {
		const { steps, onStep } = record();
		const git = fakeGit();
		git.on("gh pr list", { stdout: "https://github.com/o/r/pull/7\n" });
		await openDraftPr(input(git, { onStep }));
		expect(steps.at(-1)).toEqual(["pr", "done", "Link the open PR"]);
	});

	it("fails commit and skips the rest when it returns early (not on a blog/ branch)", async () => {
		const { steps, onStep } = record();
		await openDraftPr(input(fakeGit({ branch: "main" }), { onStep }));
		expect(steps).toEqual([
			["commit", "running"],
			["commit", "failed"],
			["push", "skipped"],
			["pr", "skipped"],
		]);
	});

	it("fails the step a command failed on and leaves the later ones alone", async () => {
		const { steps, onStep } = record();
		const git = fakeGit();
		git.on("git push", { code: 1, stderr: "fatal: network down" });
		expect(await openDraftPr(input(git, { onStep }))).toEqual({ error: "git push failed: fatal: network down" });
		expect(steps).toEqual([
			["commit", "running"],
			["commit", "done"],
			["push", "running"],
			["push", "failed"],
		]);
	});

	it("ignores an onStep that throws", async () => {
		const onStep = () => {
			throw new Error("boom");
		};
		expect(await openDraftPr(input(fakeGit(), { onStep }))).toEqual({ url: PR_URL });
	});
});

describe("prBody", () => {
	it("links the editor in the EmDash the post went to", () => {
		const body = prBody({ firstDraft: FIRST, garden: GARDEN, emdashUrl: "https://adamslaker.dev", postId: "01 POST" });
		expect(body).toContain(FIRST);
		expect(body).toContain(GARDEN);
		expect(body).toContain("https://adamslaker.dev/_emdash/admin/content/posts/01%20POST");
		expect(body).toContain("/finish-writing");
		expect(body.trim().split("\n").at(-1)).toBe(
			"Merging puts the first draft on main, so Voice Learner can compare it with the published post.",
		);
	});

	it("says the draft is only local without an EmDash URL", () => {
		const body = prBody({ firstDraft: FIRST, garden: GARDEN, postId: "01POST" });
		expect(body).toContain("The draft is only in the local EmDash.");
		expect(body).not.toContain("/_emdash/admin");
	});
});
