// Opens the first-draft PR after a hand-off: commits exactly the first-draft
// file and the garden idea on the blog/<slug> branch, pushes, and opens (or
// finds) the PR into main. git and gh run through a Runner, so tests stub them.
import { execFile } from "node:child_process";

import type { HandoffStepState } from "./types.ts";

/** How a command ended. A command that couldn't start (ENOENT) rejects instead. */
export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
}

export type Runner = (file: string, args: readonly string[], options: { cwd: string }) => Promise<RunResult>;

const TIMEOUT_MS = 120_000;

/**
 * Runs a command with no shell, prompts turned off, so a push or gh that
 * wants credentials fails instead of waiting for input.
 */
export const defaultRun: Runner = (file, args, { cwd }) =>
	new Promise((resolve, reject) => {
		execFile(
			file,
			[...args],
			{
				cwd,
				timeout: TIMEOUT_MS,
				maxBuffer: 4 * 1024 * 1024,
				env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
			},
			(err, stdout, stderr) => {
				if (!err) return resolve({ code: 0, stdout, stderr });
				const code = (err as { code?: unknown }).code;
				if (typeof code === "number") return resolve({ code, stdout, stderr });
				if ((err as { killed?: boolean }).killed) {
					return reject(new Error(`${file} took longer than ${TIMEOUT_MS / 1000}s and was stopped`));
				}
				reject(err);
			},
		);
	});

export interface DraftPr {
	root: string;
	run: Runner;
	title: string;
	/** blog-drafts/<post-slug>.md, relative to root. */
	firstDraft: string;
	/** digital-garden/<garden>.md, relative to root. */
	garden: string;
	/** The EmDash origin the post went to; undefined means the local one. */
	emdashUrl?: string;
	postId: string;
	/**
	 * Told as each step starts and ends. The branch and gh login checks count
	 * as `commit`. A throwing callback is ignored.
	 */
	onStep?: (id: PrStepId, state: HandoffStepState, label?: string) => void;
}

export type PrStepId = "commit" | "push" | "pr";

export type DraftPrResult = { url: string; existing?: true } | { error: string };

/** The PR body, as /finish-writing writes it. */
export function prBody({ firstDraft, garden, emdashUrl, postId }: Pick<DraftPr, "firstDraft" | "garden" | "emdashUrl" | "postId">) {
	const editor = emdashUrl
		? `Editor: ${emdashUrl}/_emdash/admin/content/posts/${encodeURIComponent(postId)}`
		: "The draft is only in the local EmDash.";
	return [
		`First draft: \`${firstDraft}\``,
		`Garden idea: \`${garden}\``,
		editor,
		"",
		"Opened by the Writing Studio after the hand-off. Code fixes made while writing are added to this PR by `/finish-writing`.",
		"",
		"Merging puts the first draft on main, so Voice Learner can compare it with the published post.",
	].join("\n");
}

const lastLine = (text: string) =>
	text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.at(-1);

class StepError extends Error {}

/**
 * Commits the two paths, pushes and opens the PR into main, or links the open
 * one for the branch. Never throws: a failure comes back as `{ error }`.
 */
export async function openDraftPr(pr: DraftPr): Promise<DraftPrResult> {
	const { root, run, title, firstDraft, garden } = pr;
	const paths = [firstDraft, garden];
	const order: PrStepId[] = ["commit", "push", "pr"];
	let current: PrStepId = "commit";
	const report = (id: PrStepId, state: HandoffStepState, label?: string) => {
		try {
			pr.onStep?.(id, state, label);
		} catch {
			// Progress is only for show; it never stops the PR step.
		}
	};
	const begin = (id: PrStepId) => {
		current = id;
		report(id, "running");
	};
	/** The step returned early: it failed, and the ones after it won't run. */
	const stopHere = (error: string): DraftPrResult => {
		report(current, "failed");
		for (const id of order.slice(order.indexOf(current) + 1)) report(id, "skipped");
		return { error };
	};

	const step = async (file: string, args: string[], what = `${file} ${args[0]}`) => {
		let out: RunResult;
		try {
			out = await run(file, args, { cwd: root });
		} catch (err) {
			const code = (err as NodeJS.ErrnoException).code;
			if (code === "ENOENT") throw new StepError(`${file} isn't installed or isn't on PATH`);
			throw new StepError(`${what} failed: ${err instanceof Error ? err.message : String(err)}`);
		}
		if (out.code !== 0) {
			throw new StepError(`${what} failed: ${lastLine(out.stderr) ?? lastLine(out.stdout) ?? `exit code ${out.code}`}`);
		}
		return out.stdout;
	};

	try {
		begin("commit");
		const branch = (await step("git", ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
		if (!branch.startsWith("blog/")) {
			return stopHere( `not on a blog/ branch (${branch === "HEAD" || !branch ? "detached HEAD" : `on ${branch}`})`);
		}
		let auth: RunResult;
		try {
			auth = await run("gh", ["auth", "status", "--hostname", "github.com"], { cwd: root });
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new StepError("gh isn't installed or isn't on PATH");
			throw new StepError(`gh auth status failed: ${err instanceof Error ? err.message : String(err)}`);
		}
		if (auth.code !== 0) {
			const why = lastLine(auth.stderr) ?? lastLine(auth.stdout) ?? `exit code ${auth.code}`;
			return stopHere(`gh isn't logged in to github.com (${why}): run \`gh auth login\`, then Retry`);
		}

		const changed = (await step("git", ["status", "--porcelain", "--", ...paths])).trim() !== "";
		if (changed) {
			await step("git", ["add", "--", ...paths]);
			// --only keeps anything else in the index out of this commit.
			await step("git", ["commit", "--only", "-m", `blog: first draft of "${title}"`, "--", ...paths]);
		} else {
			const ahead = Number((await step("git", ["rev-list", "--count", "origin/main..HEAD", "--", ...paths])).trim());
			if (!(ahead > 0)) return stopHere("nothing to commit");
		}
		report("commit", "done");

		begin("push");
		await step("git", ["push", "-u", "origin", "HEAD"]);
		report("push", "done");

		begin("pr");
		const open = (
			await step("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", '.[0].url // ""'], "gh pr list")
		).trim();
		if (open) {
			report("pr", "done", "Link the open PR");
			return { url: open, existing: true };
		}

		const created = await step(
			"gh",
			["pr", "create", "--base", "main", "--head", branch, "--title", `Blog draft: ${title}`, "--body", prBody(pr)],
			"gh pr create",
		);
		const url = lastLine(created);
		if (!url) return stopHere("gh pr create printed no PR URL");
		report("pr", "done");
		return { url };
	} catch (err) {
		// A command failed: that step failed, and the later ones never started.
		report(current, "failed");
		return { error: err instanceof StepError ? err.message : `Unexpected failure: ${err instanceof Error ? err.message : String(err)}` };
	}
}
