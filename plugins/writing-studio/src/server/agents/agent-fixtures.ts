// Test helpers for the /studio agents: a stand-in for the Agent SDK's query(),
// and the routes over HTTP on a real temporary repo. No model, no GitHub.
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import type { AccountInfo, ModelInfo, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { vi } from "vitest";

import type { AgentSetting, TurnEvent } from "../../shared/agents.ts";
import type { PostFiles, PostView } from "../../shared/post.ts";
import type { StudioRepo } from "../git-fixtures.ts";
import { createStudioMiddleware } from "../middleware.ts";
import type { StudioState } from "../saver.ts";
import { result, textDelta, untilAborted } from "../test-fixtures.ts";
import type { AgentId } from "../types.ts";
import type { CodexOptions } from "./codex.ts";

export const MODELS = [
	{ value: "opus", resolvedModel: "claude-opus-9", supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"] },
	{ value: "sonnet", resolvedModel: "claude-sonnet-9", supportedEffortLevels: ["low", "medium", "high"] },
	{ value: "haiku", resolvedModel: "claude-haiku-9" },
] as ModelInfo[];

export const DEFAULTS_PATH = path.resolve(import.meta.dirname, "../../../agents.config.json");

const message = (m: object) => m as unknown as SDKMessage;
export const init = (session: string, extra: object = {}) => message({ type: "system", subtype: "init", session_id: session, ...extra });
export const start = (session: string, model: string) =>
	message({ type: "stream_event", parent_tool_use_id: null, session_id: session, event: { type: "message_start", message: { model } } });

export interface Call {
	agent: AgentId;
	prompt: string;
	options: Options;
}

/** What one agent does with a call: text, an error to throw, or its own messages. */
export type Script = string | Error | ((call: Call) => AsyncIterable<SDKMessage>);

const NAMES: [string, AgentId][] = [["You are the Drafter", "drafter"], ["You are Clio", "clio"], ["You are the Editor", "editor"], ["You are the Skeptic", "skeptic"]];
export const resolvedOf = (model: string | undefined) => MODELS.find((m) => m.value === model)?.resolvedModel ?? String(model);

/** Streams `text`, then waits until it's stopped. */
export const untilStopped = (text: string) =>
	async function* ({ agent, options }: Call) {
		yield init(`s-${agent}`);
		yield start(`s-${agent}`, resolvedOf(options.model));
		yield textDelta(`s-${agent}`, text);
		await untilAborted(options.abortController?.signal);
	};

export function fakeClaude() {
	const calls: Call[] = [];
	const checks = { count: 0, options: [] as Options[] };
	const state: { account: AccountInfo; models: ModelInfo[]; scripts: Partial<Record<AgentId, Script>> } = {
		account: { email: "x@example.com" },
		models: MODELS,
		scripts: {},
	};
	let sessions = 0;
	async function* run(call: Call): AsyncGenerator<SDKMessage> {
		const script = state.scripts[call.agent] ?? `${call.agent} says hello`;
		if (script instanceof Error) throw script;
		if (typeof script === "function") return yield* script(call);
		const session = call.options.resume ?? `${call.agent}-${++sessions}`;
		yield init(session);
		yield start(session, resolvedOf(call.options.model));
		for (const part of script.match(/[\s\S]{1,12}/g) ?? []) yield textDelta(session, part);
		yield result(session, "success", { total_cost_usd: 0.01 });
	}
	const query = ({ prompt, options }: { prompt: unknown; options: Options }) => {
		if (typeof prompt !== "string") {
			checks.count++;
			checks.options.push(options);
			return { supportedModels: async () => state.models, accountInfo: async () => state.account };
		}
		const role = (options.systemPrompt as { append: string }).append;
		const call = { agent: NAMES.find(([text]) => role.startsWith(text))![1], prompt, options };
		calls.push(call);
		return run(call);
	};
	return {
		query: query as never,
		calls,
		checks,
		state,
		of: (agent: AgentId) => calls.filter((c) => c.agent === agent),
	};
}
export type FakeClaude = ReturnType<typeof fakeClaude>;

/**
 * A Codex that no proof covers, on every OS. Nothing starts, and no real stamp is read.
 * `bin` holds a stub `codex` so the install lookup never depends on the host's PATH.
 */
const unprovenCodex = (bin: string): Omit<CodexOptions, "root"> => ({
	platform: "darwin",
	env: { PATH: bin },
	home: "/nonexistent",
	check: { version: async () => "codex-cli 0.0.1", models: async () => [] },
	voice: async () => "The voice.",
	macos: async () => "0.0",
});

export async function serveAgents(repo: StudioRepo, claude: FakeClaude, options: Partial<Omit<Parameters<typeof createStudioMiddleware>[0], "root" | "query">> = {}) {
	await repo.write("plugins/writing-studio/agents.config.json", await readFile(DEFAULTS_PATH, "utf8"));
	const bin = await mkdtemp(path.join(tmpdir(), "ws-codex-bin-"));
	await writeFile(path.join(bin, "codex"), "#!/bin/sh\nexit 1\n");
	await chmod(path.join(bin, "codex"), 0o755);
	const handle = createStudioMiddleware({ root: repo.root, query: claude.query, run: repo.run, codex: unprovenCodex(bin), ...options });
	const server = createServer((req, res) => handle(req, res, () => res.end()));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/__studio`;

	async function call<T = Record<string, unknown>>(method: string, route: string, body?: unknown): Promise<{ status: number; body: T }> {
		const res = await fetch(`${base}${route}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const text = await res.text();
		return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
	}
	const view = async (slug = "a") => (await call<PostView>("GET", `/posts/${slug}`)).body;

	/** Starts a turn, or a question about a selection, and collects its events as they come. */
	async function begin<E = TurnEvent>(request: object, files: PostFiles = {}, { slug = "a", base: from, route = "turn" }: { slug?: string; base?: string; route?: "turn" | "ask" | "suggest" } = {}) {
		const abort = new AbortController();
		const res = await fetch(`${base}/posts/${slug}/${route}`, {
			method: "POST",
			signal: abort.signal,
			body: JSON.stringify({ base: from ?? (await view(slug)).contentHash, files, ...request }),
		});
		const events: E[] = [];
		if (!res.ok) return { status: res.status, error: (await res.json()) as { error: string; code?: string }, events, done: Promise.resolve(), leave: () => {} };
		const done = (async () => {
			let text = "";
			for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
				text += chunk;
				const blocks = text.split("\n\n");
				text = blocks.pop()!;
				for (const block of blocks) {
					const m = /^event: ([^\n]+)\ndata: ([^\n]+)$/.exec(block)!;
					events.push({ type: m[1], data: JSON.parse(m[2]!) } as E);
				}
			}
		})().catch(() => {});
		return { status: res.status, error: undefined, events, done, leave: () => abort.abort() };
	}

	return {
		base,
		call,
		view,
		begin,
		/** A whole turn: its status or error, and each reply by agent. */
		async turn(request: object, files: PostFiles = {}, where: Parameters<typeof begin>[2] = {}) {
			const turn = await begin<TurnEvent>(request, files, where);
			await turn.done;
			const replies = Object.fromEntries(turn.events.flatMap((e) => (e.type === "reply" ? [[e.data.reply.agent, e.data.reply]] : [])));
			const round = turn.events.find((e) => e.type === "round")?.data;
			return { ...turn, replies, round };
		},
		override: (agents: Partial<Record<AgentId, Partial<AgentSetting>>>) => repo.write(".studio/agents.json", JSON.stringify({ agents })),
		/** Waits for the push that goes on after an answer. */
		async settle() {
			await vi.waitFor(async () => {
				const { body } = await call<StudioState>("GET", "/state");
				if (body.git.pushing) throw new Error("still pushing");
			}, { timeout: 15_000, interval: 50 });
		},
		close: async () => {
			await new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve())));
			await rm(bin, { recursive: true, force: true });
		},
	};
}
