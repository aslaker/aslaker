// The Drafts tab's EmDash list: the target's draft posts, read by the
// middleware over EmDash's REST API with the target's token, so the browser
// never needs the token. A plain read, like the hand-off's lookup: it needs
// only content:read and never changes anything.
import type { EmDashTarget } from "./target.ts";
import type { EmDashDraft } from "./types.ts";

const LIST_TIMEOUT_MS = 15_000;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The editor page of post `id` at the target: absolute for production, relative for local. */
export const editorHref = (target: Pick<EmDashTarget, "kind" | "origin">, id: string) =>
	`${target.kind === "production" ? target.origin : ""}/_emdash/admin/content/posts/${encodeURIComponent(id)}`;

/**
 * The target's draft posts: one GET of `posts` with `status=draft`. Throws
 * on a status that isn't 2xx, a network error or an answer it can't read;
 * no error message carries the token.
 */
export async function listEmDashDrafts({
	target,
	fetch: fetchFn,
	signal,
}: {
	target: EmDashTarget;
	fetch: typeof fetch;
	signal?: AbortSignal;
}): Promise<EmDashDraft[]> {
	const timeout = AbortSignal.timeout(LIST_TIMEOUT_MS);
	const res = await fetchFn(`${target.origin}/_emdash/api/content/posts?status=draft`, {
		method: "GET",
		headers: { Authorization: `Bearer ${target.token}`, Accept: "application/json" },
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`EmDash answered ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`);
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error(`EmDash answered with something other than JSON: ${text.slice(0, 200)}`);
	}
	const items = isObject(body) && isObject(body.data) ? body.data.items : undefined;
	if (!Array.isArray(items)) throw new Error("EmDash's answer had no list of posts");
	return items.flatMap((item): EmDashDraft[] => {
		if (!isObject(item) || typeof item.id !== "string" || !item.id) return [];
		// A token without content:read_drafts gets published posts instead: show only drafts.
		if (item.status !== "draft") return [];
		const slug = typeof item.slug === "string" && item.slug ? item.slug : undefined;
		const data = isObject(item.data) ? item.data : {};
		const title = (typeof data.title === "string" && data.title) || slug || "Untitled";
		return [
			{
				id: item.id,
				...(slug ? { slug } : {}),
				title,
				...(typeof item.updatedAt === "string" ? { updatedAt: item.updatedAt } : {}),
				href: editorHref(target, item.id),
			},
		];
	});
}
