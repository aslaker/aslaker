// Agent turns on this worktree's post: who is asked, the human-first gate, the
// replies side by side, and what each one leaves in the thread. Only the
// Drafter's finished reply reaches the post, through the saver.
import { randomUUID } from "node:crypto";

import {
	addressees,
	AGENT_NAMES,
	agentsOf,
	canRetry,
	isAgent,
	joinThreads,
	keepable,
	NO_AGENTS,
	replyOf,
	settingText,
	splitProposals,
	startOfText,
	type AgentLine,
	type Provider,
	type SettingResult,
	type ThreadFile,
	type ThreadView,
	type TurnEvent,
	type TurnRequest,
	type UserLine,
} from "../../shared/agents.ts";
import { draftBody, splitChangeNote } from "../../shared/draft.ts";
import { splitFile } from "../../shared/garden.ts";
import { STEP_NAMES, type PendingEdits, type PostView, type Step } from "../../shared/post.ts";
import { fieldsOf } from "../../shared/shape.ts";
import { StudioError } from "../files.ts";
import { assertCanWrite, type GitPort } from "../git.ts";
import { assertWritable, readPost } from "../post-files.ts";
import { NO_TITLE, type SaveResult, type Saver } from "../saver.ts";
import { AGENT_IDS, type AgentId } from "../types.ts";
import type { ClaudeInfo } from "./claude.ts";
import { openingMessage, roleOf, timeoutText } from "./roles.ts";
import type { AgentRunner, ContextPack } from "./runner.ts";
import { readSettings, settingFor } from "./settings.ts";
import { readThreads, writeThread } from "./threads.ts";

const MINUTE = 60_000;
/** How long a reply may take, in ms. */
export type Limits = Record<"drafter" | "others", number>;
const LIMITS: Limits = { drafter: 10 * MINUTE, others: 3 * MINUTE };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const bodyOf = (view: PostView) => splitFile(view.files["post.md"] ?? "").text;
const now = () => new Date().toISOString();

/** What a post is busy with. At most one thing at a time. */
type Slot = { kind: "turn" | "keep" | "step"; agents: Map<AgentId, AbortController> };

const BUSY: Record<Slot["kind"], string> = {
	turn: "An agent is still replying. Stop it, or wait until it's done",
	keep: "The stopped draft is being saved",
	step: "The step is changing",
};

export type Send = (event: TurnEvent) => void;

export interface Turns {
	view(slug: string): Promise<ThreadView>;
	/**
	 * Runs one turn to its end. Until `open` is called nothing was sent to an
	 * agent, and an error is thrown as any other route's. `closed` is the
	 * connection going away, which counts as Stop.
	 */
	run(slug: string, edits: PendingEdits, request: TurnRequest, connection: { open(): Send; closed: AbortSignal }): Promise<void>;
	/** Stops one agent, or all of them. */
	stop(slug: string, agent?: AgentId): Promise<{ stopped: boolean }>;
	keepPartial(slug: string, edits: PendingEdits): Promise<SaveResult>;
	/** Runs a step change with no turn beside it (REQ-13). */
	step<T>(slug: string, job: () => Promise<T>): Promise<T>;
}

/** The comments the Drafter hasn't had: every finished one since its own last finished turn started, in Draft. */
function unseenComments(threads: Record<AgentId, ThreadFile>): ContextPack["comments"] {
	const since = threads.drafter.turns.findLast((t): t is AgentLine => t.role === "agent" && t.outcome === "done")?.started ?? "";
	return AGENT_IDS.filter((id) => id !== "drafter")
		.flatMap((agent) => {
			const { turns } = threads[agent];
			const inDraft = new Set(turns.flatMap((t) => (t.role === "user" && t.step === "draft" ? [t.round] : [])));
			return turns.flatMap((t) =>
				t.role === "agent" && t.outcome === "done" && t.at > since && inDraft.has(t.round) && t.text.trim()
					? [{ agent, text: t.text, at: t.at, ...(t.on ? { on: t.on } : {}) }]
					: [],
			);
		})
		.sort((a, b) => a.at.localeCompare(b.at))
		.map(({ at: _at, ...comment }) => comment);
}

