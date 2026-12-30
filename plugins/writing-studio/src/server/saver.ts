// Saves this worktree's post: ⌘S, step changes, the buffer and its idle
// commit, Sync and Retry, and the watch for changes made outside the studio.
// It decides what to commit and when to push; the git port does both.
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { badgeState, type BadgeState, type GitState, type PublishError } from "../shared/badge.ts";
import { field, parseFrontMatter, setFrontMatterField, splitFile } from "../shared/garden.ts";
import {
	POST_FILES,
	readOnlyText,
	seedIsEmpty,
	stageAfter,
	STEPS,
	unmetGate,
	type BufferFile,
	type PendingEdits,
	type PostFile,
	type PostFiles,
	type PostView,
	type Step,
} from "../shared/post.ts";
import { StudioError } from "./files.ts";
import { assertCanWrite, type CommitResult, type GitPort } from "./git.ts";
import { assertWritable, bufferPath, diskHash, hashOf, readBuffer, readPost, stepPath, type StepFile } from "./post-files.ts";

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
	| { type: "committed"; data: { slug: string; sha: string; author: "human"; idle: boolean; contentHash: string } }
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

/** The part of Vite's file watcher this needs. */
export interface Watcher {
	on(event: "all", listener: (event: string, file: string) => void): unknown;
}

export interface Saver {
	state(options?: { lookUp?: boolean }): Promise<StudioState>;
	save(slug: string, edits: PendingEdits): Promise<SaveResult>;
	step(slug: string, edits: PendingEdits, to: Step): Promise<SaveResult>;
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
	idleMs = IDLE_MS,
	debounceMs = DEBOUNCE_MS,
}: {
	root: string;
	git: GitPort;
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
				pushError = prError = null;
				wanted.push = wanted.pr = false;
			}
			publishing = facts.branch;
		}
		const slug = facts.worktreePost;
		const saved = slug === null ? null : await readBuffer(root, slug);
		const full: GitState = { ...facts, pushing, pushError, prError, buffered: saved !== null };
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

	/** Pushes, then opens the PR, as far as `wanted` says. */
	async function run() {
		pushing = true;
		await emitState();
		let error: PublishError | undefined;
		try {
			if (wanted.push) {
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

	/**
	 * After a save or a step change: push and open a PR when there's no open one
	 * (AD-8), or push the step (REQ-10.1). It ends once the badge can say so; the
	 * push and PR go on without the request.
	 */
	async function afterCommit(kind: "save" | "step") {
		const before = await git.state();
		const pushStep = kind === "step" && before.unpushed > 0;
		// Shown at once, before GitHub has told whether the last known PR is still open.
		if (pushStep || (!isOpen(before) && (await git.hasNewCommits(before.pr)))) pushing = true;
		void publish(async () => {
			let asked = false;
			try {
				// Through state(), which settles the branch: on a new one it clears `wanted`.
				if ((await state()).git.branch !== before.branch) return;
				if (pushStep) asked = wanted.push = true;
				await lookUp();
				// With no answer from GitHub, the last known PR counts; with none known, push and try (AD-8).
				const { pr } = (await state()).git;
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
		/** Read when it's this change's turn. Null: there's nothing to do anymore. */
		edits: () => Promise<PendingEdits | null>;
	}

	/** Commits edits, a stage change or both. A step change with neither leaves the step file instead (REQ-95). */
	const change = ({ slug, to, idle = false, edits: read }: Change) =>
		git.exclusive(async (commit): Promise<{ sha?: string; view: PostView } | null> => {
			const facts = await git.state();
			// Git's state first: on a detached HEAD, no post is this worktree's.
			assertCanWrite(facts);
			assertWritable(slug, facts.branch);
			const edits = await read();
			if (!edits) return null;
			checkNames(slug, edits.files);
			const view = await readPost(root, slug, git);
			assertBase(edits.base, view.contentHash);

			const files: PostFiles = { ...view.files, ...edits.files };
			const from = view.step ?? "seed";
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
			raiseStage(files, step, { moved: step !== from, edited });
			const changed: PostFiles = {};
			for (const name of POST_FILES) if (files[name] !== view.files[name]) changed[name] = files[name];

			const hash = hashOf(files);
			if (hash !== view.contentHash) written.set(view.contentHash, hash);
			let result: CommitResult;
			try {
				result = await commit({
					slug,
					files: changed as Record<string, string>,
					author: { kind: "human" },
					step,
					subject: idle ? `Save ${slug} (idle)` : `Save ${slug}`,
				});
			} catch (err) {
				written.delete(view.contentHash);
				throw err;
			}
			reported.set(slug, hash);
			// Text that goes back to an older version must not close a circle.
			written.delete(hash);

			if ("sha" in result) {
				await rm(stepPath(root, slug), { force: true });
				emit({ type: "committed", data: { slug, sha: result.sha, author: "human", idle, contentHash: hash } });
			} else if (step !== from) {
				const waiting: StepFile = { step, at: new Date().toISOString(), headSha: facts.head };
				await writeLocal(stepPath(root, slug), waiting);
			}
			await dropBuffer(slug, files);
			return { ...("sha" in result ? { sha: result.sha } : {}), view: await readPost(root, slug, git) };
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

	async function saved(kind: "save" | "step", result: { sha?: string; view: PostView }): Promise<SaveResult> {
		try {
			await afterCommit(kind);
		} catch (err) {
			// The commit is made: whatever fails now must not look like a failed save.
			console.error(`[writing-studio] couldn't start the push: ${messageOf(err)}`);
		}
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

	/** Whole or not at all, so a crash never leaves half a file. */
	async function writeLocal(file: string, data: object) {
		await mkdir(path.dirname(file), { recursive: true });
		const temp = `${file}.${process.pid}.tmp`;
		await writeFile(temp, `${JSON.stringify(data, null, "\t")}\n`);
		await rename(temp, file);
	}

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

	async function idleCommit(slug: string) {
		try {
			const result = await change({ slug, idle: true, edits: () => readBuffer(root, slug) });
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

	return {
		state,
		async save(slug, edits) {
			await start();
			return saved("save", (await change({ slug, edits: async () => edits }))!);
		},
		async step(slug, edits, to) {
			await start();
			return saved("step", (await change({ slug, to, edits: async () => edits }))!);
		},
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
			await publish(async () => {
				// Settles the branch first: on a new one, state() clears `wanted`.
				await state();
				wanted.push = true;
				await run();
				if (!pushError) await lookUp();
			});
			return state();
		},
		retry() {
			const attempt = async () => {
				const now = await state();
				if (pushing || now.git.unavailable !== null || now.git.blocked) return now;
				await publish(async () => {
					if (wanted.push || wanted.pr) await run();
					else await lookUp();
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

/** True when `files` hold every buffered file's text. The front matter may differ: a commit can move the stage. */
function sameText(buffered: PostFiles, files: PostFiles): boolean {
	return Object.entries(buffered).every(([name, text]) => {
		const other = files[name as PostFile];
		return other !== undefined && splitFile(text).text === splitFile(other).text;
	});
}
