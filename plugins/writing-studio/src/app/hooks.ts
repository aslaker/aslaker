import { useCallback, useEffect, useState, type MouseEvent } from "react";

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

/** The open post, from `?post=<slug>`, so reload, Back and Forward work. Null is the list. */
export function useOpenPost(): string | null {
	const read = () => new URLSearchParams(window.location.search).get("post") || null;
	const [slug, setSlug] = useState(read);
	useEffect(() => {
		const update = () => setSlug(read());
		window.addEventListener("popstate", update);
		window.addEventListener(NAVIGATE, update);
		return () => {
			window.removeEventListener("popstate", update);
			window.removeEventListener(NAVIGATE, update);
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
		window.history.pushState(null, "", url);
		window.dispatchEvent(new Event(NAVIGATE));
	},
});
