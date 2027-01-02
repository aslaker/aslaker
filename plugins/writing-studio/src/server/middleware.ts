// The /__studio routes, as a connect handler for the Vite dev server.
// Only this layer writes files; agents only read.
import type { IncomingMessage, ServerResponse } from "node:http";

import { isAgent } from "../shared/agents.ts";
import { isStep, type PendingEdits } from "../shared/post.ts";
import type { Preflight } from "../shared/preflight.ts";
import type { QueryFn } from "./agent.ts";
import { createClaudeCheck, createClaudeRunner } from "./agents/claude.ts";
import { askFrom, createCards } from "./agents/cards.ts";
import { createCodexRunner, type CodexOptions } from "./agents/codex.ts";
import { createRunAgent, type Limits } from "./agents/run.ts";
import { createSlots } from "./agents/slots.ts";
import { createSuggest, fieldFrom } from "./agents/suggest.ts";
import { createTurns, requestFrom } from "./agents/turns.ts";
import { defaultRun, type Runner } from "./exec.ts";
import { StudioError } from "./files.ts";
import { createGitPort } from "./git.ts";
import { createLinkChecker, type Lookup } from "./links.ts";
import { listPosts, readHistory, readPost, readVersion, readVersions } from "./post-files.ts";
import { createPreflight } from "./preflight.ts";
import { createPublisher } from "./publish.ts";
import { createSaver, type Watcher } from "./saver.ts";
import { readTags } from "./tags.ts";
import { createUpload } from "./upload.ts";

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

