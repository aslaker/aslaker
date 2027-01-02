// The save badge: what the server knows about git, and the one state the
// badge shows for it (REQ-27). Pure and browser-safe: the server and the page
// both call badgeState().
import { readOnlyText, startCommand, type ReadOnly } from "./post.ts";

/** Why git can't take a commit right now. */
export type Blocked = "rebase" | "merge-conflict" | "merge" | "cherry-pick" | "revert" | "detached";

export interface Pr {
	number: number;
	url: string;
	/** `ready` is an open PR that isn't a draft. A closed PR counts as none. */
	state: "draft" | "ready" | "merged";
	/** The PR's last commit on GitHub. */
	head: string;
	/** ISO date, for a merged one. */
	mergedAt?: string;
}

/** What the git port reads. */
export interface GitFacts {
	/** Why the studio can't use git at all, else null. */
	unavailable: string | null;
	blocked: Blocked | null;
	/** The branch, also during a rebase. Null on a detached HEAD. */
	branch: string | null;
	/** The slug this worktree may write, else null. */
	worktreePost: string | null;
	head: string | null;
	/** Commits on the branch that origin doesn't have. */
	unpushed: number;
	/** This worktree's post folder differs from HEAD. */
	dirty: boolean;
	/** ISO date of the last push from this repo, else null. */
	lastPush: string | null;
	/** The branch's PR as last looked up. */
	pr: Pr | null;
}

/** A push or PR that didn't work. */
export interface PublishError {
	reason: string;
	/** The push failed because there's no network. */
	offline?: boolean;
	/** gh has no login. */
	login?: boolean;
}

/** `GitFacts` plus what the saver is doing with them, as `GET /state` sends it. */
export interface GitState extends GitFacts {
	/** A push, or the PR after it, is running. */
	pushing: boolean;
	pushError: PublishError | null;
	prError: PublishError | null;
	/** Unsaved edits wait in .studio/buffer/. */
	buffered: boolean;
}

export type BadgeId =
	| "git-unavailable"
	| "blocked"
	| "not-blog-branch"
	| "wrong-post"
	| "pushing"
	| "push-failed"
	| "pr-not-opened"
	| "unsaved"
	| "pr-merged"
	| "no-pr"
	| "pr-ready"
	| "unpushed"
	| "clean";

export interface BadgeState {
	id: BadgeId;
	text: string;
	dot: "secondary" | "warning" | "danger" | "spinner";
	/** More than `text` says, for the popover. */
	reason?: string;
	/** A command that fixes it. */
	fix?: string;
	retry: boolean;
}

export const BLOCKED_TEXT: Record<Blocked, string> = {
	rebase: "rebase in progress",
	"merge-conflict": "merge conflict",
	merge: "merge in progress",
	"cherry-pick": "cherry-pick in progress",
	revert: "revert in progress",
	detached: "detached HEAD",
};

/** What to do about it, to follow `BLOCKED_TEXT`. */
const BLOCKED_REASON: Record<Blocked, string> = {
	rebase: "Finish it, then Retry.",
	"merge-conflict": "Resolve and stage the files, finish what caused it, then Retry.",
	merge: "Finish it, then Retry.",
	"cherry-pick": "Finish it, then Retry.",
	revert: "Finish it, then Retry.",
	detached: "Switch back to the post's branch, then Retry.",
};

const BLOCKED_FIX: Record<Blocked, string> = {
	rebase: "git rebase --continue",
	"merge-conflict": "git status",
	merge: "git merge --continue",
	"cherry-pick": "git cherry-pick --continue",
	revert: "git revert --continue",
	detached: "git switch -",
};

export const NOT_A_WORKTREE = "not a git worktree";

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
export const commitCount = (n: number) => plural(n, "commit");

/** True when saving is impossible in this worktree, whichever post is open (REQ-24, REQ-25). */
export const cantSave = ({ id }: Pick<BadgeState, "id">) => id === "git-unavailable" || id === "blocked";

