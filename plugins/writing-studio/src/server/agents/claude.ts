// Claude, through the Agent SDK on the local Claude Code login: the check of
// the login and models, and the runner. The lockdown is agent.ts's.
import type { AccountInfo, ModelInfo, Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

import { lockedOptions, runTurn, type QueryFn } from "../agent.ts";
import type { Effort } from "../../shared/agents.ts";
import { turnPrompt } from "./roles.ts";
import type { AgentRunner } from "./runner.ts";

/** The SDK's query() as the check uses it: a prompt that never comes, and the answers it gives before one. */
type AskFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
	supportedModels(): Promise<ModelInfo[]>;
	accountInfo(): Promise<AccountInfo>;
};

export interface ClaudeModel {
	/** The id a settings file uses, like "opus". */
	value: string;
	/** The model it stands for, as the API names it. */
	resolved: string;
	efforts: Effort[];
}

export interface ClaudeInfo {
	loggedIn: boolean;
	models: ClaudeModel[];
	/** By its settings id, or by the full id it stands for. */
	find(model: string): ClaudeModel | undefined;
}

const KEEP_MS = 60_000;
const CHECK_MS = 30_000;
/** Turns of a tool loop before the SDK ends the reply: loading the voice files, then the text. */
const MAX_TURNS = 8;

/** Left out of an agent's environment: these would override a setting's effort, or use another credential or company than the Claude Code login the page names. */
export const LEFT_OUT = [
	"CLAUDE_CODE_EFFORT_LEVEL",
	"ANTHROPIC_API_KEY",
	"ANTHROPIC_AUTH_TOKEN",
	"ANTHROPIC_BASE_URL",
	"CLAUDE_CODE_USE_BEDROCK",
	"CLAUDE_CODE_USE_VERTEX",
	"CLAUDE_CODE_USE_FOUNDRY",
	"CLAUDE_CODE_USE_ANTHROPIC_AWS",
	"CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
	"CLAUDE_CODE_USE_GATEWAY",
	"CLAUDE_CODE_USE_MANTLE",
];

const environment = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !LEFT_OUT.includes(name)));

/** Asks Claude Code for its login and models. Nothing is sent to a model. */
async function ask(root: string, query: AskFn): Promise<ClaudeInfo> {
	const abortController = new AbortController();
	const ended = new Promise<void>((resolve) => abortController.signal.addEventListener("abort", () => resolve(), { once: true }));
	const nothing = (async function* (): AsyncGenerator<SDKUserMessage> {
		await ended;
	})();
	let timer: NodeJS.Timeout | undefined;
	try {
		const { model: _model, ...options } = lockedOptions({ root, model: "", role: "", abortController });
		const session = query({ prompt: nothing, options: { ...options, env: environment() } });
		const late = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error(`no answer in ${CHECK_MS / 1000} seconds`)), CHECK_MS);
		});
		const [rows, account] = await Promise.race([Promise.all([session.supportedModels(), session.accountInfo()]), late]);
		const models = rows.map((m) => ({ value: m.value, resolved: m.resolvedModel ?? m.value, efforts: m.supportedEffortLevels ?? [] }));
		return {
			// Logged out, tokenSource is "none". Logged in, there's an email, or a token's source.
			loggedIn: account.tokenSource !== "none" && Boolean(account.email || account.tokenSource),
			models,
			find: (model) => models.find((m) => m.value === model) ?? models.find((m) => m.resolved === model),
		};
	} finally {
		clearTimeout(timer);
		abortController.abort();
	}
}

/** The check, shared by agents that start together. A good answer is kept for a minute; a failure or a missing login never is, so Retry looks again. */
export function createClaudeCheck(root: string, query: AskFn, now = Date.now): () => Promise<ClaudeInfo> {
	let good: { info: ClaudeInfo; at: number } | null = null;
	let running: Promise<ClaudeInfo> | null = null;
	return () => {
		if (good && now() - good.at < KEEP_MS) return Promise.resolve(good.info);
		return (running ??= ask(root, query)
			.then((info) => {
				good = info.loggedIn ? { info, at: now() } : null;
				return info;
			})
			.finally(() => {
				running = null;
			}));
	};
}

/** A model id without what the API may add or leave out: a context size and a release date. */
const plain = (model: string) => model.replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");

/**
 * Passes the SDK's messages on, until one shows another model or effort than
 * the setting's. Claude Code can switch by itself, after a refusal or an
 * overload, and INV-8 rules that out. A stream that ends without a result is an
 * error too: Claude Code went away mid-reply, and the text is only a part.
 */
async function* onlyOn(messages: AsyncIterable<SDKMessage>, model: string, effort: Effort, signal: AbortSignal): AsyncGenerator<SDKMessage> {
	const check = (used: unknown) => {
		// "<synthetic>" is Claude Code's own message, like an API error; the result says what went wrong.
		if (typeof used !== "string" || used === "<synthetic>" || plain(used) === plain(model)) return;
		throw new Error(`Claude Code answered with ${used} instead of ${model}, so the reply wasn't used`);
	};
	let complete = false;
	for await (const msg of messages) {
		complete ||= msg.type === "result";
		if (msg.type === "system" && msg.subtype === "init") {
			check(msg.model);
			if (typeof msg.effort === "string" && msg.effort !== effort) {
				throw new Error(`Claude Code would run at effort ${msg.effort} instead of ${effort}, so nothing was used`);
			}
		} else if (msg.type === "system" && msg.subtype === "model_refusal_fallback") {
			check(msg.fallback_model);
		} else if (msg.type === "stream_event" && msg.parent_tool_use_id === null && msg.event.type === "message_start") {
			check(msg.event.message.model);
		} else if (msg.type === "assistant" && msg.parent_tool_use_id === null) {
			check(msg.message.model);
		}
		yield msg;
	}
	if (!complete && !signal.aborted) throw new Error("Claude Code ended before the reply was complete");
}

export function createClaudeRunner({ root, query, info }: { root: string; query: QueryFn; info: () => Promise<ClaudeInfo> }): AgentRunner {
	return {
		provider: "claude",
		async run(input) {
			const { setting, role, conversation, abort, onDelta, onReset } = input;
			const model = (await info()).find(setting.model);
			if (!model) return { text: "", outcome: "error", error: `Claude Code has no model '${setting.model}'` };
			const abortController = new AbortController();
			const stop = () => abortController.abort();
			if (abort.aborted) return { text: "", outcome: "stopped" };
			abort.addEventListener("abort", stop, { once: true });
			try {
				const { sdkSessionId, ...result } = await runTurn({
					prompt: turnPrompt(input),
					options: {
						...lockedOptions({ root, model: setting.model, role, resume: conversation?.id, abortController }),
						effort: setting.effort,
						maxTurns: MAX_TURNS,
						env: environment(),
					},
					query: (params) => onlyOn(query(params), model.resolved, setting.effort, abortController.signal),
					onDelta,
					onReset,
				});
				return { ...result, ...(sdkSessionId ? { conversationId: sdkSessionId } : {}) };
			} finally {
				abort.removeEventListener("abort", stop);
				// Ends a query that was left halfway, as after a switched model.
				stop();
			}
		},
	};
}
