// The /__studio routes, as a connect handler for the Vite dev server.
// Only this layer writes files; agents only read.
import type { IncomingMessage, ServerResponse } from "node:http";

import { isAgent } from "../shared/agents.ts";
import { fallbackSummary, splitChangeNote, versionsOf } from "../shared/draft.ts";
import {
	cleanField,
	field,
	localDate,
	parseFrontMatter,
	shapeGardenFile,
	shapingNotes,
	splitProposal,
	type ShapedFile,
} from "../shared/garden.ts";
import { isStep, type PendingEdits } from "../shared/post.ts";
import { agentOptions, agentPrompt, runTurn, shapingPrompt, type QueryFn, type TurnResult } from "./agent.ts";
import { createClaudeCheck, createClaudeRunner } from "./agents/claude.ts";
import { askFrom, createCards } from "./agents/cards.ts";
import { codexRunner } from "./agents/codex.ts";
import { createRunAgent, type Limits } from "./agents/run.ts";
import { createSlots } from "./agents/slots.ts";
import { createTurns, requestFrom } from "./agents/turns.ts";
import {
	appendTurn,
	createSession,
	firstDraftSlug,
	gardenTitle,
	linkGardenPost,
	listBlogDrafts,
	listGarden,
	pinVersion,
	readDevVar,
	readGardenFile,
	readGardenItem,
	readSession,
	SLUG_RE,
	StudioError,
	updateSession,
	writeFirstDraft,
	writeGardenFile,
} from "./files.ts";
import {
	emdashBase,
	emdashBody,
	handoffOptions,
	handoffPrompt,
	isHandOffDraft,
	lookupPost,
	mcpUrlOf,
	runHandOff,
	type Expected,
	type Lookup,
} from "./handoff.ts";
import { createGitPort } from "./git.ts";
import { listPosts, readHistory, readPost, readVersion, readVersions } from "./post-files.ts";
import { defaultRun, openDraftPr, type PrStepId, type Runner } from "./pr.ts";
import { createSaver, type Watcher } from "./saver.ts";
import {
	AGENT_IDS,
	FIELDS,
	SHAPER_IDS,
	type AgentId,
	type AgentTurn,
	type Handoff,
	type HandoffPr,
	type HandoffStep,
	type HandoffStepId,
	type HandoffStepState,
	HANDOFF_STEPS,
	PR_STEPS,
	STEP_LABELS,
	type ReplyEvent,
	type ShapeResult,
	type ShaperId,
	type ShapingFields,
	type Target,
	type TurnLine,
	type UserTurn,
} from "./types.ts";

export const PREFIX = "/__studio";
const MAX_BODY = 1024 * 1024;
const LOCKED = "This idea is in EmDash. The session is a read-only record.";
const NO_TOKEN = "Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)";
const BAD_URL =
	"EMDASH_URL in .dev.vars has to be an http(s) origin with no path, like https://adamslaker.dev. Fix it, or remove it to use this dev server's EmDash.";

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

function slugFrom(raw: string): string {
	const slug = decoded(raw);
	if (!SLUG_RE.test(slug)) throw new StudioError(404, `No garden idea named "${slug}"`);
	return slug;
}

function targetFrom(raw: unknown): Target {
	if (raw === undefined || raw === "all") return "all";
	if (typeof raw === "string" && (AGENT_IDS as readonly string[]).includes(raw)) return raw as AgentId;
	throw new StudioError(400, `Unknown target ${JSON.stringify(raw)}: send to "all" or one of ${AGENT_IDS.join(", ")}`);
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

const isShaper = (id: Target): id is ShaperId => (SHAPER_IDS as readonly string[]).includes(id);

/** The card fields a shaping turn's body gives. 400 when `card` isn't an object of strings. */
function cardFrom(raw: unknown): Partial<ShapingFields> {
	if (raw === undefined) return {};
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
		throw new StudioError(400, "card has to be an object with title, point and audience");
	}
	const card: Partial<ShapingFields> = {};
	for (const f of FIELDS) {
		const v = (raw as Record<string, unknown>)[f];
		if (v === undefined) continue;
		if (typeof v !== "string") throw new StudioError(400, `card.${f} has to be text`);
		card[f] = v;
	}
	return card;
}

