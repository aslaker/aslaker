// Browser client for the /studio page's routes on the dev server.
import type { PostRow, PostView } from "../shared/post.ts";

async function get<T>(path: string): Promise<T> {
	const res = await fetch(`/__studio${path}`);
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { error?: string } | null;
		throw new Error(body?.error ?? `The dev server answered ${res.status}`);
	}
	return (await res.json()) as T;
}

export const getPosts = () => get<PostRow[]>("/posts");
export const getPost = (slug: string) => get<PostView>(`/posts/${encodeURIComponent(slug)}`);
