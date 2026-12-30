// Editing one post: what's typed, the 5 second buffer, saves and step changes,
// and what to do when the files change underneath.
import { useCallback, useEffect, useRef, useState } from "react";

import type { PostField, PostFields } from "../shared/finish.ts";
import { POST_FILES, type PendingEdits, type PostFile, type PostView, type Step } from "../shared/post.ts";
import { ApiError, bufferPost, getPost, moveStep, savePost } from "./api.ts";
import { committed, isDirty, keepEdits, markSent, openView, pendingFiles, receiveView, restoreBuffer, setField, setText, textOf, type Editing } from "./editing.ts";
import { useGit } from "./git.tsx";

const BUFFER_MS = 5000;
const RELOADED = "Reloaded: the file changed outside the studio";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface PostEditing {
	editing: Editing;
	dirty: boolean;
	/** The disk's version, while Adam decides between it and his edits. */
	theirs: PostView | null;
	/** The last thing that happened: "Saved as a1b2c3d". */
	note: string;
	/** Why the last save failed. Git's own blocked states are on the badge. */
	error: string | null;
	/** A save or a step change is running. */
	busy: boolean;
	/** The last buffer write failed: the newest text is only in this tab. */
	unkept: boolean;
	/** Changes when the editors have to show another text than the one in them. */
	generation: number;
	/** Goes up each time this page moves the post to Shape, which is when the agents are asked for proposals. */
	enteredShape: number;
	type(name: PostFile, text: string): void;
	/** Sets one front matter field, typed or accepted. */
	setField<F extends PostField>(field: F, value: PostFields[F]): void;
	/**
	 * Sends the unsaved edits with a request that commits them first, as an
	 * agent's turn does. Null: the files changed, or something else is being
	 * saved, and the request didn't go through.
	 */
	withEdits<T>(request: (edits: PendingEdits) => Promise<T>): Promise<T | null>;
	/** Shows what just happened, where "Saved as a1b2c3d" goes. */
	tell(note: string): void;
	save(): Promise<void>;
	/** Does again what failed: the step change, or else a save. */
	retry(): Promise<void>;
	step(to: Step): Promise<void>;
	keepMine(): Promise<void>;
	loadTheirs(): Promise<void>;
	/** Reads the post again, as after a change on disk. */
	reload(): Promise<void>;
	/** Reads the post again after the studio itself changed it. */
	refresh(): Promise<void>;
}

interface State {
	editing: Editing;
	theirs: PostView | null;
	note: string;
	error: string | null;
	/** The step whose change `error` is about. Undefined when it was a save. */
	failedStep?: Step;
	busy: boolean;
	unkept: boolean;
	generation: number;
	enteredShape: number;
}

/** A buffer as sendBuffer() compares it. */
const bufferJson = ({ buffer }: PostView) => (buffer ? JSON.stringify({ base: buffer.base, files: buffer.files }) : "");

function initial(view: PostView): State {
	const restored = view.readOnly ? null : restoreBuffer(view);
	return {
		editing: restored?.editing ?? openView(view),
		theirs: restored?.stale ? view : null,
		note: restored ? "Restored your unsaved edits" : "",
		error: null,
		busy: false,
		unkept: false,
		generation: 0,
		enteredShape: 0,
	};
}