/** True for the states a retry on `online` and focus can fix (REQ-23): a failed push or PR, and a ready PR that couldn't go back to draft. */
export const canAutoRetry = ({ id, retry }: Pick<BadgeState, "id" | "retry">) => id === "push-failed" || id === "pr-not-opened" || (id === "unpushed" && retry);

export interface BadgeInput {
	git: GitState;
	/** The open post. Undefined on the post list. */
	slug?: string;
	/** The page or the disk has edits no commit has. */
	unsaved: boolean;
}

/** Exactly one of the 13 states: the first rule that matches wins. */
export function badgeState({ git, slug, unsaved }: BadgeInput): BadgeState {
	const { branch, worktreePost, blocked, pr } = git;
	const readOnly = (reason: ReadOnly): BadgeState => ({
		id: reason.reason === "wrong-post" ? "wrong-post" : "not-blog-branch",
		text: readOnlyText(reason),
		dot: "danger",
		...(slug ? { fix: startCommand(slug) } : {}),
		retry: false,
	});

	if (git.unavailable !== null) {
		return { id: "git-unavailable", text: `Can't save · ${NOT_A_WORKTREE}`, dot: "danger", reason: git.unavailable, retry: true };
	}
	if (blocked) {
		return {
			id: "blocked",
			text: `Can't save · ${BLOCKED_TEXT[blocked]}`,
			dot: "danger",
			reason: BLOCKED_REASON[blocked],
			fix: BLOCKED_FIX[blocked],
			retry: true,
		};
	}
	if (branch === null || worktreePost === null) return readOnly({ reason: "not-blog-branch", branch });
	if (slug !== undefined && slug !== worktreePost) return readOnly({ reason: "wrong-post", worktreePost, branch });
	if (git.pushing) return { id: "pushing", text: `${branch} · pushing…`, dot: "spinner", retry: false };
	if (git.pushError) {
		const { reason, offline } = git.pushError;
		return {
			id: "push-failed",
			text: offline ? "Offline · saved locally" : "Saved locally · push failed",
			dot: "warning",
			reason,
			retry: true,
		};
	}
	// A commit after the publish that the ready PR doesn't have, and the PR couldn't go back to draft (REQ-19).
	const readyBehind = pr?.state === "ready" && git.unpushed > 0;
	const behind = () => `${branch} · PR #${pr!.number} ready · ${git.unpushed} unpushed`;
	if (git.prError && readyBehind) {
		const { reason, login } = git.prError;
		return { id: "unpushed", text: behind(), dot: "warning", reason, ...(login ? { fix: "gh auth login" } : {}), retry: true };
	}
	if (git.prError) {
		const { reason, login } = git.prError;
		return {
			id: "pr-not-opened",
			text: `Saved locally · PR not opened (${login ? "gh isn't logged in" : reason})`,
			dot: "warning",
			reason,
			...(login ? { fix: "gh auth login" } : {}),
			retry: true,
		};
	}
	if (unsaved) return { id: "unsaved", text: `${branch} · unsaved changes`, dot: "warning", retry: false };
	if (pr?.state === "merged") {
		return { id: "pr-merged", text: `PR #${pr.number} merged · next save opens a new draft PR`, dot: "secondary", retry: false };
	}
	if (!pr) return { id: "no-pr", text: `${branch} · no PR yet · opens on first save`, dot: "warning", retry: false };
	// Before pr-ready: a branch with unpushed commits never reads as ready (REQ-27).
	if (git.unpushed > 0) {
		const text = readyBehind ? behind() : `${branch} · draft PR #${pr.number} · ${git.unpushed} unpushed`;
		return { id: "unpushed", text, dot: "warning", retry: false };
	}
	if (pr.state === "ready") {
		return { id: "pr-ready", text: `${branch} · PR #${pr.number} ready · auto-merge on`, dot: "secondary", retry: false };
	}
	return { id: "clean", text: `${branch} · draft PR #${pr.number} · up to date`, dot: "secondary", retry: false };
}
