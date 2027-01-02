// Saves this worktree's post: ⌘S, step changes, the buffer and its idle
// commit, Sync and Retry, and the watch for changes made outside the studio.
// It decides what to commit and when to push; the git port does both.
import { rm } from "node:fs/promises";
import path from "node:path";

import { badgeState, type BadgeState, type GitState, type Pr, type PublishError } from "../shared/badge.ts";
import { locate, replaceAt, type Anchor } from "../shared/cards.ts";
import { fallbackSummary, nextVersion, versionSubject } from "../shared/draft.ts";
import { fieldTexts } from "../shared/finish.ts";
import { deleteFrontMatterField, field, joinFile, lineEnding, parseFrontMatter, setFrontMatterField, splitFile } from "../shared/front-matter.ts";
import {
	POST_FILES,
	readOnlyText,
	seedIsEmpty,
	stageAfter,
	stepFromStage,
	STEPS,
	unmetGate,
	type BufferFile,
	type PendingEdits,
	type PostFile,
	type PostFiles,
	type PostView,
	type Step,
} from "../shared/post.ts";
import { newPost } from "../shared/shape.ts";
import { StudioError } from "./files.ts";
import { assertCanWrite, type CommitAuthor, type CommitResult, type GitPort, type PostCommit } from "./git.ts";
import { writeLocal } from "./local-files.ts";
import { assertWritable, bufferPath, diskHash, hashOf, newestCommit, readBuffer, readCommit, readPost, stageOf, stepPath, type StepFile } from "./post-files.ts";
import { PUBLISHING, type Slots } from "./agents/slots.ts";
import type { AgentId } from "./types.ts";

/** What `GET /state` answers. The page adds its own unsaved edits to the badge. */
export interface StudioState {
	git: GitState;
	badge: BadgeState;
	/** Goes up with every answer, across restarts too, so the page can drop one that arrives late. */
	at: number;
}

export type StudioEvent =
	| { type: "state"; data: StudioState }
	/** A studio commit, whichever tab or timer made it. */
	| { type: "committed"; data: { slug: string; sha: string; author: CommitAuthor["kind"]; idle: boolean; contentHash: string } }
	/** The post changed on disk, and the studio didn't do it. */
	| { type: "disk-changed"; data: { slug: string; contentHash: string } }
	| { type: "push"; data: { ok: boolean; error?: PublishError } }
	/** The idle commit failed. The edits stay in the buffer. */
	| { type: "idle-failed"; data: { slug: string; reason: string } };

/** A save's or a step change's answer. No `sha`: there was nothing to commit. */
export interface SaveResult {
	sha?: string;
	view: PostView;
	state: StudioState;
}

/** A Drafter round to commit. */
export interface Draft {
	/** post.md's body when the round started. Another one on disk is never overwritten. */
	from: string;
	/** The new body. */
	body: string;
	/** What it ran on, as `Studio-Setting` has it. */
	setting: string;
	/** The change note. Undefined: the Drafter gave none. Null: Adam stopped it and kept what there was. */
	note: string | null | undefined;
}

/** A Drafter commit's version, or `same` when the body already was that text. */
export type DraftResult = { version: { n: number; note: string; sha: string } } | { same: true };

/** A suggestion card Adam accepts. */
export interface Accepted {
	agent: AgentId;
	/** What the card ran on, as `Studio-Setting` has it. */
	setting: string;
	anchor: Anchor;
	/** The agent's text for the passage. */
	replacement: string;
	/** Adam's own version of it, when he edited the card. */
	edited?: string;
}

export const TEXT_CHANGED = "The text under this card changed, so it can only be dismissed";
/** The code of the error when the agent's text was committed and Adam's edit of it wasn't. */
export const HALF_SAVED = "half-saved";

/** The code of the refusal when the preflight fails. */
export const PREFLIGHT = "preflight";
export const publishSubject = (slug: string) => `Publish ${slug}`;

export const NO_TITLE = "Give the post a title in Shape first";

/** The part of Vite's file watcher this needs. */
export interface Watcher {
	on(event: "all", listener: (event: string, file: string) => void): unknown;
}