function decoded(raw: string): string {
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

/** Server-sent events on `res`, for a job that opens them once it has checked the request. `closed` is the page going away. */
function streamOn(res: ServerResponse) {
	const closed = new AbortController();
	res.on("close", () => closed.abort());
	return {
		closed: closed.signal,
		open() {
			res.writeHead(200, {
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache, no-transform",
				Connection: "keep-alive",
			});
			res.flushHeaders();
			return ({ type, data }: { type: string; data: object }) => {
				if (!res.writableEnded && !res.destroyed) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
			};
		},
	};
}

/** The `{ base, files }` of a write. */
function editsFrom({ base, files }: Record<string, unknown>): PendingEdits {
	if (typeof base !== "string") throw new StudioError(400, "base has to be the contentHash the edits started from");
	if (files === null || typeof files !== "object" || Array.isArray(files) || Object.values(files).some((text) => typeof text !== "string")) {
		throw new StudioError(400, "files has to be an object of file names and their text");
	}
	return { base, files: files as PendingEdits["files"] };
}

/**
 * Routes, all under /__studio:
 *   GET  /posts                      PostRow[]: every folder in posts/, this worktree's post first
 *   GET  /posts/:slug                PostView (404 for an unknown folder)
 *   PUT  /posts/:slug/buffer {base, files}   keep unsaved edits, and start the 2 minutes to the idle commit (204)
 *   POST /posts/:slug/save {base, files}     human commit → SaveResult
 *   POST /posts/:slug/step {base, files, to} commit with the new step, then push → SaveResult
 *   GET  /posts/:slug/thread         ThreadView: the agents' rounds, and each one's setting or its error
 *   POST /posts/:slug/turn {base, files} plus {message, target}, {retry: {round, agent}} or {opening: true}
 *                                    commit the edits as human, then ask the agents → server-sent events, see TurnEvent
 *   POST /posts/:slug/stop {agent?}  stop one agent, or all of them → { stopped }
 *   POST /posts/:slug/keep-partial {base, files}  commit the draft Adam stopped → SaveResult
 *   GET  /posts/:slug/versions/:n    { version, text }: post.md's text in Drafter version n
 *        Those that write: 403 for another post, 409 with `code` "blocked" (git), "disk-changed" or "moved" (stale base).
 *        409 "busy" while an agent replies, for a turn, keep-partial, step, ask, accept, restore, suggest or publish
 *   GET  /posts/:slug/cards          CardsView: the suggestion cards in Revise
 *   POST /posts/:slug/ask {base, files} plus {agent, from, text} or {retry: <card id>}
 *                                    commit the edits as human, then ask about the selection → server-sent events, see CardEvent
 *   POST /posts/:slug/cards/:id/accept {base, files, edited?}   the agent's text as its commit, then Adam's edit of it as his → SaveResult.
 *                                    500 "half-saved": the first commit was made and the second wasn't
 *   POST /posts/:slug/cards/:id/dismiss   drop a card (204)
 *   GET  /tags                       TagList: src/data/tags.json, or null tags when there's none
 *   POST /posts/:slug/suggest {base, files, field}   commit the edits as human, then ask Clio for one field in Finish → server-sent events, see SuggestEvent
 *   GET  /posts/:slug/preflight[?fresh=1]   Preflight of the post on disk, links included. fresh: ask every link again
 *   POST /upload?slug=&name=         an image as the raw body → { key } in the media bucket. Closing the connection stops it
 *   POST /posts/:slug/publish {base, files}   commit, push and mark the PR ready, or what's left of that → PublishResult.
 *                                    409 "preflight": a row fails, and nothing was committed
 *   GET  /posts/:slug/publish/progress   PublishProgress
 *   GET  /posts/:slug/history        HistoryRow[], newest first
 *   GET  /posts/:slug/diff?a&b       VersionPair, the older side first; without a, what commit b changed
 *   POST /posts/:slug/restore {base, files, sha}  that version as a new human commit → SaveResult
 *   GET  /state                      StudioState: git and the save badge
 *   GET  /events                     server-sent events, one stream for each tab: see StudioEvent
 *   POST /sync                       push → StudioState
 *   POST /retry                      push or open the PR again, if that failed → StudioState
 */
export function createStudioMiddleware({
	root,
	query,
	fetch: fetchFn,
	lookup,
	run = defaultRun,
	watcher,
	idleMs,
	limits,
	codex,
}: {
	root: string;
	query: QueryFn;
	/** Asks the links in a post; tests stub it. */
	fetch?: typeof fetch;
	/** Looks a link's host up; tests stub it. */
	lookup?: Lookup;
	/** Runs git, gh and wrangler; tests stub it. */
	run?: Runner;
	/** Vite's file watcher, which sees posts change outside the studio. */
	watcher?: Watcher;
	/** How long edits stay unchanged before the idle commit; tests shorten it. */
	idleMs?: number;
	/** How long a /studio agent's reply may take; tests shorten it. */
	limits?: Limits;
	/** What the Codex runner stands on; tests stub it. */
	codex?: Omit<CodexOptions, "root">;
}): StudioHandler {
	const git = createGitPort(root, run);
	const slots = createSlots();
	const saver = createSaver({ root, git, slots, watcher, idleMs });
	const claude = createClaudeCheck(root, query as unknown as Parameters<typeof createClaudeCheck>[1]);
	const runAgent = createRunAgent({ root, claude, runners: { claude: createClaudeRunner({ root, query, info: claude }), codex: createCodexRunner({ root, ...codex }) }, limits });
	const turns = createTurns({ root, git, saver, slots, runAgent });
	const cards = createCards({ root, git, saver, slots, runAgent });
	const suggest = createSuggest({ root, git, saver, slots, runAgent });
	const preflight = createPreflight({ root, links: createLinkChecker({ fetch: fetchFn, lookup }) });
	const publisher = createPublisher({ root, git, saver, slots, preflight });
	const upload = createUpload({ root, run, git });
	async function events(res: ServerResponse) {
		res.writeHead(200, {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache, no-transform",
			Connection: "keep-alive",
		});
		res.write(": open\n\n");
		const stop = saver.subscribe(({ type, data }) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
		// Keeps a quiet stream from being closed as idle.
		const beat = setInterval(() => res.write(": beat\n\n"), 25_000);
		beat.unref();
		res.on("close", () => {
			clearInterval(beat);
			stop();
		});
	}

	async function write(req: IncomingMessage, res: ServerResponse, slug: string, action: string) {
		const body = await readJson(req);
		const edits = editsFrom(body);
		if (action === "buffer") {
			await saver.buffer(slug, edits);
			res.writeHead(204).end();
			return;
		}
		if (action === "save") return sendJson(res, 200, await saver.save(slug, edits));
		if (typeof body.to !== "string" || !isStep(body.to)) throw new StudioError(400, "to has to be a step, like \"shape\"");
		const { to } = body;
		const step = async () => {
			if (to === "publish") {
				const view = await readPost(root, slug, git);
				// Before the git queue: links can take a while. A post that isn't in Finish, or changed on disk, is the saver's to refuse.
				if (view.step === "finish" && !view.readOnly && edits.base === view.contentHash) await preflight.assertPasses(slug, { ...view.files, ...edits.files });
			}
			return saver.step(slug, edits, to);
		};
		sendJson(res, 200, await turns.step(slug, step));
	}

	/** The routes of the /studio agents that take a body. */
	async function agents(req: IncomingMessage, res: ServerResponse, slug: string, action: string) {
		const body = await readJson(req);
		if (action === "stop") {
			if (body.agent !== undefined && !isAgent(body.agent)) throw new StudioError(400, "agent has to be one of the four agents");
			return sendJson(res, 200, await turns.stop(slug, body.agent));
		}
		const edits = editsFrom(body);
		if (action === "keep-partial") return sendJson(res, 200, await turns.keepPartial(slug, edits));
		if (action === "suggest") await suggest(slug, edits, fieldFrom(body), streamOn(res));
		else if (action === "ask") await cards.ask(slug, edits, askFrom(body), streamOn(res));
		else await turns.run(slug, edits, requestFrom(body), streamOn(res));
		res.end();
	}

	async function acceptCard(req: IncomingMessage, res: ServerResponse, slug: string, id: string) {
		const body = await readJson(req);
		const { edited } = body;
		if (edited !== undefined && typeof edited !== "string") throw new StudioError(400, "edited has to be text");
		sendJson(res, 200, await cards.accept(slug, id, editsFrom(body), edited));
	}

	async function restore(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		if (typeof body.sha !== "string") throw new StudioError(400, "sha has to be the commit to restore");
		sendJson(res, 200, await cards.restore(slug, editsFrom(body), body.sha));
	}

	async function uploadImage(req: IncomingMessage, res: ServerResponse, search: URLSearchParams) {
		const gone = new AbortController();
		res.on("close", () => gone.abort());
		const { key } = await upload({ slug: search.get("slug") ?? "", name: search.get("name") ?? "", body: req as AsyncIterable<Buffer>, signal: gone.signal });
		sendJson(res, 200, { key });
	}

	async function readPreflight(slug: string, fresh: boolean): Promise<Preflight> {
		const { contentHash, files } = await readPost(root, slug, git);
		return { contentHash, rows: await preflight.rows(slug, files, { fresh }) };
	}

	async function route(req: IncomingMessage, res: ServerResponse, path: string, search: URLSearchParams) {
		const method = req.method ?? "GET";
		if (method === "GET" && path === "/state") return sendJson(res, 200, await saver.state({ lookUp: true }));
		if (method === "GET" && path === "/events") return events(res);
		if (method === "POST" && (path === "/sync" || path === "/retry")) {
			req.resume();
			return sendJson(res, 200, await (path === "/sync" ? saver.sync() : saver.retry()));
		}
		const w = /^\/posts\/([^/]+)\/(buffer|save|step)$/.exec(path);
		if (w && method === (w[2] === "buffer" ? "PUT" : "POST")) return write(req, res, decoded(w[1]!), w[2]!);
		const a = /^\/posts\/([^/]+)\/(turn|ask|suggest|stop|keep-partial)$/.exec(path);
		if (a && method === "POST") return agents(req, res, decoded(a[1]!), a[2]!);
		const c = /^\/posts\/([^/]+)\/cards\/([\w-]+)\/(accept|dismiss)$/.exec(path);
		if (c && method === "POST") {
			if (c[3] === "accept") return acceptCard(req, res, decoded(c[1]!), c[2]!);
			req.resume();
			await cards.dismiss(decoded(c[1]!), c[2]!);
			res.writeHead(204).end();
			return;
		}
		if (method === "GET" && path === "/tags") return sendJson(res, 200, await readTags(root));
		if (method === "POST" && path === "/upload") return uploadImage(req, res, search);
		const f = /^\/posts\/([^/]+)\/(preflight|publish|publish\/progress)$/.exec(path);
		if (f && method === (f[2] === "publish" ? "POST" : "GET")) {
			const slug = decoded(f[1]!);
			if (f[2] === "publish") return sendJson(res, 200, await publisher.publish(slug, editsFrom(await readJson(req))));
			return sendJson(res, 200, f[2] === "preflight" ? await readPreflight(slug, search.has("fresh")) : await publisher.progress(slug));
		}
		const h = /^\/posts\/([^/]+)\/(cards|history|diff|restore)$/.exec(path);
		if (h) {
			const slug = decoded(h[1]!);
			if (method === "POST" && h[2] === "restore") return restore(req, res, slug);
			if (method === "GET" && h[2] === "cards") return sendJson(res, 200, await cards.view(slug));
			if (method === "GET" && h[2] === "history") return sendJson(res, 200, await readHistory(root, slug, git));
			if (method === "GET" && h[2] === "diff") {
				const b = search.get("b");
				if (!b) throw new StudioError(400, "b has to be a commit of the post");
				return sendJson(res, 200, await readVersions(root, slug, { a: search.get("a") ?? undefined, b }, git));
			}
		}
		const t = /^\/posts\/([^/]+)\/thread$/.exec(path);
		if (t && method === "GET") return sendJson(res, 200, await turns.view(decoded(t[1]!)));
		const v = /^\/posts\/([^/]+)\/versions\/(\d{1,6})$/.exec(path);
		if (v && method === "GET") return sendJson(res, 200, await readVersion(root, decoded(v[1]!), Number(v[2]), git));
		if (method === "GET" && path === "/posts") return sendJson(res, 200, await listPosts(root, git));
		const p = /^\/posts\/([^/]+)$/.exec(path);
		if (method === "GET" && p) return sendJson(res, 200, await readPost(root, decoded(p[1]!), git));
		throw new StudioError(404, "Not found");
	}

	return (req, res, next) => {
		const url = new URL(req.url ?? "/", "http://studio.invalid");
		if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) return next();
		if (!sameOrigin(req)) return sendJson(res, 403, { error: "Cross-origin requests aren't allowed" });
		route(req, res, url.pathname.slice(PREFIX.length), url.searchParams).catch((err: unknown) => {
			if (!(err instanceof StudioError)) console.error(`[writing-studio] ${req.method} ${url.pathname} failed:`, err);
			if (res.headersSent || res.destroyed) {
				res.end();
				return;
			}
			const status = err instanceof StudioError ? err.status : 500;
			sendJson(res, status, { error: errorText(err), ...(err instanceof StudioError && err.code ? { code: err.code } : {}) });
		});
	};
}
