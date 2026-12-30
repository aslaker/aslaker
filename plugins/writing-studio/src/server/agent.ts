// What every Claude agent of the studio runs under: the lockdown, the read
// gate, and one streamed turn. The SDK's query() is passed in, so this file
// loads nothing at runtime and tests can stub the model.
import { realpath } from "node:fs/promises";
import path from "node:path";

import type { CanUseTool, Options, PermissionResult, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** The SDK's query(), or a stub with the same shape. */
export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** The only built-in tools an agent gets. Only the server writes files. */
export const READ_TOOLS = ["Read", "Glob", "Skill"];

/**
 * Reads no agent may make, as permission rules. Claude Code may allow
 * reads inside `cwd` without asking canUseTool, so these carry the secrets.
 */
export const READ_DENY_RULES = ["Read(./.dev.vars*)", "Read(./.env*)", "Read(./.wrangler/**)"];

export const VOICE = `Before you do anything else, load the writing-style skill and follow it: VOICE.md for how Adam writes, LEARNED.md for what his edits have taught, and SAMPLES.md for examples. Where they disagree with the skill's SKILL.md, VOICE.md wins.`;

/** Said to every agent. A Codex agent can't read files either, so its prompt swaps this and VOICE. */
export const READ_ONLY = "You can read files in this repo but not change them.";

export const COMMENTER = `Reply to Adam with comments only, in at most 150 words. Never rewrite the post or hand back a new version: the Drafter is the only one who writes it. Quote a phrase when you point at it.

${READ_ONLY}`;

const deny = (message: string): PermissionResult => ({ behavior: "deny", message });
const allow: PermissionResult = { behavior: "allow" };

/** True for a path under `.wrangler/`, or a `.dev.vars*` or `.env*` file, anywhere in the repo. */
const isSecretPath = (rel: string) =>
	rel.split(/[\\/]/).some((part) => part === ".wrangler" || part.startsWith(".dev.vars") || part.startsWith(".env"));

/** `target` relative to `root`, or null when it isn't inside root. */
function inside(root: string, target: string): string | null {
	const rel = path.relative(root, target);
	if (rel === "") return ".";
	if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
	return rel;
}

/** Checks a path both as written and with symlinks resolved. Null means it's fine. */
async function pathProblem(root: string, p: string): Promise<string | null> {
	const abs = path.resolve(root, p);
	const realRoot = await realpath(root).catch(() => root);
	const real = await realpath(abs).catch(() => null);
	for (const [base, target] of [[root, abs], ...(real ? [[realRoot, real]] : [])] as const) {
		const rel = inside(base, target);
		if (rel === null) return `${p} is outside the repo. Read files inside it only.`;
		if (isSecretPath(rel)) return `${p} holds secrets. The Writing Studio doesn't let agents read it.`;
	}
	return null;
}

/**
 * canUseTool for every agent: Read of a file inside the repo that isn't a
 * secret, and Glob inside the repo with a relative pattern. Everything else
 * is denied.
 */
export function readGate(root: string): CanUseTool {
	return async (toolName, input) => {
		if (toolName === "Read") {
			const file = input.file_path;
			if (typeof file !== "string" || !file) return deny("Read needs a file_path.");
			const problem = await pathProblem(root, file);
			return problem ? deny(problem) : allow;
		}
		if (toolName === "Glob") {
			const dir = input.path ?? root;
			if (typeof dir !== "string") return deny("Glob's path has to be a folder in the repo.");
			const problem = await pathProblem(root, dir);
			if (problem) return deny(problem);
			const pattern = input.pattern;
			if (typeof pattern !== "string" || !pattern) return deny("Glob needs a pattern.");
			if (path.isAbsolute(pattern) || pattern.split(/[\\/]/).includes("..")) {
				return deny("Use a relative Glob pattern without .. so it stays inside the repo.");
			}
			return allow;
		}
		return deny(`The Writing Studio only lets agents read. ${toolName} isn't allowed.`);
	};
}

/**
 * What every studio agent runs under: Read,
 * Glob and Skill, secrets unreadable, no MCP, no connectors, no hooks. See
 * adr-agent-lockdown.md before changing a line.
 */
export function lockedOptions({
	root,
	model,
	role,
	resume,
	abortController,
}: {
	root: string;
	model: string;
	role: string;
	resume?: string;
	abortController: AbortController;
}): Options {
	return {
		cwd: root,
		settingSources: ["project"],
		skills: ["writing-style"],
		model,
		strictMcpConfig: true,
		mcpServers: {},
		// Hooks off keeps the project's bmad-loop relay hooks from firing for studio agents.
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
		tools: [...READ_TOOLS],
		allowedTools: ["Skill"],
		disallowedTools: [...READ_DENY_RULES],
		canUseTool: readGate(root),
		includePartialMessages: true,
		systemPrompt: { type: "preset", preset: "claude_code", append: role },
		abortController,
		...(resume ? { resume } : {}),
	};
}

export interface TurnResult {
	/** The text of the agent's last message, or what streamed before a stop or error. */
	text: string;
	sdkSessionId?: string;
	outcome: "done" | "stopped" | "error";
	error?: string;
	/** The query's cost as the SDK reported it, when a result arrived. */
	costUsd?: number;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Runs one query and streams the main agent's text. A new assistant message
 * (after a tool call, say) starts the text over, so only the last message
 * becomes the reply.
 */
export async function runTurn({
	prompt,
	options,
	query,
	onDelta,
	onReset,
}: {
	prompt: string;
	options: Options;
	query: QueryFn;
	onDelta: (text: string) => void;
	onReset: () => void;
}): Promise<TurnResult> {
	const signal = options.abortController?.signal;
	let text = "";
	let sdkSessionId: string | undefined;
	let costUsd: number | undefined;
	const end = (outcome: TurnResult["outcome"], error?: string): TurnResult => ({
		text,
		sdkSessionId,
		outcome,
		...(error === undefined ? {} : { error }),
		...(costUsd === undefined ? {} : { costUsd }),
	});

	try {
		for await (const msg of query({ prompt, options })) {
			if ("session_id" in msg && typeof msg.session_id === "string" && msg.session_id) {
				sdkSessionId = msg.session_id;
			}
			if (msg.type === "stream_event") {
				if (msg.parent_tool_use_id !== null) continue;
				const event = msg.event;
				if (event.type === "message_start") {
					text = "";
					onReset();
				} else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
					text += event.delta.text;
					onDelta(event.delta.text);
				}
			} else if (msg.type === "result") {
				if (typeof msg.total_cost_usd === "number") costUsd = msg.total_cost_usd;
				if (msg.subtype !== "success") {
					return end("error", msg.errors?.join("\n") || `The agent stopped with ${msg.subtype}`);
				}
				if (msg.is_error) return end("error", msg.result || "The agent reported an error");
			}
		}
	} catch (err) {
		if (signal?.aborted) return end("stopped");
		return end("error", errorText(err));
	}
	return signal?.aborted ? end("stopped") : end("done");
}