export function useEditing(view: PostView): PostEditing {
	const { slug } = view;
	const { take, refresh, listen } = useGit();
	const [state, setState] = useState(() => initial(view));
	// The newest state, for the callbacks that outlive a render.
	const now = useRef(state);
	const update = useCallback((change: Partial<State>) => {
		now.current = { ...now.current, ...change };
		setState(now.current);
	}, []);

	/** What the buffer holds, as JSON, so the same edits are sent once. */
	const buffered = useRef(view.readOnly ? "" : bufferJson(view));
	/** The last write. The next one waits for it, so a buffer never lands after the save that made it old. */
	const writing = useRef<Promise<unknown>>(Promise.resolve());
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	/** The post is gone from the page: nothing may start a timer anymore. */
	const closed = useRef(false);

	/** Takes a new view of the disk: quietly, with a note, or as a conflict. False for a conflict. */
	const receive = useCallback(
		(next: PostView, own: boolean): boolean => {
			const { editing, generation } = now.current;
			// Opened while git had no branch for it: only now are the buffered edits this page's to restore.
			const restored = editing.view.readOnly && !next.readOnly && !isDirty(editing) ? initial(next) : null;
			if (restored && isDirty(restored.editing)) {
				buffered.current = bufferJson(next);
				const { theirs, note } = restored;
				update({ editing: restored.editing, theirs, note, generation: generation + 1 });
				return theirs === null;
			}
			const changed = next.contentHash !== editing.view.contentHash;
			const received = receiveView(editing, next, own);
			if (!received) {
				update({ theirs: next });
				return false;
			}
			// An editor nobody typed in shows the disk: it needs the new text.
			const replaced = POST_FILES.some((name) => textOf(editing, name) !== textOf(received, name));
			update({
				editing: received,
				theirs: null,
				// A commit has what an earlier save couldn't, or nothing is unsaved.
				...(own || !isDirty(received) ? { error: null, failedStep: undefined } : {}),
				...(replaced ? { generation: generation + 1 } : {}),
				...(changed && !own ? { note: RELOADED } : {}),
			});
			return true;
		},
		[update],
	);

	/** Buffers what's unsaved in 5 seconds. A ref, because sendBuffer and this call each other. */
	const schedule = useRef(() => {});
	const sendBuffer = useCallback(
		async (leaving = false): Promise<void> => {
			clearTimeout(timer.current);
			timer.current = undefined;
			const { editing } = now.current;
			const edits = { base: editing.view.contentHash, files: pendingFiles(editing) };
			const none = !Object.keys(edits.files).length;
			const json = none ? "" : JSON.stringify(edits);
			if (json === buffered.current) return;
			buffered.current = json;
			update({ editing: markSent(editing) });
			try {
				await bufferPost(slug, edits, { leaving });
				update({ unkept: false });
			} catch (err) {
				// 409: the server kept the text, and the disk has moved on. Its event says how.
				if (err instanceof ApiError && (err.code === "disk-changed" || err.code === "moved")) {
					update({ unkept: false });
					receive(await getPost(slug), err.code === "moved");
					return;
				}
				// Not kept. The text is still in the tab: try again until it is.
				buffered.current = "\0";
				update({ unkept: true });
				schedule.current();
			}
		},
		[slug, receive, update],
	);
	schedule.current = () => {
		if (closed.current) return;
		timer.current ??= setTimeout(() => {
			timer.current = undefined;
			writing.current = writing.current.then(() => sendBuffer()).catch(() => {});
		}, BUFFER_MS);
	};

	const type = useCallback(
		(name: PostFile, text: string) => {
			update({ editing: setText(now.current.editing, name, text), note: "" });
			schedule.current();
		},
		[update],
	);

	const tell = useCallback((note: string) => update({ note }), [update]);

	const typeField = useCallback(
		<F extends PostField>(field: F, value: PostFields[F]) => {
			update({ editing: setField(now.current.editing, field, value), note: "" });
			schedule.current();
		},
		[update],
	);

	/** One request that commits the edits. Null: the disk has another version, and the page took it or asks about it. */
	const exchange = useCallback(
		async <T>(request: (edits: PendingEdits) => Promise<T>, again = true): Promise<T | null> => {
			const { editing } = now.current;
			const edits = { base: editing.view.contentHash, files: pendingFiles(editing) };
			update({ editing: markSent(editing) });
			try {
				return await request(edits);
			} catch (err) {
				if (!(err instanceof ApiError) || (err.code !== "disk-changed" && err.code !== "moved")) throw err;
				const own = err.code === "moved";
				// The studio's own idle commit got there first: ask again on top of it.
				return receive(await getPost(slug), own) && own && again ? exchange(request, false) : null;
			}
		},
		[slug, receive, update],
	);

	const commit = useCallback(
		async (to?: Step) => {
			if (now.current.busy || now.current.theirs) return;
			update({ busy: true, error: null, failedStep: undefined });
			clearTimeout(timer.current);
			timer.current = undefined;
			const run = async () => {
				try {
					const from = now.current.editing.view.step;
					const result = await exchange((edits) => (to ? moveStep(slug, edits, to) : savePost(slug, edits)));
					if (!result) return;
					take(result.state);
					receive(result.view, true);
					update({ note: result.sha ? `Saved as ${result.sha.slice(0, 7)}` : to ? "" : "Nothing new to save" });
					// The buffer may hold an older text than the one just saved: replace or drop it.
					await sendBuffer();
					if (to === "shape" && from !== "shape") update({ enteredShape: now.current.enteredShape + 1 });
				} catch (err) {
					const blocked = err instanceof ApiError && err.code === "blocked";
					update(blocked ? { error: null } : { error: messageOf(err), failedStep: to });
					await refresh();
				} finally {
					update({ busy: false });
					// Typed while it ran, or not saved: into the buffer.
					if (isDirty(now.current.editing)) schedule.current();
				}
			};
			writing.current = writing.current.then(run);
			await writing.current;
		},
		[slug, take, refresh, receive, update, sendBuffer, exchange],
	);

	const withEdits = useCallback(
		async <T>(request: (edits: PendingEdits) => Promise<T>): Promise<T | null> => {
			if (now.current.busy || now.current.theirs) return null;
			update({ busy: true, note: "" });
			clearTimeout(timer.current);
			timer.current = undefined;
			const result = writing.current.then(async () => {
				try {
					let files: PendingEdits["files"] = {};
					const answer = await exchange((edits) => {
						files = edits.files;
						return request(edits);
					});
					// The edits are in a commit now. When this read fails, the "committed" event still brings the view.
					if (answer !== null) {
						await getPost(slug).then(
							(next) => {
								// An agent's commit may already be on top of them, as when a stopped draft is kept.
								update({ editing: committed(now.current.editing, files) });
								receive(next, true);
							},
							() => {},
						);
						await sendBuffer();
					}
					return answer;
				} finally {
					update({ busy: false });
					if (isDirty(now.current.editing)) schedule.current();
				}
			});
			writing.current = result.catch(() => {});
			return result;
		},
		[slug, receive, update, sendBuffer, exchange],
	);

	/** Reads the post after every write before it, so an old answer never replaces a save's. False when the view wasn't taken. */
	const read = useCallback(
		(own: boolean): Promise<boolean> => {
			const result = writing.current.then(async () => {
				try {
					return receive(await getPost(slug), own);
				} catch (err) {
					update({ note: `Couldn't read the post again: ${messageOf(err)}` });
					return false;
				}
			});
			writing.current = result;
			return result;
		},
		[slug, receive, update],
	);
	const reload = useCallback(async () => void (await read(false)), [read]);
	const readOwn = useCallback(async () => void (await read(true)), [read]);

	useEffect(() => {
		const onCommitted = listen("committed", (data) => {
			// This tab's own save answers with the view itself.
			if (data.slug !== slug || now.current.busy || data.contentHash === now.current.editing.view.contentHash) return;
			void read(true).then((taken) => taken && update({ note: `Saved as ${data.sha.slice(0, 7)}` }));
		});
		const onDisk = listen("disk-changed", (data) => {
			if (data.slug === slug && data.contentHash !== now.current.editing.view.contentHash) void reload();
		});
		const onFailed = listen("idle-failed", (data) => {
			if (data.slug === slug) update({ error: data.reason });
		});
		const onBack = listen("reconnected", () => void reload());
		return () => {
			onCommitted();
			onDisk();
			onFailed();
			onBack();
		};
	}, [listen, slug, read, reload, update]);

	/** Sends what the buffer doesn't have yet, from a page that's about to go. */
	const flush = useCallback(() => void sendBuffer(true).catch(() => {}), [sendBuffer]);
	useEffect(() => {
		closed.current = false;
		window.addEventListener("pagehide", flush);
		return () => {
			closed.current = true;
			window.removeEventListener("pagehide", flush);
			flush();
		};
	}, [flush]);

	const { editing, theirs, note, error, busy, unkept, generation, enteredShape } = state;
	return {
		editing,
		dirty: isDirty(editing),
		theirs,
		note,
		error,
		busy,
		unkept,
		generation,
		enteredShape,
		type,
		setField: typeField,
		withEdits,
		tell,
		save: () => commit(),
		retry: () => commit(now.current.failedStep),
		step: commit,
		async keepMine() {
			const { theirs: disk, editing: mine } = now.current;
			if (!disk) return;
			update({ editing: keepEdits(mine, disk), theirs: null });
			await commit();
		},
		async loadTheirs() {
			const { theirs: disk, generation: old } = now.current;
			if (!disk) return;
			update({ editing: openView(disk), theirs: null, generation: old + 1, note: "Loaded the version on disk", error: null });
			writing.current = writing.current.then(() => sendBuffer()).catch(() => {});
			await writing.current;
		},
		reload,
		refresh: readOwn,
	};
}
