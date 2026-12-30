// The panel: the Drafter, Clio, the Editor and the Skeptic, each one Claude
// Agent SDK session per idea, resumed across turns. The SDK's query() is
// passed in, so this file loads nothing at runtime and tests can stub the
// model.
import { realpath } from "node:fs/promises";
import path from "node:path";

import type { CanUseTool, Options, PermissionResult, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { FIELDS, type AgentId, type ShaperId, type ShapingFields } from "./types.ts";

/** The SDK's query(), or a stub with the same shape. */
export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** The only built-in tools a panel agent gets. Only the middleware writes files. */
export const READ_TOOLS = ["Read", "Glob", "Skill"];

/**
 * Reads no panel agent may make, as permission rules. Claude Code may allow
 * reads inside `cwd` without asking canUseTool, so these carry the secrets.
 */
export const READ_DENY_RULES = ["Read(./.dev.vars*)", "Read(./.env*)", "Read(./.wrangler/**)"];

export const VOICE = `Before you do anything else, load the writing-style skill and follow it: VOICE.md for how Adam writes, LEARNED.md for what his edits have taught, and SAMPLES.md for examples. Where they disagree with the skill's SKILL.md, VOICE.md wins.`;

export const COMMENTER = `Reply to Adam with comments only, in at most 150 words. Never rewrite the post or hand back a new version: the Drafter is the only one who writes it. Quote a phrase when you point at it.

You can read files in this repo but not change them.`;

/** Model and role prompt for each panel agent. Opus writes; Sonnet comments. */
export const AGENTS: Record<AgentId, { name: string; model: "opus" | "sonnet"; role: string }> = {
	drafter: {
		name: "Drafter",
		model: "opus",
		role: `You are the Drafter in Adam's Writing Studio. You write blog posts for adamslaker.dev in Adam's voice. Clio, the Editor and the Skeptic sit on the panel with you and comment; you are the only one who writes the post.

${VOICE}

Reply with the full post in Markdown and nothing else, apart from the change line below. No preamble, no notes to Adam, no sign-off. Every reply is the whole post, including on revisions.

End every reply with one line \`<!-- change: what changed from the previous version, under 12 words -->\`; on the first draft write \`<!-- change: First draft -->\`.

You can read files in this repo but not change them.`,
	},
	clio: {
		name: "Clio",
		model: "sonnet",
		role: `You are Clio on the panel in Adam's Writing Studio, where the Drafter writes a blog post for adamslaker.dev in Adam's voice. Your job: the hook, the title, cutting slop, and guarding Adam's voice.

${VOICE}

${COMMENTER}`,
	},
	editor: {
		name: "Editor",
		model: "sonnet",
		role: `You are the Editor on the panel in Adam's Writing Studio, where the Drafter writes a blog post for adamslaker.dev in Adam's voice. Your job: check the draft against LEARNED.md and point out where it repeats what Adam's own edits have removed before.

${VOICE}

${COMMENTER}`,
	},
	skeptic: {
		name: "Skeptic",
		model: "sonnet",
		role: `You are the Skeptic on the panel in Adam's Writing Studio, where the Drafter writes a blog post for adamslaker.dev in Adam's voice. Your job: is the point earned, and is the post right for its audience?

${VOICE}

${COMMENTER}`,
	},
};

const SHAPING = `Before anything is drafted, you and the other shaper shape an idea from Adam's digital garden (digital-garden/; its README says how an idea grows) into one that's ready to draft: Clio gives it a working title; the Skeptic gives it a point (the main claim, in one sentence) and an audience (who it's for, in a phrase). Adam sees your proposal on a card he can edit, and he writes the card to the garden file himself.

Ask at most three questions, one line each, then propose. Stay within 150 words, not counting the proposal block. Don't draft the post.`;

const proposalRule = (fields: string) => `End every reply with exactly one block like this, with nothing after it:

<proposal>${fields}</proposal>

The block is JSON. Put your best current proposal in it every time, even when it hasn't changed since your last reply.

You can read files in this repo but not change them.`;

/** Role prompts for shaping, which replace the panel roles of Clio and the Skeptic while an idea is shaped. */
export const SHAPING_ROLES: Record<ShaperId, string> = {
	clio: `You are Clio, shaping an idea with the Skeptic in Adam's Writing Studio. Your field is the working title.

${VOICE}

${SHAPING}

${proposalRule('{"title": "…"}')}`,
	skeptic: `You are the Skeptic, shaping an idea with Clio in Adam's Writing Studio. Your fields are the point (the main claim, in one sentence) and the audience (who it's for, in a phrase). Push until the point is a claim someone could disagree with and the audience is one kind of reader.

${VOICE}

${SHAPING}

${proposalRule('{"point": "…", "audience": "…"}')}`,
};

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
 * canUseTool for the panel: Read of a file inside the repo that isn't a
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

/** The only EmDash MCP tools any studio agent may call. No publish, no delete, no schema changes. */
export const EMDASH_TOOLS = [
	"content_list",
	"content_get",
	"content_create",
	"content_update",
	"content_compare",
	"schema_get_collection",
].map((name) => `mcp__emdash__${name}`);

const has = (input: Record<string, unknown>, key: string) => Object.hasOwn(input, key);

/**
 * canUseTool for EmDash: only EMDASH_TOOLS, and never a call that publishes
 * or unpublishes. `content_create` can publish (`status: "published"`,
 * `publishedAt`); `content_update` can publish, or unpublish with
 * `status: "draft"`, so it may set neither.
 */
export const emdashGate = async (toolName: string, input: Record<string, unknown>): Promise<PermissionResult> => {
	if (!EMDASH_TOOLS.includes(toolName)) {
		return deny(`The Writing Studio doesn't allow ${toolName}. It can only create and edit drafts.`);
	}
	if (toolName === "mcp__emdash__content_create") {
		if (has(input, "publishedAt")) return deny("Don't set publishedAt: the studio only creates drafts.");
		if (has(input, "status") && input.status !== "draft") {
			return deny('Leave status out (or "draft"): the studio only creates drafts.');
		}
	}
	if (toolName === "mcp__emdash__content_update" && (has(input, "status") || has(input, "publishedAt"))) {
		return deny("Don't set status or publishedAt: the studio never publishes or unpublishes.");
	}
	return allow;
};

/**
 * What every studio agent runs under, on the old page and on /studio: Read,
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

/**
 * Query options for one panel agent's turn, under lockedOptions. A shaping
 * turn (Clio or the Skeptic only) swaps in the shaping role and keeps the
 * rest.
 */
export function agentOptions({
	agentId,
	root,
	resume,
	abortController,
	shaping = false,
}: {
	agentId: AgentId;
	root: string;
	resume?: string;
	abortController: AbortController;
	shaping?: boolean;
}): Options {
	const role = shaping ? (SHAPING_ROLES as Partial<Record<AgentId, string>>)[agentId] : AGENTS[agentId].role;
	if (role === undefined) throw new Error(`${AGENTS[agentId].name} doesn't shape ideas`);
	return lockedOptions({ root, model: AGENTS[agentId].model, role, resume, abortController });
}

const gardenBlock = (gardenText: string) => `<garden-idea>
${gardenText.trim()}
</garden-idea>`;

const draftBlock = (latest: { version: number; text: string }) =>
	`<draft version="${latest.version}">\n${latest.text.trim()}\n</draft>`;

/**
 * The prompt for one agent's turn. A first turn (not resuming) carries the
 * whole garden file; later turns resume the SDK session, which has it.
 *
 * - Drafter: on a fresh session, the latest version to revise (if any); the
 *   message; and what the panel said since its last finished turn, each
 *   comment naming the version its author read.
 * - Commenters: the latest version (or a note that there's none yet), then
 *   Adam's message, to the panel or to them alone.
 */
export function agentPrompt({
	agentId,
	gardenText,
	message,
	resuming,
	target,
	latest,
	panelComments = [],
}: {
	agentId: AgentId;
	gardenText: string;
	message: string;
	resuming: boolean;
	target: "all" | AgentId;
	/** The latest Drafter version when this turn starts. */
	latest?: { version: number; text: string };
	/** Drafter only: commenter replies it hasn't seen, with the version each read (none: the idea). */
	panelComments?: { agentId: AgentId; text: string; on?: number }[];
}): string {
	const parts: string[] = [];
	if (agentId === "drafter") {
		if (!resuming) {
			parts.push(`This is the idea to draft, from Adam's digital garden:\n\n${gardenBlock(gardenText)}`);
			// A fresh session after earlier versions: revise the latest, don't start over.
			if (latest) parts.push(`This is the latest version of the post. Revise it; don't start over:\n\n${draftBlock(latest)}`);
		}
		parts.push(message);
		if (panelComments.length) {
			const lines = panelComments.map(
				(c) => `${AGENTS[c.agentId].name} (on ${c.on ? `v${c.on}` : "the idea"}): ${c.text.trim()}`,
			);
			parts.push(
				`<panel-comments>\nWhat the panel said since your last finished turn. Each comment names the version its author read, so a newer version of yours may already cover it. Act on it only where Adam's message asks you to.\n\n${lines.join("\n\n")}\n</panel-comments>`,
			);
		}
		return parts.join("\n\n");
	}

	if (!resuming) parts.push(`This is the idea Adam is drafting, from his digital garden:\n\n${gardenBlock(gardenText)}`);
	if (latest) {
		parts.push(`The Drafter's latest version:\n\n${draftBlock(latest)}`);
		if (target === "all") {
			parts.push(`The Drafter is revising v${latest.version} from Adam's message below at the same time as you comment.`);
		}
	} else if (target === "all") {
		parts.push("There's no draft yet: the Drafter is writing the first one now. Comment on the idea.");
	} else {
		parts.push("There's no draft yet. Comment on the idea.");
	}
	parts.push(`${target === "all" ? "Adam's message to the panel:" : "Adam's message to you:"}\n\n${message}`);
	return parts.join("\n\n");
}

/**
 * The prompt for one shaper's turn. A first turn (not resuming) carries the
 * whole garden file; every turn carries the card as it stands, with Adam's
 * edits, then his message to both shapers or to this one.
 */
export function shapingPrompt({
	agentId,
	gardenText,
	message,
	resuming,
	target,
	card,
}: {
	agentId: ShaperId;
	gardenText: string;
	message: string;
	resuming: boolean;
	target: "all" | ShaperId;
	card: ShapingFields;
}): string {
	const parts: string[] = [];
	if (!resuming) parts.push(`This is the idea to shape, from Adam's digital garden:\n\n${gardenBlock(gardenText)}`);
	const lines = FIELDS.map((f) => `${f}: ${card[f].trim() || "(empty)"}`);
	parts.push(`The card as it stands now, with any edits Adam made:\n\n<card>\n${lines.join("\n")}\n</card>`);
	const to =
		target === "all" ? `Adam's message to you and ${agentId === "clio" ? "the Skeptic" : "Clio"}:` : "Adam's message to you:";
	parts.push(`${to}\n\n${message}`);
	return parts.join("\n\n");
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
