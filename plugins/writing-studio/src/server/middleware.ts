// The /__studio routes, as a connect handler for the Vite dev server.
// Only this layer writes files; agents only read.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";

import { drafterOptions, drafterPrompt, runTurn, type QueryFn } from "./agent.ts";
import {
	appendTurn,
	createSession,
	gardenFile,
	listBlogDrafts,
	listGarden,
	readSession,
	saveSdkSessionId,
	SLUG_RE,
	StudioError,
} from "./files.ts";
import type { AgentTurn } from "./types.ts";

export const PREFIX = "/__studio";
const MAX_BODY = 1024 * 1024;

export type Next = (err?: unknown) => void;
export type StudioHandler = (req: IncomingMessage, res: ServerResponse, next: Next) => void;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function sendJson(res: ServerResponse, status: number, body: unknown) {
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
	res.end(JSON.stringify(body));
}

/**
 * True unless the request carries an Origin other than the dev server's own.
 * Browsers send Origin on every cross-origin request and every POST; a
 * same-origin GET or curl may send none. Vite's host check runs before this,
 * which covers DNS rebinding.
 */
function sameOrigin(req: IncomingMessage): boolean {
	const origin = req.headers.origin;
	if (origin === undefined) return true;
	const scheme = (req.socket as { encrypted?: boolean }).encrypted ? "https" : "http";
	return origin === `${scheme}://${req.headers.host}`;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req as AsyncIterable<Buffer>) {
		size += chunk.length;
		if (size > MAX_BODY) throw new StudioError(413, "The request body is too large");
		chunks.push(chunk);
	}
	let body: unknown;
	try {
		body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	} catch {
		throw new StudioError(400, "The request body has to be JSON");
	}
	if (body === null || typeof body !== "object" || Array.isArray(body)) {
		throw new StudioError(400, "The request body has to be a JSON object");
	}
	return body as Record<string, unknown>;
}

function slugFrom(raw: string): string {
	let slug: string;
	try {
		slug = decodeURIComponent(raw);
	} catch {
		slug = raw;
	}
	if (!SLUG_RE.test(slug)) throw new StudioError(404, `No garden idea named "${slug}"`);
	return slug;
}

/**
 * Routes, all under /__studio:
 *   GET  /garden               garden ideas
 *   GET  /drafts               blog-drafts/ files
 *   POST /sessions {slug}      start a session (201; 404 unknown idea; 409 exists)
 *   GET  /sessions/:slug       { session, turns } (404 if none)
 *   POST /sessions/:slug/turn  {text} → server-sent events (409 while a turn runs)
 *   POST /sessions/:slug/stop  stop the running turn (200 either way)
 */
export function createStudioMiddleware({ root, query }: { root: string; query: QueryFn }): StudioHandler {
	/** One AbortController per session with a turn running. */
	const running = new Map<string, AbortController>();

	async function turn(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		const text = typeof body.text === "string" ? body.text.trim() : "";
		if (!text) throw new StudioError(400, "The message is empty");
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		if (running.has(slug)) throw new StudioError(409, "A turn is already running for this idea");

		const controller = new AbortController();
		running.set(slug, controller);
		let finished = false;
		const send = (event: string, data: object) => {
			if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
		};
		res.writeHead(200, {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache, no-transform",
			Connection: "keep-alive",
		});
		res.flushHeaders();
		// Closing the tab or the connection counts as Stop.
		res.on("close", () => {
			if (!finished) controller.abort();
		});

		try {
			await appendTurn(root, slug, { role: "user", text, at: new Date().toISOString() });
			const resume = view.session.agents?.drafter?.sdkSessionId;
			const gardenText = resume ? "" : await readFile(gardenFile(root, slug), "utf8");
			const result = await runTurn({
				prompt: drafterPrompt({ gardenText, message: text, resuming: Boolean(resume) }),
				options: drafterOptions({ root, resume, abortController: controller }),
				query,
				onDelta: (delta) => send("delta", { text: delta }),
				onReset: () => send("reset", {}),
			});
			// A saved session the CLI no longer has (transcripts expire, or a
			// first turn stopped before one was written) fails every resume, so
			// drop it: the next turn starts fresh with the garden file.
			if (resume && result.outcome === "error" && /No conversation found/i.test(result.error ?? "")) {
				await saveSdkSessionId(root, slug, undefined);
			} else if (result.sdkSessionId && result.sdkSessionId !== resume) {
				await saveSdkSessionId(root, slug, result.sdkSessionId);
			}
			const reply: AgentTurn = {
				role: "agent",
				agentId: "drafter",
				text: result.text,
				at: new Date().toISOString(),
				...(result.outcome === "stopped" ? { stopped: true as const } : {}),
				...(result.outcome === "error" ? { error: result.error ?? "Unknown error" } : {}),
			};
			await appendTurn(root, slug, reply);
			if (result.outcome === "error") send("error", { message: reply.error });
			else send(result.outcome, {});
		} catch (err) {
			if (!(err instanceof StudioError)) console.error("[writing-studio] turn failed:", err);
			send("error", { message: errorText(err) });
		} finally {
			running.delete(slug);
			finished = true;
			res.end();
		}
	}

	async function route(req: IncomingMessage, res: ServerResponse, path: string) {
		const method = req.method ?? "GET";
		if (method === "GET" && path === "/garden") return sendJson(res, 200, await listGarden(root));
		if (method === "GET" && path === "/drafts") return sendJson(res, 200, await listBlogDrafts(root));
		if (method === "POST" && path === "/sessions") {
			const body = await readJson(req);
			const slug = typeof body.slug === "string" ? body.slug : "";
			if (!SLUG_RE.test(slug)) throw new StudioError(404, `No garden idea named "${slug}"`);
			return sendJson(res, 201, await createSession(root, slug));
		}
		const m = /^\/sessions\/([^/]+)(?:\/(turn|stop))?$/.exec(path);
		if (m) {
			const slug = slugFrom(m[1]!);
			const action = m[2];
			if (method === "GET" && !action) {
				const view = await readSession(root, slug);
				if (!view) throw new StudioError(404, `"${slug}" has no session`);
				return sendJson(res, 200, view);
			}
			if (method === "POST" && action === "turn") return turn(req, res, slug);
			if (method === "POST" && action === "stop") {
				const controller = running.get(slug);
				controller?.abort();
				return sendJson(res, 200, { stopped: Boolean(controller) });
			}
		}
		throw new StudioError(404, "Not found");
	}

	return (req, res, next) => {
		const url = new URL(req.url ?? "/", "http://studio.invalid");
		if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) return next();
		if (!sameOrigin(req)) return sendJson(res, 403, { error: "Cross-origin requests aren't allowed" });
		route(req, res, url.pathname.slice(PREFIX.length)).catch((err: unknown) => {
			if (!(err instanceof StudioError)) console.error(`[writing-studio] ${req.method} ${url.pathname} failed:`, err);
			if (res.headersSent) {
				res.end();
				return;
			}
			const status = err instanceof StudioError ? err.status : 500;
			sendJson(res, status, { error: errorText(err) });
		});
	};
}