export function createTurns({
	root,
	git,
	saver,
	claude,
	runners,
	limits = LIMITS,
}: {
	root: string;
	git: GitPort;
	saver: Saver;
	/** Claude Code's login and models. */
	claude: () => Promise<ClaudeInfo>;
	runners: Record<Provider, AgentRunner>;
	limits?: Limits;
}): Turns {
	const slots = new Map<string, Slot>();

	async function hold<T>(slug: string, kind: Slot["kind"], job: (slot: Slot) => Promise<T>): Promise<T> {
		const busy = slots.get(slug);
		if (busy) throw new StudioError(409, BUSY[busy.kind], "busy");
		const slot: Slot = { kind, agents: new Map() };
		slots.set(slug, slot);
		try {
			return await job(slot);
		} finally {
			slots.delete(slug);
		}
	}

	/** Refuses another post, blocked git and a step without agents, before anything is written or sent. */
	async function check(slug: string): Promise<{ view: PostView; step: Step }> {
		const facts = await git.state();
		assertCanWrite(facts);
		assertWritable(slug, facts.branch);
		const view = await readPost(root, slug, git);
		if (view.frontMatterError) {
			throw new StudioError(409, `Fix the post first: ${view.frontMatterError.field}: ${view.frontMatterError.message}`);
		}
		const step = view.step ?? "seed";
		if (!agentsOf(step).length) throw new StudioError(409, NO_AGENTS);
		return { view, step };
	}

	/** Who a request asks, and the message each one gets. */
	function resolve(request: TurnRequest, step: Step, threads: Record<AgentId, ThreadFile>) {
		if ("retry" in request) {
			const { round, agent } = request.retry;
			const { turns } = threads[agent];
			const line = turns.find((t): t is UserLine => t.role === "user" && t.round === round);
			if (!line) throw new StudioError(404, `${startOfText(agent)} wasn't asked in that round`);
			if (line.step !== step) throw new StudioError(409, `That was asked in ${STEP_NAMES[line.step]}. Send a new message instead.`);
			const last = turns.findLast((t): t is AgentLine => t.role === "agent" && t.round === round);
			// No line at all: the dev server went away during the turn.
			if (last && !canRetry(agent, last)) throw new StudioError(409, `${startOfText(agent)} has already replied`);
			return { line, agents: [agent], retry: true };
		}
		const fresh = { role: "user" as const, round: randomUUID(), step };
		if ("opening" in request) {
			if (step !== "shape") throw new StudioError(409, "Only Shape opens with proposals");
			const line: UserLine = { ...fresh, at: now(), text: "", target: "all", opening: true };
			return { line, agents: [...agentsOf(step)], retry: false };
		}
		const text = request.message.trim();
		if (!text) throw new StudioError(400, "The message is empty");
		const agents = addressees(request.target, step);
		if (!agents.length) throw new StudioError(409, `${startOfText(request.target as AgentId)} doesn't work in ${STEP_NAMES[step]}`);
		return { line: { ...fresh, at: now(), text, target: request.target } as UserLine, agents, retry: false };
	}

	/** One agent's turn, from its setting to its line in the thread. Never throws for the agent's own failure. */
	async function reply({
		slug,
		agent,
		view,
		step,
		line,
		gate,
		thread,
		context,
		controller,
		send,
	}: {
		slug: string;
		agent: AgentId;
		view: PostView;
		step: Step;
		line: UserLine;
		/** A retry's own gate commit. */
		gate?: string;
		thread: ThreadFile;
		context: ContextPack;
		controller: AbortController;
		send: Send;
	}): Promise<{ committed: boolean }> {
		const started = now();
		const { signal } = controller;
		const limit = limits[agent === "drafter" ? "drafter" : "others"];
		let late = false;
		const timer = setTimeout(() => {
			late = true;
			controller.abort();
		}, limit);
		const stopped = new Promise<null>((done) => {
			if (signal.aborted) done(null);
			else signal.addEventListener("abort", () => done(null), { once: true });
		});

		const run = async (): Promise<Pick<AgentLine, "text" | "outcome"> & Partial<AgentLine>> => {
			const checked: SettingResult | null = signal.aborted ? null : await Promise.race([settingFor(root, agent, claude), stopped]);
			if (!checked) return { text: "", outcome: "stopped" };
			if ("error" in checked) return { text: "", outcome: "error", error: checked.error.message };
			const { setting } = checked;
			send({ type: "start", data: { agent, setting } });
			// Another provider can't go on with the conversation (REQ-52), and another step has another role.
			const old = thread.conversation;
			const conversation = old?.provider === setting.provider && old.step === step ? old : null;
			let result: Awaited<ReturnType<AgentRunner["run"]>>;
			try {
				result = await runners[setting.provider].run({
					agent,
					setting,
					role: roleOf(agent, step),
					context,
					message: line.opening ? openingMessage(agent) : line.text,
					...(conversation ? { conversation: { provider: conversation.provider, id: conversation.id } } : {}),
					abort: signal,
					onDelta: (text) => send({ type: "delta", data: { agent, text } }),
					onReset: () => send({ type: "reset", data: { agent } }),
				});
			} catch (err) {
				result = { text: "", outcome: "error", error: messageOf(err) };
			}
			// Claude Code deletes old conversations, and never wrote one for a turn stopped early.
			const gone = result.outcome === "error" && /No conversation found/i.test(result.error ?? "");
			thread.conversation = gone
				? null
				: result.conversationId
					? { provider: setting.provider, id: result.conversationId, step }
					: conversation;

			const { outcome, error, costUsd } = result;
			const ran = { outcome, setting, ...(error === undefined ? {} : { error }), ...(costUsd === undefined ? {} : { costUsd }) };
			const empty = { ...ran, text: "", outcome: "error" as const, error: `${startOfText(agent)} sent an empty reply` };
			if (agent !== "drafter") {
				const { reply: text, proposals } = step === "shape" ? splitProposals(agent, result.text) : { reply: result.text, proposals: undefined };
				if (outcome === "done" && !text.trim() && !proposals) return empty;
				return { ...ran, text, ...(outcome === "done" && proposals ? { proposals } : {}) };
			}
			// As "Keep" would write it, so a draft with no body yet offers Retry instead.
			if (outcome === "stopped") return { ...ran, text: draftBody(result.text, { partial: true }).body };
			if (outcome !== "done") return { ...ran, text: splitChangeNote(result.text).post };
			const { body, note } = draftBody(result.text);
			if (!body.trim()) return empty;
			try {
				const saved = await saver.draft(slug, { from: bodyOf(view), body, setting: settingText(setting), note });
				return { ...ran, text: "", ...saved };
			} catch (err) {
				if (!(err instanceof StudioError)) console.error("[writing-studio] couldn't save the draft:", err);
				return { ...ran, text: body, outcome: "error", error: messageOf(err) };
			}
		};

		try {
			let ended = await run();
			if (late && ended.outcome === "stopped") ended = { ...ended, outcome: "error", error: timeoutText(agent, limit) };
			const turn: AgentLine = {
				role: "agent",
				round: line.round,
				started,
				at: now(),
				...(gate ? { gate } : {}),
				...(agent !== "drafter" && context.version ? { on: context.version } : {}),
				...ended,
			};
			thread.turns.push(turn);
			await writeThread(root, slug, agent, thread);
			send({ type: "reply", data: { round: line.round, reply: replyOf(agent, turn) } });
			return { committed: turn.version !== undefined };
		} finally {
			clearTimeout(timer);
		}
	}

	return {
		async view(slug) {
			const [threads, settings] = await Promise.all([readThreads(root, slug), readSettings(root)]);
			return { rounds: joinThreads(threads), settings, running: slots.get(slug)?.kind === "turn" };
		},

		async run(slug, edits, request, { open, closed }) {
			let send: Send | null = null;
			await hold(slug, "turn", async (slot) => {
				const { view: before, step } = await check(slug);
				const threads = await readThreads(root, slug);
				const { line, agents, retry } = resolve(request, step, threads);
				if (agents.includes("drafter")) {
					const files = { ...before.files, ...edits.files };
					if (files["post.md"] === undefined && !fieldsOf(files).title) throw new StudioError(409, NO_TITLE);
				}
				for (const agent of agents) slot.agents.set(agent, new AbortController());
				const stopAll = () => slot.agents.forEach((controller) => controller.abort());

				const gate = await saver.gate(slug, edits, agents[0]!);
				let committed = gate.sha !== undefined;
				try {
					const { view } = gate;
					if (!retry) {
						if (gate.sha) line.gate = gate.sha;
						for (const agent of agents) {
							threads[agent].turns.push(line);
							await writeThread(root, slug, agent, threads[agent]);
						}
					}
					send = open();
					if (closed.aborted) stopAll();
					else closed.addEventListener("abort", stopAll, { once: true });
					const round = joinThreads(threads).find((r) => r.id === line.round)!;
					send({ type: "round", data: { round, agents, ...(gate.sha ? { gate: gate.sha } : {}) } });

					const comments = unseenComments(threads);
					const version = view.versions.at(-1)?.n;
					const common = {
						step,
						fields: fieldsOf(view.files),
						body: bodyOf(view),
						...(version === undefined ? {} : { version }),
						seed: splitFile(view.files["seed.md"] ?? "").text,
						notes: view.files["notes.md"] ?? "",
					};
					const results = await Promise.allSettled(
						agents.map((agent) =>
							reply({
								slug,
								agent,
								view,
								step,
								line,
								...(retry && gate.sha ? { gate: gate.sha } : {}),
								thread: threads[agent],
								context: { ...common, alongside: agents.filter((id) => id !== agent), comments: agent === "drafter" ? comments : [] },
								controller: slot.agents.get(agent)!,
								send: send!,
							}),
						),
					);
					committed ||= results.some((r) => r.status === "fulfilled" && r.value.committed);
					const lost = results.find((r) => r.status === "rejected");
					if (lost) throw lost.reason;
				} finally {
					if (committed) await saver.pushAfter();
				}
			}).catch((err: unknown) => {
				if (!send) throw err;
				if (!(err instanceof StudioError)) console.error("[writing-studio] turn failed:", err);
				send({ type: "error", data: { message: messageOf(err) } });
				send = null;
			});
			// After the slot is free, so the page can move on at once.
			(send as Send | null)?.({ type: "done", data: {} });
		},

		async stop(slug, agent) {
			const slot = slots.get(slug);
			if (slot?.kind !== "turn") {
				const facts = await git.state();
				assertCanWrite(facts);
				assertWritable(slug, facts.branch);
				return { stopped: false };
			}
			const stopping = agent ? [slot.agents.get(agent)] : [...slot.agents.values()];
			for (const controller of stopping) controller?.abort();
			return { stopped: stopping.some(Boolean) };
		},

		async keepPartial(slug, edits) {
			return hold(slug, "keep", async () => {
				const { step } = await check(slug);
				if (step !== "draft") throw new StudioError(409, "A stopped draft can only be kept in Draft");
				const { drafter } = await readThreads(root, slug);
				const line = keepable(drafter.turns);
				if (!line?.setting) throw new StudioError(409, "There's no stopped draft to keep");
				const gate = await saver.gate(slug, edits, "drafter");
				let sha = gate.sha;
				try {
					const saved = await saver.draft(slug, { from: bodyOf(gate.view), body: line.text, setting: settingText(line.setting), note: null });
					if ("version" in saved) {
						line.version = saved.version;
						sha = saved.version.sha;
					}
					line.kept = true;
					if (gate.sha) line.gate = gate.sha;
					await writeThread(root, slug, "drafter", drafter);
				} finally {
					if (sha) await saver.pushAfter();
				}
				return { ...(sha ? { sha } : {}), view: await readPost(root, slug, git), state: await saver.state() };
			});
		},

		step: (slug, job) => hold(slug, "step", job),
	};
}

/** `POST /turn`'s request, from an unchecked body. */
export function requestFrom(body: Record<string, unknown>): TurnRequest {
	if (body.opening === true) return { opening: true };
	if (body.retry !== undefined) {
		const { round, agent } = (body.retry ?? {}) as Record<string, unknown>;
		if (typeof round !== "string" || !isAgent(agent)) throw new StudioError(400, "retry has to name a round and an agent");
		return { retry: { round, agent } };
	}
	if (typeof body.message !== "string") throw new StudioError(400, "Send a message, a retry or opening");
	return { message: body.message, target: targetFrom(body.target) };
}

function targetFrom(target: unknown) {
	if (target === "all" || isAgent(target)) return target;
	throw new StudioError(400, `Unknown target ${JSON.stringify(target)}: send to "all" or one of ${AGENT_IDS.map((id) => AGENT_NAMES[id].toLowerCase()).join(", ")}`);
}
