// Browser client for the /studio page's routes on the dev server.
import type { PendingEdits, PostRow, PostView, Step } from "../shared/post.ts";
import type { SaveResult, StudioState } from "../server/saver.ts";

export class ApiError extends Error {
	status: number;
	/** "blocked", "disk-changed" or "moved" on a 409 from a write. */
	code?: string;
	constructor(status: number, message: string, code?: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`/__studio${path}`, init);
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
		throw new ApiError(res.status, body?.error ?? `The dev server answered ${res.status}`, body?.code);
	}
	return (res.status === 204 ? undefined : await res.json()) as T;
}

const send = (method: string, body: object = {}, extra: RequestInit = {}): RequestInit => ({
	method,
	headers: { "Content-Type": "application/json" },
	body: JSON.stringify(body),
	...extra,
});
const post = (slug: string) => `/posts/${encodeURIComponent(slug)}`;

export const getPosts = () => call<PostRow[]>("/posts");
export const getPost = (slug: string) => call<PostView>(post(slug));
export const getState = () => call<StudioState>("/state");
export const sync = () => call<StudioState>("/sync", send("POST"));
export const retry = () => call<StudioState>("/retry", send("POST"));
export const savePost = (slug: string, edits: PendingEdits) => call<SaveResult>(`${post(slug)}/save`, send("POST", edits));
export const moveStep = (slug: string, edits: PendingEdits, to: Step) => call<SaveResult>(`${post(slug)}/step`, send("POST", { ...edits, to }));
/** `leaving` lets the request outlive the page. */
export const bufferPost = (slug: string, edits: PendingEdits, { leaving = false } = {}) =>
	call<void>(`${post(slug)}/buffer`, send("PUT", edits, leaving ? { keepalive: true } : {}));
