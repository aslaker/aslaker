// The hand-off agent: one Sonnet query that creates the EmDash draft through
// the site MCP server. It gets no built-in tools, no project settings and only
// the `emdash` server, and its gate allows exactly the one content_create the
// middleware expects, so the post matches the first-draft file.
import type { CanUseTool, Options, PermissionResult } from "@anthropic-ai/claude-agent-sdk";

import { emdashGate, type QueryFn } from "./agent.ts";

/** What the hand-off has to create. */
export interface Expected {
	title: string;
	/** The post's slug, the same as the first-draft file's name. */
	slug: string;
	/** The post body: the pinned version as emdashBody gives it. */
	body: string;
}

export type HandOffResult =
	| { ok: true; postId: string; slug: string; status?: string }
	| { ok: false; error: string };

const CREATE = "mcp__emdash__content_create";

/**
 * The post body for EmDash: the pinned version without a first line that's
 * a `# ` heading, since the title field carries the title.
 */
export function emdashBody(markdown: string): string {
	const text = markdown.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "");
	const [first, ...rest] = text.split("\n");
	return (/^# /.test(first ?? "") ? rest.join("\n") : text).trim();
}

const normalize = (s: string) => s.replace(/\r\n?/g, "\n").trim();

/** The exact content_create input the hand-off asks for. */
export const createInput = (expected: Expected) => ({
	collection: "posts",
	slug: expected.slug,
	data: { title: expected.title, content: expected.body },
});

export function handoffPrompt(expected: Expected): string {
	return `Create one draft post in EmDash. Call the ${CREATE} tool once, with exactly this input (JSON) and nothing added or changed:

${JSON.stringify(createInput(expected))}

Rules:
- Pass data.content exactly as given, as one Markdown string. EmDash converts it.
- Don't set status, publishedAt or any other field. The post has to stay a draft.
- Create one post only. Don't call any other tool that changes content.
- If the tool answers with an error, reply with the error and stop. Don't try again with a different slug or title.
- When it succeeds, reply with the post's id and slug.`;
}

const deny = (message: string): PermissionResult => ({ behavior: "deny", message });
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * canUseTool for the hand-off: emdashGate, plus content_create only with the
 * expected collection, slug, title and body and no other keys (status may be
 * "draft"), and no content_update at all. Deny messages say what to fix.
 */
export function handoffGate(expected: Expected): CanUseTool {
	return async (toolName, input) => {
		const base = await emdashGate(toolName, input);
		if (base.behavior === "deny") return base;
		if (toolName === "mcp__emdash__content_update") {
			return deny("The hand-off only creates the post. Don't update it.");
		}
		if (toolName !== CREATE) return base;

		const extra = Object.keys(input).filter((k) => !["collection", "slug", "data", "status"].includes(k));
		if (extra.length) return deny(`Remove ${extra.join(", ")}: send only collection, slug and data.`);
		if (input.collection !== "posts") return deny('Set collection to "posts".');
		if (input.slug !== expected.slug) return deny(`Set slug to "${expected.slug}".`);
		const data = input.data;
		if (!isObject(data)) return deny("Set data to an object with title and content.");
		const keys = Object.keys(data).sort();
		if (keys.join() !== "content,title") return deny("data has to have exactly two fields: title and content.");
		if (data.title !== expected.title) return deny(`Set data.title to ${JSON.stringify(expected.title)}.`);
		if (typeof data.content !== "string" || normalize(data.content) !== normalize(expected.body)) {
			return deny("data.content has to be exactly the post body from the prompt, as one Markdown string, unchanged.");
		}
		return base;
	};
}

/** Query options for the hand-off: Sonnet, no built-in tools, only the site MCP server. */
export function handoffOptions({
	root,
	mcpUrl,
	token,
	expected,
	abortController,
}: {
	root: string;
	mcpUrl: string;
	token: string;
	expected: Expected;
	abortController: AbortController;
}): Options {
	return {
		model: "sonnet",
		cwd: root,
		// No project settings, so no permission rule there can widen its tools.
		settingSources: [],
		tools: [],
		allowedTools: [],
		strictMcpConfig: true,
		mcpServers: {
			emdash: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` }, alwaysLoad: true },
		},
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
		maxTurns: 10,
		canUseTool: handoffGate(expected),
		abortController,
	};
}

/** The text of a tool_result's content: a string or text blocks. */
function resultText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((b) => (isObject(b) && b.type === "text" && typeof b.text === "string" ? b.text : ""))
		.join("");
}

/** The post in a content_create result: `{ item: {id, slug} }` or the item itself. */
function postFrom(text: string): { postId: string; slug: string; status?: string } | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isObject(parsed)) return null;
	const item = isObject(parsed.item) ? parsed.item : parsed;
	if (typeof item.id !== "string" || !item.id || typeof item.slug !== "string" || !item.slug) return null;
	return { postId: item.id, slug: item.slug, ...(typeof item.status === "string" ? { status: item.status } : {}) };
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Runs the hand-off agent. Success needs a content_create tool result that
 * names the post; once one arrives, a later failure (a stop, a crash) can't
 * undo it, so the caller records the post and never creates a second one.
 */
export async function runHandOff({
	prompt,
	options,
	query,
}: {
	prompt: string;
	options: Options;
	query: QueryFn;
}): Promise<HandOffResult> {
	const createIds = new Set<string>();
	let post: { postId: string; slug: string; status?: string } | null = null;
	let lastText = "";
	let toolError: string | undefined;
	let resultError: string | undefined;

	try {
		for await (const msg of query({ prompt, options })) {
			if (msg.type === "assistant" && msg.parent_tool_use_id === null) {
				for (const block of msg.message.content) {
					if (block.type === "tool_use" && block.name === CREATE) createIds.add(block.id);
					else if (block.type === "text" && block.text.trim()) lastText = block.text.trim();
				}
			} else if (msg.type === "user") {
				const content = msg.message.content;
				if (!Array.isArray(content)) continue;
				for (const block of content) {
					if (!isObject(block) || block.type !== "tool_result") continue;
					if (typeof block.tool_use_id !== "string" || !createIds.has(block.tool_use_id)) continue;
					const text = resultText(block.content);
					if (block.is_error) {
						toolError = text || "content_create failed";
						continue;
					}
					const found = postFrom(text);
					if (found) post ??= found;
					else toolError = `content_create answered without a post id and slug: ${text.slice(0, 200)}`;
				}
			} else if (msg.type === "result") {
				if (msg.subtype !== "success") {
					resultError = msg.errors?.join("\n") || `The hand-off agent stopped with ${msg.subtype}`;
				} else if (msg.is_error) {
					resultError = msg.result || "The hand-off agent reported an error";
				}
			}
		}
	} catch (err) {
		resultError ??= errorText(err);
	}
	if (post) return { ok: true, ...post };
	return {
		ok: false,
		error: resultError ?? toolError ?? (lastText || "The hand-off agent finished without creating the post"),
	};
}