/** The card the shapers see: Adam's values where the page sent them, else the garden file's. */
function fullCard(given: Partial<ShapingFields>, gardenText: string): ShapingFields {
	const fromFile = (f: (typeof FIELDS)[number]) => {
		try {
			return field(parseFrontMatter(gardenText).data, f) ?? "";
		} catch {
			// A garden file that doesn't read gives no defaults; the shapers still see its text.
			return "";
		}
	};
	return Object.fromEntries(FIELDS.map((f) => [f, cleanField(given[f] ?? fromFile(f))])) as ShapingFields;
}

/** Drafting ignores shaping lines: they're Clio's and the Skeptic's talk before the draft. */
const draftingTurns = (turns: readonly TurnLine[]) => turns.filter((t) => !t.shaping);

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

/** Who holds a session: a turn (Stop aborts it), a hand-off, a shaping write or a PR retry. */
interface Slot {
	controller: AbortController;
	kind: "turn" | "handoff" | "shape" | "pr";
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
 *        409 "busy" while an agent replies, for a turn, keep-partial, step, ask, accept or restore
 *   GET  /posts/:slug/cards          CardsView: the suggestion cards in Revise
 *   POST /posts/:slug/ask {base, files} plus {agent, from, text} or {retry: <card id>}
 *                                    commit the edits as human, then ask about the selection → server-sent events, see CardEvent
 *   POST /posts/:slug/cards/:id/accept {base, files, edited?}   the agent's text as its commit, then Adam's edit of it as his → SaveResult.
 *                                    500 "half-saved": the first commit was made and the second wasn't
 *   POST /posts/:slug/cards/:id/dismiss   drop a card (204)
 *   GET  /posts/:slug/history        HistoryRow[], newest first
 *   GET  /posts/:slug/diff?a&b       VersionPair, the older side first; without a, what commit b changed
 *   POST /posts/:slug/restore {base, files, sha}  that version as a new human commit → SaveResult
 *   GET  /state                      StudioState: git and the save badge
 *   GET  /events                     server-sent events, one stream for each tab: see StudioEvent
 *   POST /sync                       push → StudioState
 *   POST /retry                      push or open the PR again, if that failed → StudioState
 *   GET  /garden                     garden ideas
 *   GET  /garden/:slug               { slug, text }: the garden file (404 if none)
 *   GET  /drafts                     blog-drafts/ files
 *   POST /sessions {slug, phase?}    start a session, "shaping" or drafting (201; 404 unknown idea; 409 exists)
 *   GET  /sessions/:slug             { session, turns } (404 if none)
 *   POST /sessions/:slug/turn        {text, target?, card?} → server-sent events (409 while busy or handed off)
 *   POST /sessions/:slug/stop        stop the running turn (200 either way)
 *   POST /sessions/:slug/pin         {version} → { session, turns } (404 unknown version; 409 handed off)
 *   POST /sessions/:slug/hand-off    create the EmDash draft and open the first-draft PR → { session, turns } (409, 412, 502)
 *   POST /sessions/:slug/pr          open the first-draft PR again → { session, turns } (409 not handed off or busy)
 *   GET  /sessions/:slug/progress    the running hand-off's or PR retry's steps → { steps } ([] when idle)
 *   POST /sessions/:slug/shape       {title, point, audience, notes, preview} → ShapeResult (409 not shaping, busy or stale)
 *   POST /sessions/:slug/draft       shaping → drafting → { session, turns } (409 drafting already or busy)
 */
export function createStudioMiddleware({
	root,
	query,
	fetch: fetchFn = (input, init) => globalThis.fetch(input, init),
	run = defaultRun,
	watcher,
	idleMs,
	limits,
}: {
	root: string;
	query: QueryFn;
	/** For the hand-off's slug lookup; tests stub it. */
	fetch?: typeof fetch;
	/** Runs git and gh; tests stub it. */
	run?: Runner;
	/** Vite's file watcher, which sees posts change outside the studio. */
	watcher?: Watcher;
	/** How long edits stay unchanged before the idle commit; tests shorten it. */
	idleMs?: number;
	/** How long a /studio agent's reply may take; tests shorten it. */
	limits?: Limits;
}): StudioHandler {
	const git = createGitPort(root, run);
	const saver = createSaver({ root, git, watcher, idleMs });
	const claude = createClaudeCheck(root, query as unknown as Parameters<typeof createClaudeCheck>[1]);
	const slots = createSlots();
	const runAgent = createRunAgent({ root, claude, runners: { claude: createClaudeRunner({ root, query, info: claude }), codex: codexRunner }, limits });
	const turns = createTurns({ root, git, saver, slots, runAgent });
	const cards = createCards({ root, git, saver, slots, runAgent });
	/** The session's running turn or hand-off, at most one each. */
	const running = new Map<string, Slot>();
	/** The steps of each running hand-off or PR retry; cleared with its slot. */
	const progress = new Map<string, HandoffStep[]>();

	const startProgress = (slug: string, ids: readonly HandoffStepId[]) =>
		progress.set(
			slug,
			ids.map((id) => ({ id, label: STEP_LABELS[id], state: "pending" })),
		);
	const mark = (slug: string, id: HandoffStepId, state: HandoffStepState, label?: string) => {
		const steps = progress.get(slug);
		if (!steps) return;
		progress.set(
			slug,
			steps.map((s) => (s.id === id ? { ...s, state, ...(label ? { label } : {}) } : s)),
		);
	};

	/**
	 * Commits the first draft and garden link, pushes and opens the PR, then
	 * records the result on the session's handoff. A failure is recorded, never
	 * thrown, and leaves the hand-off as it was. Not tied to any request's
	 * abort: once started it runs to the end.
	 */
	async function recordDraftPr(slug: string, handoff: Handoff, title: string, garden: string) {
		const result = await openDraftPr({
			root,
			run,
			title,
			firstDraft: `blog-drafts/${handoff.slug}.md`,
			garden: `digital-garden/${garden}.md`,
			emdashUrl: handoff.emdashUrl,
			postId: handoff.postId,
			onStep: (id: PrStepId, state, label) => mark(slug, id, state, label),
		});
		const at = new Date().toISOString();
		const pr: HandoffPr =
			"url" in result
				? { url: result.url, ...(result.existing ? { existing: true as const } : {}), at }
				: { error: result.error, at };
		if ("error" in pr) console.warn(`[writing-studio] PR not opened for ${slug}: ${pr.error}`);
		return updateSession(root, slug, (s) => (s.handoff ? { ...s, handoff: { ...s.handoff, pr } } : s));
	}

	async function turn(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		const text = typeof body.text === "string" ? body.text.trim() : "";
		if (!text) throw new StudioError(400, "The message is empty");
		const target = targetFrom(body.target);
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		if (view.session.handoff) throw new StudioError(409, LOCKED);
		// The phase picks who runs, their prompts and what's saved; one loop streams, stops and saves either.
		const shaping = view.session.phase === "shaping";
		if (shaping && target !== "all" && !isShaper(target)) {
			throw new StudioError(400, `While shaping, send to "all", "clio" or "skeptic", not ${JSON.stringify(target)}`);
		}
		const givenCard = shaping ? cardFrom(body.card) : {};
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
			const team: readonly AgentId[] = shaping ? SHAPER_IDS : AGENT_IDS;
			const addressed: AgentId[] = target === "all" ? [...team] : [target];
			const resumes = Object.fromEntries(addressed.map((id) => [id, view.session.agents?.[id]?.sdkSessionId]));
			// Shapers always get the card, which defaults to the file's values.
			const gardenText = shaping || !addressed.every((id) => resumes[id]) ? await readGardenFile(root, slug) : "";
			const card = shaping ? fullCard(givenCard, gardenText) : undefined;
			const turns = draftingTurns(view.turns);
			// Commenters see the latest version there is when they start.
			const latest = versionsOf(turns).at(-1);
			const panelComments = unseenComments(turns);
			const userLine: UserTurn = {
				role: "user",
				text,
				at: new Date().toISOString(),
				target,
				...(shaping ? { shaping: true as const } : {}),
			};
			await appendTurn(root, slug, userLine);

			const promptFor = (agentId: AgentId, resuming: boolean) =>
				card
					? shapingPrompt({
							agentId: agentId as ShaperId,
							gardenText,
							message: text,
							resuming,
							target: target as "all" | ShaperId,
							card,
						})
					: agentPrompt({ agentId, gardenText, message: text, resuming, target, latest, panelComments });

			const runOne = async (agentId: AgentId): Promise<[AgentId, TurnResult]> => {
				const resume = resumes[agentId];
				const result = await runTurn({
					prompt: promptFor(agentId, Boolean(resume)),
					options: agentOptions({ agentId, root, resume, abortController: controller, shaping }),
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
				if (shaping) {
					// The proposal leaves the text; only a finished reply's counts.
					const { reply, proposal } = splitProposal(agentId, result.text);
					line = {
						...line,
						text: reply,
						shaping: true,
						...(result.outcome === "done" && proposal ? { proposal } : {}),
					};
				} else if (agentId === "drafter") {
					const { post, summary } = splitChangeNote(result.text);
					line = { ...line, text: post };
					if (result.outcome === "done") {
						// Numbered from the file as it is now, as the page will number it.
						const versions = versionsOf(draftingTurns((await readSession(root, slug))?.turns ?? []));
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
					...(line.proposal === undefined ? {} : { proposal: line.proposal }),
				};
				send("reply", reply);
				return [agentId, result];
			};
			const results = await Promise.all(addressed.map(runOne));

			await updateSession(root, slug, (session) => {
				// The phase changed after this turn read the session: its SDK sessions
				// are for the old roles, so keep the switch's fresh start.
				if ((session.phase === "shaping") !== shaping) return session;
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
	 * fails and no matching post is found, so a re-pin and retry hands off
	 * (and saves) the new version. When a matching post is already in EmDash,
	 * a retry finishes from it, and the post keeps the body it was created with.
	 *
	 * EMDASH_URL in .dev.vars picks the EmDash (the dev server's own when
	 * unset). Before the agent runs, and again when it fails, the middleware
	 * looks the post's slug up itself with one read-only content_get: a post
	 * that's this hand-off's draft (created by an earlier attempt that never
	 * finished) is finished from, not created again.
	 *
	 * Once the hand-off is written, still inside this request, the middleware
	 * commits the first draft and the garden link on the blog/<slug> branch,
	 * pushes and opens the first-draft PR (see pr.ts). That step's failure is
	 * recorded on the handoff as `pr.error`; the hand-off still answers 200.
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
		// Both read fresh, and neither value goes into a log or an error.
		const token = await readDevVar(root, "EMDASH_TOKEN");
		if (!token) throw new StudioError(412, NO_TOKEN);
		const emdashUrl = await readDevVar(root, "EMDASH_URL");
		const base = emdashUrl === undefined ? undefined : emdashBase(emdashUrl);
		if (base === null) throw new StudioError(412, BAD_URL);
		const mcpUrl = mcpUrlOf(base ?? `http://${req.headers.host}`);
		// Checked again: the awaits above leave room for a turn to start.
		if (running.has(slug)) throw new StudioError(409, "Wait for the panel to finish before creating the EmDash draft");

		const controller = new AbortController();
		running.set(slug, { controller, kind: "handoff" });
		startProgress(slug, HANDOFF_STEPS);
		let finished = false;
		// A client that goes away stops the agent, so a hung agent or MCP server can't hold the slot.
		res.on("close", () => {
			if (!finished) controller.abort();
		});
		const expected: Expected = { title, slug: postSlug, body: emdashBody(pinned.text) };

		/** Writes the first draft, the lock and the garden link for the post EmDash has. */
		async function finish(post: { postId: string; slug: string; status?: string }, recovered: boolean) {
			// Only once EmDash has the post. A recovered post keeps the body it was
			// created with, which can differ from the pinned version after a re-pin.
			mark(slug, "save", "running");
			const firstDraft = await writeFirstDraft(root, { slug: postSlug, title: expected.title, garden, text: pinned!.text });
			// The lock, written before the garden file, so a failed garden write
			// can never lead to a second post.
			const session = await updateSession(root, slug, (s) => ({
				...s,
				handoff: {
					postId: post.postId,
					slug: post.slug,
					...(post.status ? { status: post.status } : {}),
					at: new Date().toISOString(),
					firstDraft,
					...(base ? { emdashUrl: base } : {}),
					...(recovered ? { recovered: true as const } : {}),
				},
			}));
			await linkGardenPost(root, garden, post.slug);
			mark(slug, "save", "done");
			let withPr = session;
			try {
				withPr = await recordDraftPr(slug, session.handoff!, expected.title, garden);
			} catch (err) {
				// The hand-off is done either way; the footer offers no PR line, and Retry stays a route.
				console.error("[writing-studio] couldn't record the first-draft PR:", err);
			}
			sendJson(res, 200, { session: withPr, turns: view!.turns });
		}

		try {
			mark(slug, "lookup", "running");
			let before: Lookup;
			try {
				before = await lookupPost({ mcpUrl, token, slug: postSlug, fetch: fetchFn, signal: controller.signal });
			} catch (err) {
				mark(slug, "lookup", "failed");
				throw new StudioError(502, `Couldn't check EmDash for ${postSlug}: ${errorText(err)}`);
			}
			if (before.found) {
				if (!isHandOffDraft(before.post, expected)) {
					mark(slug, "lookup", "failed");
					throw new StudioError(
						409,
						`EmDash already has a post with the slug ${postSlug}, and it isn't this idea's draft (a different title, or not a draft). Rename or remove that post, or retitle the idea.`,
					);
				}
				mark(slug, "lookup", "done");
				mark(slug, "create", "skipped");
				return await finish(before.post, true);
			}
			mark(slug, "lookup", "done");

			mark(slug, "create", "running");
			const result = await runHandOff({
				prompt: handoffPrompt(expected),
				options: handoffOptions({ root, mcpUrl, token, expected, abortController: controller }),
				query,
			});
			if (result.ok) {
				mark(slug, "create", "done");
				return await finish(result, false);
			}

			// The agent failed, but EmDash may have created the post before it did.
			// Not tied to the request: a client that went away still gets the post recorded.
			const after = await lookupPost({ mcpUrl, token, slug: postSlug, fetch: fetchFn }).catch(() => null);
			if (after?.found && isHandOffDraft(after.post, expected)) {
				mark(slug, "create", "done");
				return await finish(after.post, true);
			}
			mark(slug, "create", "failed");
			throw new StudioError(502, `EmDash didn't create the draft: ${result.error}`);
		} catch (err) {
			// A failure while saving (the EmDash steps are marked where they fail).
			if (progress.get(slug)?.find((st) => st.id === "save")?.state === "running") mark(slug, "save", "failed");
			throw err;
		} finally {
			finished = true;
			running.delete(slug);
			progress.delete(slug);
		}
	}

	/**
	 * Runs the first-draft PR step again for a handed-off session: after a
	 * failure, or for a session handed off before the studio opened PRs. A
	 * session whose PR is recorded already answers as it is.
	 */
	async function retryPr(req: IncomingMessage, res: ServerResponse, slug: string) {
		req.resume();
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		const handoff = view.session.handoff;
		if (!handoff) throw new StudioError(409, "Create the EmDash draft before opening the PR");
		if (handoff.pr && "url" in handoff.pr) return sendJson(res, 200, view);
		if (running.has(slug)) throw new StudioError(409, "The hand-off or a PR attempt is already running for this idea");
		running.set(slug, { controller: new AbortController(), kind: "pr" });
		startProgress(slug, PR_STEPS);
		try {
			const garden = view.session.source?.garden ?? slug;
			let title: string | undefined;
			try {
				title = await gardenTitle(root, garden);
			} catch (err) {
				throw new StudioError(409, `Couldn't read the title in digital-garden/${garden}.md: ${errorText(err)}`);
			}
			if (!title) throw new StudioError(409, `digital-garden/${garden}.md has no title`);
			const session = await recordDraftPr(slug, handoff, title, garden);
			sendJson(res, 200, { session, turns: view.turns });
		} finally {
			running.delete(slug);
			progress.delete(slug);
		}
	}

	/**
	 * Writes the card to the garden file: only the title, point, audience,
	 * stage and tended lines change, plus the shaping notes when asked. The
	 * page sends the text it previewed; a file or session that changed since
	 * gives a different text, and nothing is written.
	 */
	async function shape(req: IncomingMessage, res: ServerResponse, slug: string) {
		const body = await readJson(req);
		if (typeof body.preview !== "string") throw new StudioError(400, "preview has to be the text the page showed");
		const preview = body.preview;
		const card = {} as ShapingFields;
		for (const f of FIELDS) {
			const v = body[f];
			if (typeof v !== "string") throw new StudioError(400, `${f} has to be text ("" when empty)`);
			card[f] = v;
		}
		if (body.notes !== undefined && typeof body.notes !== "boolean") {
			throw new StudioError(400, "notes has to be true or false");
		}
		const withNotes = body.notes === true;
		if (running.has(slug)) {
			throw new StudioError(409, "Wait for Clio and the Skeptic to finish before writing to the garden file");
		}

		// Held while writing, so no turn or switch to drafting starts in between.
		running.set(slug, { controller: new AbortController(), kind: "shape" });
		try {
			const view = await readSession(root, slug);
			if (!view) throw new StudioError(404, `"${slug}" has no session`);
			if (view.session.phase !== "shaping") {
				throw new StudioError(409, "This idea's session is past shaping. Shaping only writes while it shapes.");
			}
			const garden = view.session.source?.garden ?? slug;
			const notes = withNotes ? shapingNotes(view.turns, view.session.shaped?.through ?? 0) : [];
			let shaped: ShapedFile;
			try {
				shaped = shapeGardenFile(await readGardenFile(root, garden), card, { notes, today: localDate() });
			} catch (err) {
				if (err instanceof StudioError) throw err;
				throw new StudioError(409, `Couldn't update digital-garden/${garden}.md: ${errorText(err)}`);
			}
			if (preview !== shaped.text) {
				throw new StudioError(409, `digital-garden/${garden}.md changed since the preview. Check it again.`);
			}
			await writeGardenFile(root, garden, shaped.text);
			const session = await updateSession(root, slug, (s) => ({
				...s,
				shaped: { through: view.turns.length, at: new Date().toISOString() },
			}));
			const result: ShapeResult = {
				view: { session, turns: view.turns },
				item: await readGardenItem(root, garden),
				text: shaped.text,
			};
			sendJson(res, 200, result);
		} finally {
			running.delete(slug);
		}
	}

	/**
	 * Moves a shaping session on to drafting. `agents` starts empty, so the
	 * panel's Clio and Skeptic start fresh SDK sessions with their panel roles
	 * and the shaped garden file.
	 */
	async function beginDrafting(req: IncomingMessage, res: ServerResponse, slug: string) {
		// The body carries nothing the switch needs.
		req.resume();
		const view = await readSession(root, slug);
		if (!view) throw new StudioError(404, `"${slug}" has no session`);
		const drafting = () => new StudioError(409, "This idea's session is drafting already");
		if (view.session.phase !== "shaping") throw drafting();
		if (running.has(slug)) throw new StudioError(409, "Wait for Clio and the Skeptic to finish before drafting");
		const session = await updateSession(root, slug, (s) => {
			if (s.phase !== "shaping") throw drafting();
			return { ...s, phase: "drafting", agents: {} };
		});
		sendJson(res, 200, { session, turns: view.turns });
	}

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
		sendJson(res, 200, await turns.step(slug, () => saver.step(slug, edits, to)));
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
		if (action === "ask") await cards.ask(slug, edits, askFrom(body), streamOn(res));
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
		const a = /^\/posts\/([^/]+)\/(turn|ask|stop|keep-partial)$/.exec(path);
		if (a && method === "POST") return agents(req, res, decoded(a[1]!), a[2]!);
		const c = /^\/posts\/([^/]+)\/cards\/([\w-]+)\/(accept|dismiss)$/.exec(path);
		if (c && method === "POST") {
			if (c[3] === "accept") return acceptCard(req, res, decoded(c[1]!), c[2]!);
			req.resume();
			await cards.dismiss(decoded(c[1]!), c[2]!);
			res.writeHead(204).end();
			return;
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
		if (method === "GET" && path === "/garden") return sendJson(res, 200, await listGarden(root));
		if (method === "GET" && path === "/drafts") return sendJson(res, 200, await listBlogDrafts(root));
		const g = /^\/garden\/([^/]+)$/.exec(path);
		if (method === "GET" && g) {
			const slug = slugFrom(g[1]!);
			return sendJson(res, 200, { slug, text: await readGardenFile(root, slug) });
		}
		if (method === "POST" && path === "/sessions") {
			const body = await readJson(req);
			const slug = typeof body.slug === "string" ? body.slug : "";
			if (!SLUG_RE.test(slug)) throw new StudioError(404, `No garden idea named "${slug}"`);
			const phase = body.phase;
			if (phase !== undefined && phase !== "shaping" && phase !== "drafting") {
				throw new StudioError(400, `phase has to be "shaping" or "drafting", not ${JSON.stringify(phase)}`);
			}
			return sendJson(res, 201, await createSession(root, slug, phase));
		}
		const m = /^\/sessions\/([^/]+)(?:\/(turn|stop|pin|hand-off|pr|progress|shape|draft))?$/.exec(path);
		if (m) {
			const slug = slugFrom(m[1]!);
			const action = m[2];
			if (method === "GET" && !action) {
				const view = await readSession(root, slug);
				if (!view) throw new StudioError(404, `"${slug}" has no session`);
				return sendJson(res, 200, view);
			}
			if (method === "GET" && action === "progress") return sendJson(res, 200, { steps: progress.get(slug) ?? [] });
			if (method === "POST" && action === "turn") return turn(req, res, slug);
			if (method === "POST" && action === "pin") return pin(req, res, slug);
			if (method === "POST" && action === "hand-off") return handOff(req, res, slug);
			if (method === "POST" && action === "pr") return retryPr(req, res, slug);
			if (method === "POST" && action === "shape") return shape(req, res, slug);
			if (method === "POST" && action === "draft") return beginDrafting(req, res, slug);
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
