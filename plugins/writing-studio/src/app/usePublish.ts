// Publishing one post, as the page sees it: the five rows, polled while
// something still moves, and starting or retrying them.
import { useCallback, useEffect, useRef, useState } from "react";

import { isOwnRow, PUBLISH_NAMES, PUBLISH_ROWS, type PublishRow } from "../shared/publish.ts";
import { ApiError, getPublishProgress, publishPost } from "./api.ts";
import { useGit } from "./git.tsx";
import type { PostEditing } from "./useEditing.ts";

const FAST_MS = 1000;
const SLOW_MS = 15_000;

export interface Publishing {
	/** Null until the first answer. Empty: the post isn't published as it is now. */
	rows: PublishRow[] | null;
	busy: boolean;
	/** Why the publish was refused, or the rows don't load. */
	error: string | null;
	said: { id: number; text: string }[];
	/** Publishes, or goes on from the row that failed. */
	start(): void;
	reload(): void;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** How soon to look again, or null when nothing changes by itself anymore. */
function wait(rows: readonly PublishRow[] | null, busy: boolean): number | null {
	if (busy || rows?.some((r) => isOwnRow(r.id) && r.state === "running")) return FAST_MS;
	if (!rows?.length || rows.every((r) => r.state === "done") || rows.some((r) => r.state === "failed" && (isOwnRow(r.id) || r.closed))) return null;
	return SLOW_MS;
}

/** The rows as they start: the first one that isn't done runs. */
function starting(rows: readonly PublishRow[]): PublishRow[] {
	const old = rows.length ? rows : PUBLISH_ROWS.map((id): PublishRow => ({ id, state: "pending", why: "" }));
	const at = old.findIndex((r) => r.state !== "done");
	return old.map((r, i) => (i < at ? r : { id: r.id, state: i === at ? "running" : "pending", why: "" }));
}

/** `active`: the post is this worktree's, and in Publish. `onRefused`: the preflight failed after all. */
export function usePublish(slug: string, active: boolean, post: PostEditing, onRefused: () => void): Publishing {
	const { take, refresh } = useGit();
	const [rows, setRows] = useState<PublishRow[] | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [said, setSaid] = useState<Publishing["said"]>([]);
	/** Set at once, so a double click sends one request. */
	const mine = useRef(false);
	/** Goes up when a publish starts or ends: a read from before then is old. */
	const changes = useRef(0);
	const last = useRef<PublishRow[] | null>(null);

	const show = useCallback(
		(next: PublishRow[]) => {
			const before = last.current;
			last.current = next;
			setRows(next);
			// Nothing changed yet when the page opens.
			if (!before) return;
			const news = next.filter((r, i) => (r.state === "done" || r.state === "failed") && before[i]?.state !== r.state);
			if (news.length) setSaid((all) => [...all, ...news.map((r, i) => ({ id: all.length + i, text: r.state === "done" ? `${PUBLISH_NAMES[r.id]}: done` : `${PUBLISH_NAMES[r.id]} failed: ${r.why}` }))]);
			// The badge doesn't know about the merge yet.
			if (news.some((r) => r.id === "merged" && r.state === "done")) void refresh();
		},
		[refresh],
	);

	const load = useCallback(async () => {
		const before = changes.current;
		try {
			const progress = await getPublishProgress(slug);
			// Before the commit, a publish that runs has no rows yet.
			if (before !== changes.current || (mine.current && !progress.rows.length)) return;
			show(progress.rows);
			if (!mine.current) setError(null);
		} catch (err) {
			if (before === changes.current) setError(messageOf(err));
		}
	}, [slug, show]);

	useEffect(() => {
		if (!active) return;
		void load();
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [active, load]);
	const again = active ? wait(rows, busy) : null;
	useEffect(() => {
		if (again === null) return;
		const timer = setInterval(() => void load(), again);
		return () => clearInterval(timer);
	}, [again, load]);

	async function start() {
		if (mine.current || !active) return;
		mine.current = true;
		changes.current++;
		setBusy(true);
		setError(null);
		const before = last.current ?? [];
		show(starting(before));
		let next: PublishRow[] | null = null;
		let answer: Awaited<ReturnType<typeof publishPost>> | undefined;
		try {
			const result = await post.withEdits(async (edits) => {
				answer = await publishPost(slug, edits);
				// Thrown, because `withEdits` counts edits as committed once the request went through.
				if (answer.rows[0]?.state === "failed") throw new Error(answer.rows[0].why);
				return answer;
			});
			if (result) {
				take(result.state);
				next = result.rows;
			} else setError("The post changed or was being saved, so it wasn't published. Check it, then try again.");
		} catch (err) {
			if (answer) {
				// The commit failed: its row says why, and the edits stay unsaved.
				take(answer.state);
				next = answer.rows;
			} else setError(messageOf(err));
			if (err instanceof ApiError && err.code === "blocked") await refresh();
			if (err instanceof ApiError && err.code === "preflight") onRefused();
		} finally {
			changes.current++;
			mine.current = false;
			show(next ?? before);
			setBusy(false);
		}
	}

	return { rows, busy, error, said, start: () => void start(), reload: () => void load() };
}
