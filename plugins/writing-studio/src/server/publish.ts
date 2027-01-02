// Publish: one commit, its push, and the PR marked ready (REQ-73). What's done
// is read from git and GitHub every time, so a retry, a reload and a restart
// of the dev server agree on where it is. Merging is auto-merge's job (AD-9).
import type { Pr, PublishError } from "../shared/badge.ts";
import { POST_FILES, type PendingEdits, type PostView } from "../shared/post.ts";
import { isOwnRow, PUBLISH_ROWS, type PublishProgress, type PublishRow, type PublishRowId } from "../shared/publish.ts";
import { StudioError } from "./files.ts";
import { assertCanWrite, type GitPort, type PrChecks, type PrLookup } from "./git.ts";
import type { Slots } from "./agents/slots.ts";
import { assertWritable, newestCommit, readPost } from "./post-files.ts";
import type { PreflightRunner } from "./preflight.ts";
import { publishSubject, type Saver, type SaveResult } from "./saver.ts";

const GITHUB_MS = 10_000;
const STOPPED = "Stopped before this finished";
export const LANDED = "A change landed after the publish commit. Publish again.";

export type PublishResult = SaveResult & PublishProgress;

export interface Publisher {
	/** Does what's left of a publish, to the end. A failure after the first check is on its row, not thrown. */
	publish(slug: string, edits: PendingEdits): Promise<PublishResult>;
	progress(slug: string): Promise<PublishProgress>;
}

type Failure = Pick<PublishRow, "id" | "why" | "fix">;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function failureOf(id: PublishRowId, { reason, login, offline }: PublishError): Failure {
	if (login) return { id, why: "gh isn't logged in. Run it, then Retry:", fix: "gh auth login" };
	return { id, why: offline ? `Offline: ${reason}` : reason };
}

/** What GitHub says, at one time. */
interface Answer {
	head: string | null;
	at: number;
	found: Promise<{ lookup: PrLookup; checks?: Awaited<ReturnType<GitPort["prChecks"]>> }>;
}

