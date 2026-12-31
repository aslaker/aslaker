// The /studio page: the post list, or one post when the URL has ?post=<slug>.
import { useEffect } from "react";

import { GitProvider } from "./git.tsx";
import { useOpenPost } from "./hooks.ts";
import { PostList } from "./PostList.tsx";
import { Workspace } from "./Workspace.tsx";

/** The part of Vite's full reload message this reads. */
export interface ReloadMessage {
	path?: string;
	triggeredBy?: string;
}

/**
 * Turns off the reload that Astro sends every page when a post changes. The
 * studio's own save causes one, and a reload would drop what's typed and
 * undone (REQ-30). Vite only reloads for an `.html` path that is this page. A
 * reload for changed code names its file, and still happens.
 */
export function ignoreContentReload(message: ReloadMessage) {
	if (message.path === "*" && !message.triggeredBy) message.path = "/__studio/content.html";
}

export function StudioApp() {
	const slug = useOpenPost();
	useEffect(() => {
		import.meta.hot?.on("vite:beforeFullReload", ignoreContentReload);
		return () => import.meta.hot?.off("vite:beforeFullReload", ignoreContentReload);
	}, []);
	return (
		<div className="ws-app">
			<GitProvider>{slug === null ? <PostList /> : <Workspace key={slug} slug={slug} />}</GitProvider>
		</div>
	);
}
