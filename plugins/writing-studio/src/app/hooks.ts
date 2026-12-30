import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

export type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

/** Loads once on mount, and again on `retry`. Old data never shows while a retry runs. */
export function useLoad<T>(load: () => Promise<T>): [Load<T>, () => void] {
	const [result, setResult] = useState<Load<T>>({ state: "loading" });
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let current = true;
		load().then(
			(data) => current && setResult({ state: "ready", data }),
			(err: unknown) => current && setResult({ state: "error", message: err instanceof Error ? err.message : String(err) }),
		);
		return () => {
			current = false;
		};
		// `load` is a new function on every render; each page loads the one post it mounted for.
	}, [attempt]);
	const retry = useCallback(() => {
		setResult({ state: "loading" });
		setAttempt((n) => n + 1);
	}, []);
	return [result, retry];
}

export const LIST_URL = "/studio";
export const postUrl = (slug: string) => `${LIST_URL}?post=${encodeURIComponent(slug)}`;

const NAVIGATE = "ws:navigate";

/** Asks before the open post goes away. False keeps the page where it is. */
let mayLeave = () => true;

/** While `unsaved`, a link in the page, Back, a reload and closing the tab all ask first (REQ-17). `lost`: the buffer doesn't have the edits. */
export function useLeaveGuard(unsaved: boolean, lost: boolean) {
	useEffect(() => {
		if (!unsaved) return;
		mayLeave = () =>
			window.confirm(
				lost
					? "You have unsaved edits, and the studio couldn't keep a copy. Leave this post and lose them?"
					: "You have unsaved edits. Leave this post? The edits are kept and come back when you open it again.",
			);
		const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", onUnload);
		return () => {
			mayLeave = () => true;
			window.removeEventListener("beforeunload", onUnload);
		};
	}, [unsaved, lost]);
}

/** The open post, from `?post=<slug>`, so reload, Back and Forward work. Null is the list. */
export function useOpenPost(): string | null {
	const read = () => new URLSearchParams(window.location.search).get("post") || null;
	const [slug, setSlug] = useState(read);
	useEffect(() => {
		const update = () => setSlug(read());
		let shown = window.location.href;
		const onPop = () => {
			// Back has already moved the address. Put it back when Adam stays.
			if (window.location.href !== shown && !mayLeave()) window.history.pushState(null, "", shown);
			shown = window.location.href;
			update();
		};
		const onNavigate = () => {
			shown = window.location.href;
			update();
		};
		window.addEventListener("popstate", onPop);
		window.addEventListener(NAVIGATE, onNavigate);
		return () => {
			window.removeEventListener("popstate", onPop);
			window.removeEventListener(NAVIGATE, onNavigate);
		};
	}, []);
	return slug;
}

/** Props for a link that moves inside the page. ⌘-click still opens a new tab. */
export const linkTo = (url: string) => ({
	href: url,
	onClick: (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		if (!mayLeave()) return;
		window.history.pushState(null, "", url);
		window.dispatchEvent(new Event(NAVIGATE));
	},
});

/** ⌘S saves and ⌘⇧S syncs, from anywhere on the page. The browser's own save dialog never opens. */
export function useShortcuts({ save, sync }: { save?: () => void; sync: () => void }) {
	const latest = useRef({ save, sync });
	latest.current = { save, sync };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() !== "s" || !(e.metaKey || e.ctrlKey) || e.altKey) return;
			e.preventDefault();
			if (e.repeat) return;
			if (e.shiftKey) latest.current.sync();
			else latest.current.save?.();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);
}