export interface Saver {
	state(options?: { lookUp?: boolean }): Promise<StudioState>;
	save(slug: string, edits: PendingEdits): Promise<SaveResult>;
	step(slug: string, edits: PendingEdits, to: Step): Promise<SaveResult>;
	/** The human-first gate (INV-3): commits what's unsaved before `agent` runs. No `sha`: nothing was. It pushes nothing; `pushAfter` does. */
	gate(slug: string, edits: PendingEdits, agent: AgentId): Promise<{ sha?: string; view: PostView }>;
	/** Commits a Drafter round as the agent's, after anything else that's uncommitted as Adam's. */
	draft(slug: string, draft: Draft): Promise<DraftResult>;
	/** Commits a card's text as the agent's, then Adam's edit of it as his, with nothing in between (REQ-46, REQ-47). Unsaved edits go first, as his. `sha` is the last commit. */
	accept(slug: string, edits: PendingEdits, card: Accepted): Promise<{ sha: string }>;
	/** Writes the files of one of the post's commits as a new human commit, after any unsaved edits (REQ-59). No `sha`: the post already is that version. */
	restore(slug: string, edits: PendingEdits, sha: string): Promise<{ sha?: string }>;
	/** Commits the publish (REQ-73), with any unsaved edits in it. It pushes nothing. */
	publish(slug: string, edits: PendingEdits): Promise<{ sha?: string }>;
	/** Pushes, as Sync does, and says why it failed. */
	push(): Promise<PublishError | null>;
	/** Finds the branch's open PR or opens a draft one. */
	openPr(): Promise<PublishError | null>;
	markReady(pr: Pr): Promise<PublishError | null>;
	/** After a turn that committed: pushes and opens the PR when there's no open one, as a save does. */
	pushAfter(): Promise<void>;
	/** Keeps unsaved edits and restarts the idle timer when they changed. No files, or none that differ, drops the buffer. */
	buffer(slug: string, edits: PendingEdits): Promise<void>;
	sync(): Promise<StudioState>;
	retry(): Promise<StudioState>;
	subscribe(listener: (event: StudioEvent) => void): () => void;
}

const IDLE_MS = 120_000;
const DEBOUNCE_MS = 200;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isOpen = (state: { pr: GitState["pr"] }) => state.pr !== null && state.pr.state !== "merged";

/** `edits.files` as post files. Refuses any other name before anything is written (INV-1). */
function checkNames(slug: string, files: Record<string, string>) {
	const other = Object.keys(files).find((name) => !(POST_FILES as readonly string[]).includes(name));
	if (other !== undefined) throw new StudioError(400, `The studio only writes ${POST_FILES.join(", ")} in posts/${slug}/, not "${other}"`);
}

const gateSubject = (slug: string, agent: AgentId) => `Save ${slug} before ${agent}`;

function prText(view: PostView): { title: string; body: string } {
	return {
		title: `Blog draft: ${view.title ?? view.slug}`,
		body: [
			`Post folder: \`posts/${view.slug}/\``,
			"",
			"Opened as a draft by the Writing Studio on the first save. Every save is a commit on this branch.",
		].join("\n"),
	};
}