export function createPublisher({
	root,
	git,
	saver,
	slots,
	preflight,
	now = () => Date.now(),
}: {
	root: string;
	git: GitPort;
	saver: Saver;
	slots: Slots;
	preflight: PreflightRunner;
	now?: () => number;
}): Publisher {
	/** The row each running publish is at. */
	const running = new Map<string, PublishRowId>();
	/** Why the last publish stopped. Only the reason: which row is next comes from git. */
	const failures = new Map<string, Failure>();
	const answers = new Map<string, Answer>();
	/**
	 * A publish whose commit had nothing to change, by post: the commit it
	 * checked. A publish again of a post that never went live keeps its dates,
	 * so the post can already be what the Publish commit would write.
	 */
	const checked = new Map<string, string>();

	/** True when the post's newest commit is the one its publish made or checked. */
	async function isPublished(slug: string): Promise<boolean> {
		const newest = await newestCommit(root, slug, git);
		return newest !== null && (newest.subject === publishSubject(slug) || checked.get(slug) === newest.sha);
	}

	async function isCommitted({ slug, files, stage, buffer }: PostView, edits?: PendingEdits["files"]): Promise<boolean> {
		if (stage !== "published" || buffer || (await git.state()).dirty) return false;
		if (edits && POST_FILES.some((name) => edits[name] !== undefined && edits[name] !== files[name])) return false;
		return isPublished(slug);
	}

	/**
	 * True when the post's newest commit has merged: it's on main, or in the
	 * merged PR. HEAD doesn't say: it can be a merge of main, and "Update branch"
	 * gives the PR a head this repo doesn't have. What was pushed before the
	 * merge is in such a head, since the studio never forces.
	 */
	async function isMerged(slug: string, pr: Pr | null): Promise<boolean> {
		const commit = await newestCommit(root, slug, git);
		if (!commit) return false;
		if (await git.contains("origin/main", commit.sha)) return true;
		if (pr?.state !== "merged") return false;
		const has = await git.contains(pr.head, commit.sha);
		if (has !== null) return has;
		const { unpushed, lastPush } = await git.state();
		// A publish pushed after that merge isn't in it, and needs a PR of its own.
		return unpushed === 0 && pr.mergedAt !== undefined && Math.max(Date.parse(commit.at), lastPush ? Date.parse(lastPush) : 0) <= Date.parse(pr.mergedAt);
	}

	/** Marks the branch's PR ready, and opens one first when there's none and the publish hasn't merged. */
	async function markReady(slug: string): Promise<PublishError | null> {
		const found = await git.lookupPr();
		if ("error" in found) return found.error;
		let { pr } = found;
		if (await isMerged(slug, pr)) return null;
		if (pr?.state === "merged") pr = null;
		if (!pr) {
			const problem = await saver.openPr();
			if (problem) return problem;
			({ pr } = await git.state());
			if (!pr) return { reason: "GitHub has no PR for this branch" };
		}
		// Only what the publish checked goes into a ready PR (REQ-74).
		if (!(await isPublished(slug))) return { reason: LANDED };
		return pr.state === "draft" ? saver.markReady(pr) : null;
	}

	/** The rows up to `id` are done, and the ones after it wait. */
	function rowsAt(id: PublishRowId, state: PublishRow["state"], why: Partial<Record<PublishRowId, string>>, extra: Partial<PublishRow> = {}): PublishRow[] {
		const at = PUBLISH_ROWS.indexOf(id);
		const usual: Record<PublishRowId, string> = { commit: "stage: published", push: "To GitHub", ready: "The branch's PR", checks: "Auto-merge is on", merged: "Into main", ...why };
		return PUBLISH_ROWS.map((row, i) => {
			if (i === at) return { id: row, state, why: usual[row], ...extra };
			return { id: row, state: i < at ? "done" : "pending", why: usual[row] };
		});
	}

	/** Asks GitHub at most every 10 seconds. An answer that failed doesn't replace a good one about the same commit. */
	async function askGitHub(slug: string, head: string | null) {
		const old = answers.get(slug);
		if (old && old.head === head && now() - old.at < GITHUB_MS) return old.found;
		const found = (async () => {
			const lookup = await git.lookupPr();
			const pr = "pr" in lookup ? lookup.pr : null;
			const fresh = { lookup, ...(pr && pr.state !== "draft" ? { checks: await git.prChecks(pr.number) } : {}) };
			const kept = "error" in lookup && old?.head === head ? await old!.found : null;
			// The PR is known; only its checks aren't.
			return kept && "pr" in kept.lookup ? { ...kept, checks: { error: (lookup as { error: PublishError }).error } } : fresh;
		})();
		answers.set(slug, { head, at: now(), found });
		return found;
	}

	/** Where a committed publish is, from git and GitHub. */
	async function rowsNow(slug: string): Promise<PublishRow[]> {
		const { branch, unpushed, head } = await git.state();
		const reason = failures.get(slug);
		const failed = (id: PublishRowId, why: Partial<Record<PublishRowId, string>>, failure: Omit<Partial<PublishRow>, "id"> = reason?.id === id ? reason : { why: STOPPED }) =>
			rowsAt(id, "failed", why, { ...failure, id });
		const why: Partial<Record<PublishRowId, string>> = { push: branch ?? "" };
		if (await isMerged(slug, null)) return rowsAt("merged", "done", why);
		const { lookup, checks } = await askGitHub(slug, head);
		if ("pr" in lookup && lookup.pr?.state === "merged" && (await isMerged(slug, lookup.pr))) return rowsAt("merged", "done", { ...why, ready: `PR #${lookup.pr.number}` });
		if (unpushed > 0) return failed("push", why);
		if ("error" in lookup) return failed("ready", why, failureOf("ready", lookup.error));
		const { pr, closed } = lookup;
		if (!pr || pr.state === "merged") {
			if (closed && closed.head === head) return failed("checks", { ...why, ready: `PR #${closed.number}` }, { why: `PR #${closed.number} was closed without a merge`, closed: true });
			return failed("ready", why);
		}
		why.ready = `PR #${pr.number}`;
		if (pr.state === "draft") return failed("ready", why);
		if (!checks || "error" in checks) {
			return rowsAt("checks", "running", { ...why, checks: checks ? `Couldn't ask GitHub: ${checks.error.reason}` : "Auto-merge is on" });
		}
		return rowsOf(checks.checks, why, failed);
	}

	function rowsOf(checks: PrChecks, why: Partial<Record<PublishRowId, string>>, failed: (id: PublishRowId, why: Partial<Record<PublishRowId, string>>, failure: { why: string }) => PublishRow[]) {
		if (checks.merged) return rowsAt("merged", "done", why);
		if (checks.conflicting) return failed("checks", why, { why: "The PR conflicts with main, so no checks run. Merge main into the branch by hand, fix the conflict in that merge commit and push it." });
		if (checks.running) return rowsAt("checks", "running", { ...why, checks: `${checks.running} of ${checks.total} still running` });
		if (checks.failed.length) return failed("checks", why, { why: `Failed on GitHub: ${checks.failed.join(", ")}` });
		// GitHub takes a moment to start them.
		if (!checks.total) return rowsAt("checks", "running", { ...why, checks: "No checks reported yet" });
		return rowsAt("merged", "running", { ...why, checks: `${checks.total} passed`, merged: "Auto-merge is on it" });
	}

	/** Runs one of the studio's own rows. A failure goes on the row. */
	async function attempt(slug: string, id: PublishRowId, job: () => Promise<PublishError | null>): Promise<Failure | null> {
		running.set(slug, id);
		try {
			const problem = await job();
			return problem && failureOf(id, problem);
		} catch (err) {
			// Refused before anything changed, like another branch or a failed preflight.
			if (id === "commit" && err instanceof StudioError && err.status < 500) throw err;
			return { id, why: messageOf(err) };
		}
	}

	return {
		publish: (slug, edits) =>
			slots.hold(slug, "publish", async () => {
				failures.delete(slug);
				answers.delete(slug);
				let sha: string | undefined;
				let failure: Failure | null = null;
				try {
					const facts = await git.state();
					assertCanWrite(facts);
					assertWritable(slug, facts.branch);
					const view = await readPost(root, slug, git);
					if (!(await isCommitted(view, edits.files))) {
						failure = await attempt(slug, "commit", async () => {
							// Another version on disk is the saver's to refuse: it tells the page to look.
							if (edits.base === view.contentHash) await preflight.assertPasses(slug, { ...view.files, ...edits.files });
							({ sha } = await saver.publish(slug, edits));
							if (sha) checked.delete(slug);
							else {
								// Nothing to change: the preflight passed on the post as its newest commit has it.
								const newest = await newestCommit(root, slug, git);
								if (newest && (await readPost(root, slug, git)).stage === "published") checked.set(slug, newest.sha);
							}
							return null;
						});
					}
					failure ??= await attempt(slug, "push", async () => ((await git.state()).unpushed > 0 ? saver.push() : null));
					failure ??= await attempt(slug, "ready", () => markReady(slug));
				} finally {
					running.delete(slug);
				}
				if (failure) failures.set(slug, failure);
				// A read of the rows that came just before this publish may have asked GitHub too early.
				answers.delete(slug);
				const rows =
					failure?.id === "commit"
						? rowsAt("commit", "failed", {}, failure)
						: failure?.why === LANDED
							? rowsAt("ready", "failed", { push: (await git.state()).branch ?? "" }, failure)
							: await rowsNow(slug);
				return { ...(sha ? { sha } : {}), view: await readPost(root, slug, git), state: await saver.state(), rows };
			}),

		async progress(slug) {
			const at = running.get(slug);
			if (at && isOwnRow(at)) return { rows: rowsAt(at, "running", {}) };
			// Another post's rows would be about this worktree's branch.
			if ((await git.state()).worktreePost !== slug) return { rows: [] };
			return { rows: (await isCommitted(await readPost(root, slug, git))) ? await rowsNow(slug) : [] };
		},
	};
}
