// The /studio page: the post list, or one post when the URL has ?post=<slug>.
import { useOpenPost } from "./hooks.ts";
import { PostList } from "./PostList.tsx";
import { Workspace } from "./Workspace.tsx";

export function StudioApp() {
	const slug = useOpenPost();
	return <div className="ws-app">{slug === null ? <PostList /> : <Workspace key={slug} slug={slug} />}</div>;
}
