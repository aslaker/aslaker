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
 * EmDash can create the post before its result arrives (a stop, a dropped
 * connection), so a failure here doesn't mean there's no post: the caller
 * looks the slug up with lookupPost and finishes from what it finds.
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

/**
 * The EmDash origin an EMDASH_URL value names: http(s), with no path, query,
 * fragment or credentials ("https://adamslaker.dev/" is fine). Null when the
 * value isn't one. The value itself never goes into an error message.
 */
export function emdashBase(value: string): string | null {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;
	if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
	return url.origin;
}

/** The MCP endpoint of the EmDash at `base`. */
export const mcpUrlOf = (base: string) => `${base}/_emdash/api/mcp`;

/** A post as content_get gives it, with what the hand-off compares. */
export interface FoundPost {
	postId: string;
	slug: string;
	status?: string;
	title?: string;
}

export type Lookup = { found: false } | { found: true; post: FoundPost };

const LOOKUP_TIMEOUT_MS = 15_000;

/** The JSON-RPC message answering `id`, from a JSON body or server-sent events. */
function rpcAnswer(text: string, id: number): Record<string, unknown> | null {
	const candidates: unknown[] = [];
	const trimmed = text.trim();
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		try {
			candidates.push(JSON.parse(trimmed));
		} catch {
			return null;
		}
	} else {
		// Server-sent events: one JSON message per event, on its data lines.
		for (const event of text.replace(/\r\n?/g, "\n").split("\n\n")) {
			const data = event
				.split("\n")
				.filter((l) => l.startsWith("data:"))
				.map((l) => l.slice(5).replace(/^ /, ""))
				.join("\n");
			if (!data) continue;
			try {
				candidates.push(JSON.parse(data));
			} catch {
				// Not JSON: skip it.
			}
		}
	}
	const all = candidates.flatMap((c) => (Array.isArray(c) ? c : [c]));
	return (all.find((m) => isObject(m) && m.id === id && ("result" in m || "error" in m)) as Record<string, unknown>) ?? null;
}

/**
 * Looks the post with `slug` up in EmDash: one read-only content_get on
 * posts, sent as a single stateless JSON-RPC call (no MCP session). Answers
 * found or not found, and throws on anything else (a status that isn't 2xx,
 * a network error, an answer it can't read). Error messages never carry the
 * token.
 */
export async function lookupPost({
	mcpUrl,
	token,
	slug,
	fetch: fetchFn,
	signal,
}: {
	mcpUrl: string;
	token: string;
	slug: string;
	fetch: typeof fetch;
	signal?: AbortSignal;
}): Promise<Lookup> {
	const id = 1;
	const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
	const res = await fetchFn(mcpUrl, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		// Hard-coded: the middleware's own call only ever reads one post.
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: { name: "content_get", arguments: { collection: "posts", id: slug } },
		}),
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`EmDash answered ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`);
	const answer = rpcAnswer(text, id);
	if (!answer) throw new Error(`EmDash's answer wasn't a JSON-RPC result: ${text.slice(0, 200)}`);
	if (isObject(answer.error)) {
		const message = typeof answer.error.message === "string" ? answer.error.message : "unknown error";
		throw new Error(`EmDash answered with an error: ${message}`);
	}
	const toolResult = isObject(answer.result) ? answer.result : {};
	const body = resultText(toolResult.content);
	if (toolResult.isError) {
		if (body.includes("[NOT_FOUND]")) return { found: false };
		throw new Error(body.slice(0, 300) || "content_get failed");
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		throw new Error(`content_get answered with something other than JSON: ${body.slice(0, 200)}`);
	}
	const item = isObject(parsed) && isObject(parsed.item) ? parsed.item : null;
	if (!item || typeof item.id !== "string" || !item.id || typeof item.slug !== "string") {
		throw new Error(`content_get answered without a post id and slug: ${body.slice(0, 200)}`);
	}
	const data = isObject(item.data) ? item.data : {};
	return {
		found: true,
		post: {
			postId: item.id,
			slug: item.slug,
			...(typeof item.status === "string" ? { status: item.status } : {}),
			...(typeof data.title === "string" ? { title: data.title } : {}),
		},
	};
}

/** Whether a looked-up post is this hand-off's draft: same slug and title, still a draft. */
export const isHandOffDraft = (post: FoundPost, expected: Pick<Expected, "slug" | "title">) =>
	post.slug === expected.slug && post.status === "draft" && post.title === expected.title;
