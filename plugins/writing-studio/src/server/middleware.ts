// The /__studio routes, as a connect handler for the Vite dev server.
// Only this layer writes files; agents only read.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";

import { fallbackSummary, splitChangeNote, versionsOf } from "../shared/draft.ts";
import { agentOptions, agentPrompt, runTurn, type QueryFn, type TurnResult } from "./agent.ts";
import {
	appendTurn,
	createSession,
	firstDraftSlug,
	gardenFile,
	gardenTitle,
	linkGardenPost,
	listBlogDrafts,
	listGarden,
	pinVersion,
	readDevVar,
	readSession,
	SLUG_RE,
	StudioError,
	updateSession,
	writeFirstDraft,
} from "./files.ts";
import { emdashBody, handoffOptions, handoffPrompt, runHandOff, type Expected } from "./handoff.ts";
import { AGENT_IDS, type AgentId, type AgentTurn, type ReplyEvent, type Target, type TurnLine } from "./types.ts";

export const PREFIX = "/__studio";
const MAX_BODY = 1024 * 1024;
const LOCKED = "This idea is in EmDash. The session is a read-only record.";
const NO_TOKEN = "Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)";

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

function targetFrom(raw: unknown): Target {
	if (raw === undefined || raw === "all") return "all";
	if (typeof raw === "string" && (AGENT_IDS as readonly string[]).includes(raw)) return raw as AgentId;
	throw new StudioError(400, `Unknown target ${JSON.stringify(raw)}: send to "all" or one of ${AGENT_IDS.join(", ")}`);
}

/**
 * Commenter replies the Drafter hasn't seen: every finished one after the
 * message that started the Drafter's last finished turn. The panel runs in
 * parallel, so a comment from that same round may sit before the Drafter's
 * reply; a stopped or failed Drafter turn doesn't count as having seen them.
 * Each comment carries the version its author read: the latest finished
 * version when its round started (none: the idea).
 */
function unseenComments(turns: readonly TurnLine[]) {
	/** The newest message the Drafter got so far, and where its last finished turn started. */
	let toDrafter = -1;
	let start = 0;
	let versions = 0;
	let roundOn = 0;
	const on = new Map<number, number>();
	turns.forEach((t, i) => {
		if (t.role === "user") {
			roundOn = versions;
			if (t.target === undefined || t.target === "all" || t.target === "drafter") toDrafter = i;
		} else if (t.agentId === "drafter") {
			if (!t.stopped && t.error === undefined) {
				versions += 1;
				start = toDrafter + 1;
			}
		} else {
			on.set(i, roundOn);
		}
	});
	return turns.flatMap((t, i) =>
		i >= start && t.role === "agent" && t.agentId !== "drafter" && !t.stopped && t.error === undefined && t.text.trim()
			? [{ agentId: t.agentId, text: t.text, ...(on.get(i) ? { on: on.get(i) } : {}) }]
			: [],
	);
}

/** Who holds a session: a panel turn (Stop aborts it) or a hand-off. */
interface Slot {
	controller: AbortController;
	kind: "turn" | "handoff";
}

/**
 * Routes, all under /__studio:
 *   GET  /garden                     garden ideas
 *   GET  /drafts                     blog-drafts/ files
 *   POST /sessions {slug}            start a session (201; 404 unknown idea; 409 exists)
 *   GET  /sessions/:slug             { session, turns } (404 if none)
 *   POST /sessions/:slug/turn        {text, target?} → server-sent events (409 while busy or handed off)
 *   POST /sessions/:slug/stop        stop the running turn (200 either way)
 *   POST /sessions/:slug/pin         {version} → { session, turns } (404 unknown version; 409 handed off)
 *   POST /sessions/:slug/hand-off    create the EmDash draft → { session, turns } (409, 412, 502)
 */