export function createSaver({
	root,
	git,
	watcher,
	slots,
	idleMs = IDLE_MS,
	debounceMs = DEBOUNCE_MS,
}: {
	root: string;
	git: GitPort;
	/** The posts' busy slots: a save and the idle commit wait while one publishes (REQ-73). */
	slots?: Slots;
	watcher?: Watcher;
	idleMs?: number;
	debounceMs?: number;
}): Saver {
	const listeners = new Set<(event: StudioEvent) => void>();
	const emit = (event: StudioEvent) => {
		for (const listener of listeners) listener(event);
	};

	// --- State -----------------------------------------------------------

	let pushing = false;
	let pushError: PublishError | null = null;
	let prError: PublishError | null = null;
	/** Why the ready PR couldn't go back to draft. Apart from `prError`, which a lookup clears. */
	let undoError: PublishError | null = null;
	/** What a save, step change or Sync asked for and GitHub doesn't have yet. Retry does only this. */
	const wanted = { push: false, pr: false };
	/** The branch the four above are about. */
	let publishing: string | null = null;
	let retrying: Promise<StudioState> | null = null;
	let at = 0;

	/** Looks the PR up. A failure shows on the badge only when no earlier answer stands in for it. */
	async function lookUp() {
		const found = await git.lookupPr();
		if ("error" in found) {
			if (!wanted.pr && (await git.state()).pr === null) prError = found.error;
		} else if (!wanted.pr || (found.pr && isOpen(found))) {
			wanted.pr = false;
			prError = null;
		}
		return found;
	}

	async function state({ lookUp: fresh = false } = {}): Promise<StudioState> {
		await start();
		if (fresh) await lookUp();
		const facts = await git.state();
		if (facts.branch !== null && facts.branch !== publishing) {
			// Another branch: the old one's failures aren't this one's.
			if (publishing !== null) {
				pushError = prError = undoError = null;
				wanted.push = wanted.pr = false;
			}
			publishing = facts.branch;
		}
		const slug = facts.worktreePost;
		const saved = slug === null ? null : await readBuffer(root, slug);
		// A PR that is no longer ready has nothing left to undo.
		if (facts.pr?.state !== "ready") undoError = null;
		const full: GitState = { ...facts, pushing, pushError, prError: prError ?? undoError, buffered: saved !== null };
		at = Math.max(at + 1, Date.now());
		return { git: full, badge: badgeState({ git: full, unsaved: full.dirty || full.buffered }), at };
	}

	const emitState = async () => {
		if (!listeners.size) return;
		try {
			emit({ type: "state", data: await state() });
		} catch (err) {
			console.warn(`[writing-studio] couldn't read git's state: ${messageOf(err)}`);
		}
	};

	// --- Push and PR -----------------------------------------------------

	/** One publish at a time, apart from the git queue, so a save doesn't wait for its own push. A push does hold the git queue (AD-10): a save made during one waits for it. */
	let publishTail: Promise<unknown> = Promise.resolve();
	const publish = <T>(job: () => Promise<T>): Promise<T> => {
		const result = publishTail.then(job);
		publishTail = result.catch((err: unknown) => console.error("[writing-studio] push or PR failed:", err));
		return result;
	};

	/** True when the newest commit of the post is its publish: only Publish's own push goes into a ready PR. */
	const isPublishCommit = async (slug: string) => (await newestCommit(root, slug, git))?.subject === publishSubject(slug);

	/**
	 * Puts a ready PR back to draft when a commit came after the Publish commit
	 * (REQ-19, REQ-10): auto-merge must not ship what the preflight never saw.
	 * It goes by the last lookup's PR. Only inside the publish queue.
	 */
	async function demote(): Promise<{ pr: Pr; error: PublishError } | null> {
		const { pr, worktreePost: slug, unpushed } = await git.state();
		// A ready PR that has every commit has nothing to protect.
		if (pr?.state !== "ready" || !slug || unpushed === 0) return null;
		if (await isPublishCommit(slug)) return null;
		const result = await git.markDraft(pr);
		if ("error" in result) {
			undoError = result.error;
			return { pr, error: result.error };
		}
		undoError = null;
		return null;
	}

	/** Pushes, then opens the PR, as far as `wanted` says. */
	async function run() {
		pushing = true;
		await emitState();
		let error: PublishError | undefined;
		try {
			if (wanted.push) {
				// Nothing goes into a ready PR but the publish (REQ-73).
				const undo = await demote();
				if (undo) {
					error = pushError = { ...undo.error, reason: `Couldn't turn PR #${undo.pr.number} back to draft: ${undo.error.reason}` };
					return;
				}
				const pushed = await git.push();
				if ("error" in pushed) {
					error = pushError = pushed.error;
					return;
				}
				wanted.push = false;
				pushError = null;
			}
			if (wanted.pr) {
				const slug = (await git.state()).worktreePost;
				const opened = slug === null ? null : await git.ensureDraftPr(prText(await readPost(root, slug, git)));
				if (opened && "error" in opened) {
					error = prError = opened.error;
					return;
				}
				wanted.pr = false;
				prError = null;
			}
		} catch (err) {
			error = { reason: messageOf(err) };
			if (wanted.push) pushError = error;
			else prError = error;
		} finally {
			pushing = false;
			emit({ type: "push", data: { ok: !error, ...(error ? { error } : {}) } });
			await emitState();
		}
	}

	async function pushNow(): Promise<PublishError | null> {
		await publish(async () => {
			// Settles the branch first: on a new one, state() clears `wanted`.
			await state();
			wanted.push = true;
			await run();
			if (!pushError) await lookUp();
		});
		return pushError;
	}

	/**
	 * After a save or a step change: push and open a PR when there's no open one
	 * (AD-8), or push the step (REQ-10.1). It ends once the badge can say so; the
	 * push and PR go on without the request.
	 */
	async function afterCommit(kind: "save" | "step") {
		const before = await git.state();
		// Shown at once, before GitHub has told whether the last known PR is still open.
		if ((kind === "step" && before.unpushed > 0) || (!isOpen(before) && (await git.hasNewCommits(before.pr)))) pushing = true;
		void publish(async () => {
			let asked = false;
			try {
				// Through state(), which settles the branch: on a new one it clears `wanted`.
				if ((await state()).git.branch !== before.branch) return;
				await lookUp();
				// After a restart the PR is known only now: a ready one goes back to draft first.
				await demote();
				const { pr, unpushed } = (await state()).git;
				if (kind === "step" && unpushed > 0) asked = wanted.push = true;
				// With no answer from GitHub, the last known PR counts; with none known, push and try (AD-8).
				if (!isOpen({ pr }) && (await git.hasNewCommits(pr))) asked = wanted.push = wanted.pr = true;
			} finally {
				// A save with an open PR never pushes (REQ-19.2), not even what an earlier push left.
				if (asked) await run();
				else {
					pushing = false;
					await emitState();
				}
			}
		});
	}

	// --- Commits ---------------------------------------------------------

	/** The last hash the studio itself wrote or reported, by post. */
	const reported = new Map<string, string>();
	/** Each studio write, from the hash it replaced to the one it made. */
	const written = new Map<string, string>();

	/** Refuses edits made on another version of the files (REQ-31.1). The code tells the page whose version it is. */
	function assertBase(base: string, disk: string) {
		if (base === disk) return;
		let at: string | undefined = base;
		for (let i = 0; i < 1000 && at !== undefined && at !== disk; i++) at = written.get(at);
		if (at === disk) throw new StudioError(409, "The studio saved this post after these edits started", "moved");
		throw new StudioError(409, "The file changed outside the studio", "disk-changed");
	}

	interface Change {
		slug: string;
		to?: Step;
		idle?: boolean;
		/** The step of a post that has none, instead of Seed. */
		stepless?: Step;
		/** Instead of "Save <slug>". */
		subject?: string;
		/** Read when it's this change's turn. Null: there's nothing to do anymore. */
		edits: () => Promise<PendingEdits | null>;
	}

	type Commit = (c: PostCommit) => Promise<CommitResult>;

	/** Refuses a post this worktree can't commit now, and reads it. Only inside the queue. */
	async function open(slug: string) {
		const facts = await git.state();
		// Git's state first: on a detached HEAD, no post is this worktree's.
		assertCanWrite(facts);
		assertWritable(slug, facts.branch);
		return { facts, view: () => readPost(root, slug, git) };
	}

	/** Every studio commit of a post: `files` are the post's files from now on. Only inside the queue. */
	async function record(
		commit: Commit,
		{ view, files, step, author, subject, idle = false }: { view: PostView; files: PostFiles; idle?: boolean } & Pick<PostCommit, "step" | "author" | "subject">,
	): Promise<CommitResult> {
		const { slug } = view;
		const changed: PostFiles = {};
		for (const name of POST_FILES) if (files[name] !== view.files[name]) changed[name] = files[name];
		const hash = hashOf(files);
		if (hash !== view.contentHash) written.set(view.contentHash, hash);
		let result: CommitResult;
		try {
			result = await commit({ slug, files: changed as Record<string, string>, author, step, subject });
		} catch (err) {
			written.delete(view.contentHash);
			throw err;
		}
		reported.set(slug, hash);
		// Text that goes back to an older version must not close a circle.
		written.delete(hash);
		if ("sha" in result) {
			await rm(stepPath(root, slug), { force: true });
			emit({ type: "committed", data: { slug, sha: result.sha, author: author.kind, idle, contentHash: hash } });
			// A commit after the publish puts the PR back to draft. Never awaited here: this holds the git queue.
			if (subject !== publishSubject(slug)) {
				void publish(async () => {
					await demote();
					await emitState();
				});
			}
		}
		return result;
	}

	/** Commits edits, a stage change or both. A step change with neither leaves the step file instead (REQ-95). */
	const change = (what: Change) => git.exclusive((commit) => changeNow(commit, what));

	/** `change`, for a job that already holds the queue. `check` sees the files with the edits before anything is written. */
	async function changeNow(
		commit: Commit,
		{ slug, to, stepless = "seed", idle = false, subject = `Save ${slug}`, edits: read }: Change,
		check?: (files: PostFiles) => void,
	): Promise<{ sha?: string; view: PostView } | null> {
		const { facts, view: readView } = await open(slug);
		const edits = await read();
		if (!edits) return null;
		checkNames(slug, edits.files);
		const view = await readView();
		assertBase(edits.base, view.contentHash);

		const files: PostFiles = { ...view.files, ...edits.files };
		check?.(files);
		const from = view.step ?? stepless;
		const step = to ?? from;
		if (step !== from) {
			if (view.frontMatterError) {
				throw new StudioError(409, `Fix the post first: ${view.frontMatterError.field}: ${view.frontMatterError.message}`);
			}
			const ahead = STEPS.indexOf(step) - STEPS.indexOf(from);
			if (ahead > 1) throw new StudioError(409, `Move one step at a time: ${from} is followed by ${STEPS[STEPS.indexOf(from) + 1]}`);
			const gate = ahead === 1 ? unmetGate(from, files) : null;
			if (gate) throw new StudioError(409, gate);
		}

		const edited = facts.dirty || POST_FILES.some((name) => files[name] !== view.files[name]);
		// Leaving Shape, or an edit in it, gives a seed that has a title its post.md (REQ-36.4).
		if (from === "shape" && files["post.md"] === undefined && (edited || step === "draft")) {
			const post = newPost(files);
			if (post !== null) files["post.md"] = post;
		}
		raiseStage(files, step, { moved: step !== from, edited });
		const result = await record(commit, { view, files, step, author: { kind: "human" }, subject: idle ? `${subject} (idle)` : subject, idle });
		if (!("sha" in result) && step !== from) {
			const waiting: StepFile = { step, at: new Date().toISOString(), headSha: facts.head };
			await writeLocal(stepPath(root, slug), waiting);
		}
		await dropBuffer(slug, files);
		return { ...("sha" in result ? { sha: result.sha } : {}), view: await readPost(root, slug, git) };
	}

	const publishCommit = (slug: string, edits: PendingEdits) =>
		git.exclusive(async (commit): Promise<{ sha?: string }> => {
			const { view: readView } = await open(slug);
			checkNames(slug, edits.files);
			const view = await readView();
			assertBase(edits.base, view.contentHash);
			if (view.frontMatterError) throw new StudioError(409, `Fix the post first: ${view.frontMatterError.field}: ${view.frontMatterError.message}`);
			const files: PostFiles = { ...view.files, ...edits.files };
			// Not the recorded step: a move to Publish with nothing to save counts only until the next commit (AD-5),
			// and /finish-writing makes one for new tags. What the post needs is checked here instead.
			const gate = unmetGate("revise", files) ?? unmetGate("finish", files);
			if (gate) throw new StudioError(409, gate, PREFLIGHT);
			files["post.md"] = publishedFile(files["post.md"]!, new Date().toISOString(), await isLive(slug));
			const result = await record(commit, { view, files, step: "publish", author: { kind: "human" }, subject: publishSubject(slug) });
			await dropBuffer(slug, files);
			return "sha" in result ? { sha: result.sha } : {};
		});

	/** True when the local origin/main has the post published. The studio never fetches. */
	async function isLive(slug: string): Promise<boolean> {
		const main = await git.mainHead();
		const text = main === null ? null : await git.show(main, `posts/${slug}/post.md`);
		if (text === null) return false;
		try {
			return field(parseFrontMatter(text).data, "stage") === "published";
		} catch {
			return false;
		}
	}

	const bodyOf = (files: PostFiles) => splitFile(files["post.md"] ?? "").text;

	/** One hold of the queue: nothing lands between the edits, the agent's text and Adam's. */
	const accept = (slug: string, edits: PendingEdits, { agent, setting, anchor, replacement, edited }: Accepted) =>
		git.exclusive(async (commit): Promise<{ sha: string }> => {
			const placeIn = (files: PostFiles) => {
				const at = locate(bodyOf(files), anchor);
				if (at === null) throw new StudioError(409, TEXT_CHANGED);
				return at;
			};
			const { view } = (await changeNow(commit, { slug, subject: gateSubject(slug, agent), edits: async () => edits }, placeIn))!;
			const at = placeIn(view.files);
			const parts = splitFile(view.files["post.md"]!);
			const step = view.step ?? "revise";
			const withText = (text: string) => ({ ...view.files, "post.md": joinFile(parts, replaceAt(parts.text, at, anchor, text)) });
			const suggested = await record(commit, {
				view,
				files: withText(replacement),
				step,
				author: { kind: "agent", agent, setting },
				subject: `Accept ${agent} suggestion on ${slug}`,
			});
			if (!("sha" in suggested)) throw new StudioError(409, "The post already has this text");
			const own = edited?.replace(/\r\n?/g, "\n").replaceAll("\n", lineEnding(parts));
			if (own === undefined || own === replacement) return suggested;
			try {
				const result = await record(commit, { view: await readPost(root, slug, git), files: withText(own), step, author: { kind: "human" }, subject: `Save ${slug}` });
				return "sha" in result ? result : suggested;
			} catch (err) {
				throw new StudioError(500, `The agent's text was saved, but your edit of it wasn't: ${messageOf(err)}`, HALF_SAVED);
			}
		});

	const restore = (slug: string, edits: PendingEdits, sha: string) =>
		git.exclusive(async (commit): Promise<{ sha?: string }> => {
			await open(slug);
			// Before the edits are committed: an unknown version changes nothing.
			const version = await readCommit(root, slug, sha, git);
			if (!Object.keys(version).length) throw new StudioError(409, `${sha.slice(0, 7)} removed the post's files, so there's nothing to restore`);
			// Broken front matter and no studio commit yet: the version says where the post is.
			const stepless = stepFromStage(stageOf(slug, version)) ?? "seed";
			const { view } = (await changeNow(commit, { slug, stepless, edits: async () => edits }))!;
			const result = await record(commit, {
				view,
				files: { ...view.files, ...keepPublishFields(version, view.files) },
				step: view.step ?? stepless,
				author: { kind: "human" },
				subject: `Restore ${sha.slice(0, 7)}`,
			});
			return "sha" in result ? result : {};
		});

	/**
	 * One Drafter round, in one hold of the queue, so nothing lands between the
	 * check and the commit. Only the body changes: the front part and the line
	 * endings stay the file's.
	 */
	const draft = (slug: string, { from, body, setting, note }: Draft) =>
		git.exclusive(async (commit): Promise<DraftResult> => {
			const { facts, view: readView } = await open(slug);
			let view = await readView();
			const now = splitFile(view.files["post.md"] ?? "").text;
			if (now !== from) {
				throw new StudioError(409, "The post changed while the Drafter was writing, so its draft wasn't saved over it", "disk-changed");
			}
			const step = view.step ?? "draft";
			// Notes or front matter changed meanwhile are Adam's, never part of the agent's commit.
			if (facts.dirty) {
				await record(commit, { view, files: view.files, step, author: { kind: "human" }, subject: gateSubject(slug, "drafter") });
				view = await readView();
			}
			const file = view.files["post.md"] ?? newPost(view.files);
			if (file === null) throw new StudioError(409, NO_TITLE);
			const parts = splitFile(file);
			const text = body.trimEnd();
			if (text === now.replace(/\r\n/g, "\n").trimEnd()) return { same: true };
			const eol = lineEnding(parts);
			const files = { ...view.files, "post.md": joinFile(parts, `${text}\n`.replaceAll("\n", eol)) };
			const n = nextVersion(view.versions);
			const line = note === null ? null : (note ?? fallbackSummary(now.trim() ? now : undefined, text));
			const result = await record(commit, { view, files, step, author: { kind: "agent", agent: "drafter", setting }, subject: versionSubject(n, slug, line) });
			if (!("sha" in result)) return { same: true };
			return { version: { n, note: line ?? "Stopped", sha: result.sha } };
		});

	/** Sets the stage a step change (REQ-14) or a Seed save with a real edit (REQ-14.1) calls for, in `files`. */
	function raiseStage(files: PostFiles, step: Step, { moved, edited }: { moved: boolean; edited: boolean }) {
		const name = files["post.md"] === undefined ? "seed.md" : "post.md";
		const text = files[name];
		if (text === undefined || (!moved && !(step === "seed" && edited))) return;
		let stage: string | undefined;
		try {
			stage = field(parseFrontMatter(text).data, "stage");
		} catch {
			return;
		}
		if (stage !== "seed" && stage !== "growing" && stage !== "ready" && stage !== "draft" && stage !== "published") return;
		const planted = step === "seed" && edited && stage === "seed" && !seedIsEmpty(files);
		const next = planted ? "growing" : stageAfter(stage, step);
		if (next !== stage) files[name] = setFrontMatterField(text, "stage", next);
	}

	async function saved(kind: "save" | "step" | "no push", result: { sha?: string; view: PostView }): Promise<SaveResult> {
		if (kind === "no push") await emitState();
		else await pushAfter(kind);
		return { ...result, state: await state() };
	}

	// --- Buffer and idle commit ------------------------------------------

	const timers = new Map<string, NodeJS.Timeout>();
	const disarm = (slug: string) => {
		clearTimeout(timers.get(slug));
		timers.delete(slug);
	};
	const arm = (slug: string) => {
		disarm(slug);
		const timer = setTimeout(() => {
			timers.delete(slug);
			void idleCommit(slug);
		}, idleMs);
		// A waiting commit never keeps the process open; the buffer is on disk.
		timer.unref();
		timers.set(slug, timer);
	};

	/** One buffer write at a time, apart from the git queue: a push must not hold up a buffer. */
	let bufferTail: Promise<unknown> = Promise.resolve();
	const onBuffer = <T>(job: () => Promise<T>): Promise<T> => {
		const result = bufferTail.then(job);
		bufferTail = result.catch(() => {});
		return result;
	};

	/** Deletes the buffer once `files` hold all of it. Newer text stays. */
	const dropBuffer = (slug: string, files: PostFiles) =>
		onBuffer(async () => {
			const kept = await readBuffer(root, slug);
			if (!kept || !sameText(kept.files, files)) return;
			disarm(slug);
			await rm(bufferPath(root, slug), { force: true });
		});

	const isPublishing = (slug: string) => slots?.of(slug)?.kind === "publish";

	async function idleCommit(slug: string) {
		try {
			const edits = async () => {
				// In the queue, so it can't land between the Publish commit and its push (REQ-73). The edits stay in the buffer.
				if (isPublishing(slug)) {
					arm(slug);
					return null;
				}
				return readBuffer(root, slug);
			};
			const result = await change({ slug, idle: true, edits });
			if (result) await emitState();
		} catch (err) {
			const code = err instanceof StudioError ? err.code : undefined;
			// The disk changed first: the edits wait in the buffer for "Keep mine" or "Load theirs" (REQ-18.1).
			if (code === "disk-changed" || code === "moved") return;
			// Try again later: a rebase ends, and nothing else would start the timer.
			if (code === "blocked") return arm(slug);
			console.warn(`[writing-studio] idle commit of ${slug} failed: ${messageOf(err)}`);
			emit({ type: "idle-failed", data: { slug, reason: messageOf(err) } });
		}
	}

	let starting: Promise<void> | undefined;
	/** Arms the timer for a buffer an earlier dev server left behind. Runs once, on the first request, so creating a saver runs no git. */
	const start = () =>
		(starting ??= (async () => {
			const { worktreePost: slug } = await git.state();
			if (slug && !timers.has(slug) && (await readBuffer(root, slug))) arm(slug);
		})().catch(() => {}));

	// --- Changes on disk -------------------------------------------------

	const changing = new Map<string, NodeJS.Timeout>();
	watcher?.on("all", (_event, file) => {
		const [folder, slug, name, ...rest] = path.relative(root, file).split(path.sep);
		if (folder !== "posts" || !slug || rest.length || !(POST_FILES as readonly string[]).includes(name ?? "")) return;
		clearTimeout(changing.get(slug));
		const timer = setTimeout(() => {
			changing.delete(slug);
			// In the queue, so a studio write that's half done never counts as a change.
			void git
				.exclusive(async () => {
					const contentHash = await diskHash(root, slug);
					if (reported.get(slug) === contentHash) return;
					reported.set(slug, contentHash);
					emit({ type: "disk-changed", data: { slug, contentHash } });
					await emitState();
				})
				.catch((err: unknown) => console.warn(`[writing-studio] couldn't check ${slug}: ${messageOf(err)}`));
		}, debounceMs);
		timer.unref();
		changing.set(slug, timer);
	});

	/** Never throws: the commit is made, so whatever fails now must not look like a failed save. */
	async function pushAfter(kind: "save" | "step" = "save") {
		try {
			await afterCommit(kind);
		} catch (err) {
			console.error(`[writing-studio] couldn't start the push: ${messageOf(err)}`);
		}
	}

	return {
		state,
		async save(slug, edits) {
			await start();
			const read = async () => {
				if (isPublishing(slug)) throw new StudioError(409, PUBLISHING, "busy");
				return edits;
			};
			return saved("save", (await change({ slug, edits: read }))!);
		},
		async step(slug, edits, to) {
			await start();
			// The push of Finish's fields waits for the publish (REQ-11).
			return saved(to === "publish" ? "no push" : "step", (await change({ slug, to, edits: async () => edits }))!);
		},
		async gate(slug, edits, agent) {
			await start();
			const result = (await change({ slug, subject: gateSubject(slug, agent), edits: async () => edits }))!;
			if (result.sha) await emitState();
			return result;
		},
		async draft(slug, round) {
			const result = await draft(slug, round);
			await emitState();
			return result;
		},
		async accept(slug, edits, card) {
			await start();
			return accept(slug, edits, card).finally(emitState);
		},
		async restore(slug, edits, sha) {
			await start();
			return restore(slug, edits, sha).finally(emitState);
		},
		async publish(slug, edits) {
			await start();
			return publishCommit(slug, edits).finally(emitState);
		},
		push: pushNow,
		async openPr() {
			await publish(async () => {
				await state();
				wanted.pr = true;
				await run();
			});
			return pushError ?? prError;
		},
		async markReady(pr) {
			const result = await git.markReady(pr);
			await emitState();
			return "error" in result ? result.error : null;
		},
		pushAfter: () => pushAfter(),
		async buffer(slug, { base, files }) {
			await start();
			const facts = await git.state();
			// A merge or a rebase blocks commits, not the buffer. Only when it hides the branch is the post unknown.
			if (facts.worktreePost === null) assertCanWrite(facts);
			assertWritable(slug, facts.branch);
			checkNames(slug, files);
			let stale: unknown;
			const toggled = await onBuffer(async () => {
				const view = await readPost(root, slug, git);
				const kept = await readBuffer(root, slug);
				if (Object.entries(files).every(([name, text]) => view.files[name as PostFile] === text)) {
					disarm(slug);
					if (kept) await rm(bufferPath(root, slug), { force: true });
					return kept !== null;
				}
				const same = kept !== null && JSON.stringify(kept.files) === JSON.stringify(files);
				if (!same || kept.base !== base) {
					const next: BufferFile = { base, files, savedAt: new Date().toISOString() };
					await writeLocal(bufferPath(root, slug), next);
				}
				// Only a change restarts the 2 minutes (REQ-18).
				if (!same || !timers.has(slug)) arm(slug);
				try {
					assertBase(base, view.contentHash);
				} catch (err) {
					stale = err;
				}
				return kept === null;
			});
			if (toggled) await emitState();
			// Answered last: a conflict never costs the text.
			if (stale) throw stale;
		},
		async sync() {
			const facts = await git.state();
			assertCanWrite(facts);
			if (!facts.worktreePost) throw new StudioError(403, readOnlyText({ reason: "not-blog-branch", branch: facts.branch }));
			await pushNow();
			return state();
		},
		retry() {
			const attempt = async () => {
				const now = await state();
				if (pushing || now.git.unavailable !== null || now.git.blocked) return now;
				await publish(async () => {
					if (wanted.push || wanted.pr) await run();
					else {
						await lookUp();
						// The undo of a ready PR that failed.
						await demote();
					}
				});
				return state();
			};
			// Asked for again while it runs, it's the same retry.
			return (retrying ??= attempt().finally(() => {
				retrying = null;
			}));
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}

/**
 * post.md as its publish has it: dated now the first time (REQ-73.1). Once it
 * has `publishedAt`, that stays; `updatedAt` is set only when the post is
 * `live` on origin/main, since a publish that never merged isn't an update.
 */
function publishedFile(file: string, now: string, live: boolean): string {
	const { data } = parseFrontMatter(file);
	if (field(data, "stage") === "published" && field(data, "publishedAt") !== undefined) return live ? setFrontMatterField(file, "updatedAt", now) : file;
	// An `updatedAt` left from before would be older than `publishedAt`.
	const staged = deleteFrontMatterField(setFrontMatterField(file, "stage", "published"), "updatedAt");
	return setFrontMatterField(staged, "publishedAt", now);
}

const PUBLISH_FIELDS = ["stage", "publishedAt", "updatedAt"] as const;

/**
 * A restored version with the current stage and dates (REQ-59, REQ-14): a
 * restore never takes a live post off the site or dates it again. A field the
 * current file doesn't have goes. A file whose front matter doesn't parse, on
 * either side, is the version's as it is.
 */
function keepPublishFields(version: PostFiles, current: PostFiles): PostFiles {
	const kept: PostFiles = { ...version };
	for (const name of POST_FILES) {
		const text = version[name];
		const now = current[name];
		if (text === undefined || now === undefined) continue;
		try {
			const from = parseFrontMatter(now).data;
			const to = parseFrontMatter(text).data;
			let next = text;
			for (const key of PUBLISH_FIELDS) {
				const value = field(from, key);
				if (value === field(to, key)) continue;
				next = value === undefined ? deleteFrontMatterField(next, key) : setFrontMatterField(next, key, value);
			}
			kept[name] = next;
		} catch {
			// As the version has it.
		}
	}
	return kept;
}

/** True when `files` hold every buffered file's text and the fields the page edits. The rest of the front matter may differ: a commit can move the stage. */
function sameText(buffered: PostFiles, files: PostFiles): boolean {
	return Object.entries(buffered).every(([name, text]) => {
		const other = files[name as PostFile];
		if (other === undefined || splitFile(text).text !== splitFile(other).text) return false;
		// Each file on its own: postFields reads the seed when there's no post.md.
		return JSON.stringify(fieldTexts({ "post.md": text })) === JSON.stringify(fieldTexts({ "post.md": other }));
	});
}
