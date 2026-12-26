// Browser client for the dev-only /__studio middleware. Every EmDash read
// goes through it, to the target EmDash, so the browser never holds a token.
import type {
	AgentId,
	DraftFile,
	DraftItem,
	EmDashDrafts,
	GardenEntry,
	HandoffProgress,
	ReplyEvent,
	SessionView,
	ShapeResult,
	ShapingFields,
	Target,
	TargetInfo,
	TurnEnd,
} from "../server/types.ts";

const BASE = "/__studio";

/** A /__studio request that failed, with the server's message. */
export class StudioApiError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { "Content-Type": "application/json", ...init?.headers },
	});
	if (!res.ok) throw await apiError(res);
	return (await res.json()) as T;
}

async function apiError(res: Response) {
	const body = (await res.json().catch(() => null)) as { error?: string } | null;
	return new StudioApiError(res.status, body?.error ?? `The studio answered ${res.status}`);
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const sessionPath = (slug: string) => `/sessions/${encodeURIComponent(slug)}`;

export const getGarden = () => request<GardenEntry[]>("/garden");

export const getDrafts = () => request<DraftFile[]>("/drafts");

/** The idea's session, or null when it has none. */
export async function getSession(slug: string): Promise<SessionView | null> {
	try {
		return await request<SessionView>(sessionPath(slug));
	} catch (err) {
		if (err instanceof StudioApiError && err.status === 404) return null;
		throw err;
	}
}

/** Starts the idea's session: shaping, or drafting by default. Throws StudioApiError (409 if it exists). */
export const startSession = (slug: string, phase?: "shaping" | "drafting") =>
	request<SessionView>("/sessions", post(phase ? { slug, phase } : { slug }));

/** The garden file's text, read fresh. */
export const getGardenFile = async (slug: string) =>
	(await request<{ slug: string; text: string }>(`/garden/${encodeURIComponent(slug)}`)).text;

/**
 * Writes the card to the garden file. `preview` is the text the page showed;
 * a 409 means the file or session changed since. Throws StudioApiError.
 */
export const writeShape = (
	slug: string,
	body: ShapingFields & { notes: boolean; preview: string },
) => request<ShapeResult>(`${sessionPath(slug)}/shape`, post(body));

/** Moves a shaping session on to drafting. Throws StudioApiError. */
export const beginDrafting = (slug: string) => request<SessionView>(`${sessionPath(slug)}/draft`, post({}));

export const stopTurn = (slug: string) =>
	request<{ stopped: boolean }>(`${sessionPath(slug)}/stop`, post({}));

/** Pins a Drafter version (re-pinning replaces it). Throws StudioApiError. */
export const pinVersion = (slug: string, version: number) =>
	request<SessionView>(`${sessionPath(slug)}/pin`, post({ version }));

/**
 * Creates the EmDash draft from the pinned version and locks the session.
 * Throws StudioApiError with the server's reason (409, 412, 502).
 */
export const handOff = (slug: string) => request<SessionView>(`${sessionPath(slug)}/hand-off`, post({}));

/**
 * Runs the first-draft PR step again after it failed. Answers the session
 * with the new `handoff.pr`; throws StudioApiError (409 not handed off or busy).
 */
export const retryPr = (slug: string) => request<SessionView>(`${sessionPath(slug)}/pr`, post({}));

/** The running hand-off's or PR retry's steps; `{ steps: [] }` when none runs. */
export const getProgress = (slug: string) => request<HandoffProgress>(`${sessionPath(slug)}/progress`);

/** The EmDash the studio targets, or why none is set up. Never a token. */
export const getTarget = () => request<TargetInfo>("/target");

/**
 * The target EmDash's draft posts, for the Drafts tab, each linking to its
 * editor. Throws StudioApiError (412 not set up, 502 EmDash failed) with
 * the server's message.
 */
export async function getEmDashDrafts(): Promise<DraftItem[]> {
	const { drafts } = await request<EmDashDrafts>("/emdash-drafts");
	return drafts.map((d) => ({
		key: `emdash:${d.id}`,
		title: d.title,
		where: "emdash",
		...(d.updatedAt ? { date: d.updatedAt.slice(0, 10) } : {}),
		href: d.href,
	}));
}

export interface TurnHandlers {
	onDelta: (agent: AgentId, text: string) => void;
	/** The agent started a new message: drop what streamed so far. */
	onReset: (agent: AgentId) => void;
	/** The agent's reply ended and was saved. */
	onReply?: (reply: ReplyEvent) => void;
}

/**
 * Sends a message to the whole panel or one agent (while shaping: to Clio
 * and the Skeptic or one of them, with the card) and reads the replies'
 * server-sent events. Resolves with how the turn ended; never throws. An
 * agent's failure is its reply; `error` means the message didn't go through.
 */
export async function sendTurn(
	slug: string,
	text: string,
	target: Target,
	handlers: TurnHandlers,
	extra?: { card?: ShapingFields },
): Promise<TurnEnd> {
	let res: Response;
	try {
		res = await fetch(`${BASE}${sessionPath(slug)}/turn`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ text, target, ...(extra?.card ? { card: extra.card } : {}) }),
		});
		if (!res.ok || !res.body) throw await apiError(res);
	} catch (err) {
		return { type: "error", message: err instanceof Error ? err.message : String(err) };
	}

	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = "";
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += value;
			let end;
			while ((end = buffer.indexOf("\n\n")) !== -1) {
				const block = buffer.slice(0, end);
				buffer = buffer.slice(end + 2);
				const event = /^event: (.*)$/m.exec(block)?.[1];
				const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "{}") as Partial<ReplyEvent> & {
					text?: string;
					message?: string;
				};
				if (event === "delta" && data.agent) handlers.onDelta(data.agent, data.text ?? "");
				else if (event === "reset" && data.agent) handlers.onReset(data.agent);
				else if (event === "reply" && data.agent) handlers.onReply?.(data as ReplyEvent);
				else if (event === "done" || event === "stopped") return { type: event };
				else if (event === "error") return { type: "error", message: data.message ?? "The panel failed" };
			}
		}
	} catch (err) {
		return { type: "error", message: err instanceof Error ? err.message : String(err) };
	} finally {
		reader.cancel().catch(() => {});
	}
	return { type: "error", message: "The connection closed before the reply finished" };
}
