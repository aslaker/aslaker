// Browser client for the /studio page's routes on the dev server.
import type { AgentId } from "../server/types.ts";
import type { AskRequest, CardEvent, CardsView } from "../shared/cards.ts";
import type { HistoryRow, VersionPair } from "../shared/history.ts";
import type { ThreadView, TurnEvent, TurnRequest } from "../shared/agents.ts";
import type { PendingEdits, PostRow, PostView, Step } from "../shared/post.ts";
import type { Suggestable, SuggestEvent } from "../shared/finish.ts";
import type { Preflight } from "../shared/preflight.ts";
import type { PublishProgress } from "../shared/publish.ts";
import type { PublishResult } from "../server/publish.ts";
import type { SaveResult, StudioState } from "../server/saver.ts";
import type { TagList } from "../server/tags.ts";

export class ApiError extends Error {
	status: number;
	/** "blocked", "disk-changed", "moved" or "busy" on a 409 from a write; "preflight" when a row fails; "half-saved" when only an accepted card's first commit was made. */
	code?: string;
	constructor(status: number, message: string, code?: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

async function request(path: string, init?: RequestInit): Promise<Response> {
	const res = await fetch(`/__studio${path}`, init);
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
		throw new ApiError(res.status, body?.error ?? `The dev server answered ${res.status}`, body?.code);
	}
	return res;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await request(path, init);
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

export const getThread = (slug: string) => call<ThreadView>(`${post(slug)}/thread`);
export const getVersion = (slug: string, n: number) => call<{ text: string }>(`${post(slug)}/versions/${n}`);
export const stopTurn = (slug: string, agent?: AgentId) => call<{ stopped: boolean }>(`${post(slug)}/stop`, send("POST", { agent }));
export const keepPartial = (slug: string, edits: PendingEdits) => call<SaveResult>(`${post(slug)}/keep-partial`, send("POST", edits));

/** Asks the agents. Resolves once the edits are committed and the message is stored; before that it throws, and nothing was sent. */
export async function startTurn(slug: string, edits: PendingEdits, ask: TurnRequest): Promise<AsyncGenerator<TurnEvent>> {
	const res = await request(`${post(slug)}/turn`, send("POST", { ...edits, ...ask }));
	return readEvents(res.body!);
}

export const getCards = (slug: string) => call<CardsView>(`${post(slug)}/cards`);
export const dismissCard = (slug: string, id: string) => call<void>(`${post(slug)}/cards/${id}/dismiss`, send("POST"));
/** `halfSaved`: the edits and the agent's text are in commits, and Adam's edit of it isn't. */
export async function acceptCard(slug: string, id: string, edits: PendingEdits, edited?: string): Promise<SaveResult | { halfSaved: string }> {
	try {
		return await call<SaveResult>(`${post(slug)}/cards/${id}/accept`, send("POST", { ...edits, edited }));
	} catch (err) {
		if (err instanceof ApiError && err.code === "half-saved") return { halfSaved: err.message };
		throw err;
	}
}
/** Asks one agent about selected text. As `startTurn`: when it throws, nothing was sent. */
export async function startAsk(slug: string, edits: PendingEdits, ask: AskRequest): Promise<AsyncGenerator<CardEvent>> {
	const res = await request(`${post(slug)}/ask`, send("POST", { ...edits, ...ask }));
	return readEvents(res.body!);
}

export const getHistory = (slug: string) => call<HistoryRow[]>(`${post(slug)}/history`);
/** Two commits' versions, or without `a` what commit `b` changed. */
export const getDiff = (slug: string, b: string, a?: string) => call<VersionPair>(`${post(slug)}/diff?${new URLSearchParams({ ...(a ? { a } : {}), b })}`);
export const restoreVersion = (slug: string, edits: PendingEdits, sha: string) => call<SaveResult>(`${post(slug)}/restore`, send("POST", { ...edits, sha }));

export const getTags = () => call<TagList>("/tags");
/** `fresh` asks every link again. */
export const getPreflight = (slug: string, fresh = false) => call<Preflight>(`${post(slug)}/preflight${fresh ? "?fresh=1" : ""}`);
/** Asks Clio for one field. As `startTurn`: when it throws, nothing was sent. */
export async function startSuggest(slug: string, edits: PendingEdits, field: Suggestable): Promise<AsyncGenerator<SuggestEvent>> {
	const res = await request(`${post(slug)}/suggest`, send("POST", { ...edits, field }));
	return readEvents(res.body!);
}
/** Aborting `signal` stops the upload on the server too. */
export const uploadImage = (slug: string, file: File, signal: AbortSignal) =>
	call<{ key: string }>(`/upload?${new URLSearchParams({ slug, name: file.name })}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file, signal });
export const publishPost = (slug: string, edits: PendingEdits) => call<PublishResult>(`${post(slug)}/publish`, send("POST", edits));
export const getPublishProgress = (slug: string) => call<PublishProgress>(`${post(slug)}/publish/progress`);

async function* readEvents<T extends TurnEvent | CardEvent | SuggestEvent>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	for (;;) {
		const { value, done } = await reader.read();
		if (done) return;
		text += decoder.decode(value, { stream: true });
		const blocks = text.split("\n\n");
		text = blocks.pop()!;
		for (const block of blocks) {
			// Not `.`, which stops at a U+2028 in the text.
			const m = /^event: ([^\n]+)\ndata: ([^\n]+)$/.exec(block);
			if (m) yield { type: m[1], data: JSON.parse(m[2]!) } as T;
		}
	}
}