export function createStudioMiddleware({ root, query }: { root: string; query: QueryFn }): StudioHandler {
	/** The session's running turn or hand-off, at most one each. */
	const running = new Map<string, Slot>();

	async function turn(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		const text = typeof body.text === "string" ? body.text.trim() : "";
		if (!text) throw new StudioError(400, "The message is empty");
		const target = targetFrom(body.target);
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		if (view.session.handoff) throw new StudioError(409, LOCKED);
		if (running.has(slug)) throw new StudioError(409, "A turn or hand-off is already running for this idea");

		const controller = new AbortController();
		running.set(slug, { controller, kind: "turn" });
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
			const addressed: AgentId[] = target === "all" ? [...AGENT_IDS] : [target];
			const resumes = Object.fromEntries(addressed.map((id) => [id, view.session.agents?.[id]?.sdkSessionId]));
			const gardenText = addressed.every((id) => resumes[id]) ? "" : await readFile(gardenFile(root, slug), "utf8");
			// Commenters see the latest version there is when they start.
			const latest = versionsOf(view.turns).at(-1);
			const panelComments = unseenComments(view.turns);
			await appendTurn(root, slug, { role: "user", text, at: new Date().toISOString(), target });

			const runOne = async (agentId: AgentId): Promise<[AgentId, TurnResult]> => {
				const resume = resumes[agentId];
				const result = await runTurn({
					prompt: agentPrompt({
						agentId,
						gardenText,
						message: text,
						resuming: Boolean(resume),
						target,
						latest,
						panelComments,
					}),
					options: agentOptions({ agentId, root, resume, abortController: controller }),
					query,
					onDelta: (delta) => send("delta", { agent: agentId, text: delta }),
					onReset: () => send("reset", { agent: agentId }),
				});
				let line: AgentTurn = {
					role: "agent",
					agentId,
					text: result.text,
					at: new Date().toISOString(),
					...(result.outcome === "stopped" ? { stopped: true as const } : {}),
					...(result.outcome === "error" ? { error: result.error ?? "Unknown error" } : {}),
					...(result.costUsd === undefined ? {} : { costUsd: result.costUsd }),
				};
				if (agentId === "drafter") {
					const { post, summary } = splitChangeNote(result.text);
					line = { ...line, text: post };
					if (result.outcome === "done") {
						// Numbered from the file as it is now, as the page will number it.
						const versions = versionsOf((await readSession(root, slug))?.turns ?? []);
						line = {
							...line,
							version: versions.length + 1,
							summary: summary ?? fallbackSummary(versions.at(-1)?.text, post),
						};
					}
				}
				await appendTurn(root, slug, line);
				const reply: ReplyEvent = {
					agent: agentId,
					outcome: result.outcome,
					...(line.error === undefined ? {} : { error: line.error }),
					...(line.version === undefined ? {} : { version: line.version, summary: line.summary }),
				};
				send("reply", reply);
				return [agentId, result];
			};
			const results = await Promise.all(addressed.map(runOne));

			await updateSession(root, slug, (session) => {
				const agents = { ...session.agents };
				for (const [agentId, result] of results) {
					const resume = resumes[agentId];
					const { sdkSessionId: _old, ...rest } = agents[agentId] ?? {};
					// A saved session the CLI no longer has (transcripts expire, or a
					// first turn stopped before one was written) fails every resume,
					// so drop it: that agent's next turn starts fresh with the garden file.
					if (resume && result.outcome === "error" && /No conversation found/i.test(result.error ?? "")) {
						agents[agentId] = rest;
					} else if (result.sdkSessionId && result.sdkSessionId !== resume) {
						agents[agentId] = { ...rest, sdkSessionId: result.sdkSessionId };
					}
				}
				return { ...session, agents };
			});
			send(controller.signal.aborted ? "stopped" : "done", {});
		} catch (err) {
			if (!(err instanceof StudioError)) console.error("[writing-studio] turn failed:", err);
			// Saving one reply failed: stop the agents still running, since the stream ends here.
			controller.abort();
			send("error", { message: errorText(err) });
		} finally {
			running.delete(slug);
			finished = true;
			res.end();
		}
	}

	async function pin(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		const version = body.version;
		if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
			throw new StudioError(400, "version has to be a version number, like 2");
		}
		if (running.get(slug)?.kind === "handoff") throw new StudioError(409, "The hand-off is running for this idea");
		sendJson(res, 200, await pinVersion(root, slug, version));
	}

	/**
	 * Hands the pinned version off: the hand-off agent creates the EmDash
	 * draft, then the middleware writes blog-drafts/<slug>.md once, locks the
	 * session and links the garden idea. Nothing is written when the agent
	 * fails, so a re-pin and retry hands off (and saves) the new version.
	 */
	async function handOff(req: IncomingMessage, res: ServerResponse, slug: string) {
		// The body carries nothing the hand-off needs.
		req.resume();
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		if (view.session.handoff) throw new StudioError(409, LOCKED);
		if (running.has(slug)) throw new StudioError(409, "Wait for the panel to finish before creating the EmDash draft");
		const pinnedVersion = view.session.pinned;
		if (!pinnedVersion) throw new StudioError(409, "Pin a version first");
		const pinned = versionsOf(view.turns).find((v) => v.version === pinnedVersion);
		if (!pinned) throw new StudioError(409, `The pinned v${pinnedVersion} isn't in the session. Pin another version.`);
		const garden = view.session.source?.garden ?? slug;
		let title: string | undefined;
		try {
			title = await gardenTitle(root, garden);
		} catch (err) {
			if (err instanceof StudioError) throw err;
			throw new StudioError(409, `Couldn't read the title in digital-garden/${garden}.md: ${errorText(err)}`);
		}
		if (!title) throw new StudioError(409, `digital-garden/${garden}.md has no title. Give the idea a title first.`);
		const postSlug = firstDraftSlug(title);
		if (!postSlug) throw new StudioError(409, `The title "${title}" has no letters or digits to make a slug from`);
		const token = await readDevVar(root, "EMDASH_TOKEN");
		if (!token) throw new StudioError(412, NO_TOKEN);
		// Checked again: the awaits above leave room for a turn to start.
		if (running.has(slug)) throw new StudioError(409, "Wait for the panel to finish before creating the EmDash draft");

		const controller = new AbortController();
		running.set(slug, { controller, kind: "handoff" });
		let finished = false;
		// A client that goes away stops the agent, so a hung agent or MCP server can't hold the slot.
		res.on("close", () => {
			if (!finished) controller.abort();
		});
		try {
			const expected: Expected = { title, slug: postSlug, body: emdashBody(pinned.text) };
			const result = await runHandOff({
				prompt: handoffPrompt(expected),
				options: handoffOptions({
					root,
					mcpUrl: `http://${req.headers.host}/_emdash/api/mcp`,
					token,
					expected,
					abortController: controller,
				}),
				query,
			});
			if (!result.ok) throw new StudioError(502, `EmDash didn't create the draft: ${result.error}`);
			// Only now that EmDash has this version, so the file always matches the post.
			const firstDraft = await writeFirstDraft(root, { slug: postSlug, title, garden, text: pinned.text });
			// The lock, written before the garden file, so a failed garden write
			// can never lead to a second post.
			const session = await updateSession(root, slug, (s) => ({
				...s,
				handoff: {
					postId: result.postId,
					slug: result.slug,
					...(result.status ? { status: result.status } : {}),
					at: new Date().toISOString(),
					firstDraft,
				},
			}));
			await linkGardenPost(root, garden, result.slug);
			sendJson(res, 200, { session, turns: view.turns });
		} finally {
			finished = true;
			running.delete(slug);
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
		const m = /^\/sessions\/([^/]+)(?:\/(turn|stop|pin|hand-off))?$/.exec(path);
		if (m) {
			const slug = slugFrom(m[1]!);
			const action = m[2];
			if (method === "GET" && !action) {
				const view = await readSession(root, slug);
				if (!view) throw new StudioError(404, `"${slug}" has no session`);
				return sendJson(res, 200, view);
			}
			if (method === "POST" && action === "turn") return turn(req, res, slug);
			if (method === "POST" && action === "pin") return pin(req, res, slug);
			if (method === "POST" && action === "hand-off") return handOff(req, res, slug);
			if (method === "POST" && action === "stop") {
				const slot = running.get(slug);
				const stopping = slot?.kind === "turn";
				if (stopping) slot.controller.abort();
				return sendJson(res, 200, { stopped: stopping });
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
			if (res.headersSent || res.destroyed) {
				res.end();
				return;
			}
			const status = err instanceof StudioError ? err.status : 500;
			sendJson(res, status, { error: errorText(err) });
		});
	};
}
