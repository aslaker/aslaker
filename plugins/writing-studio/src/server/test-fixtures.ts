// Test helpers: a throwaway repo with a digital garden, and stub SDK messages.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { RunResult, Runner } from "./pr.ts";

const idea = (front: string, seed: string, notes = "") =>
	`---\n${front}\n---\n\n## Seed\n\n${seed}\n\n## Notes\n\n${notes}\n`;

/** Five ideas, plus the README and template the studio has to skip. */
export const GARDEN: Record<string, string> = {
	"teaching-an-agent-my-voice.md": idea(
		"stage: growing\nplanted: 2026-12-11\ntended: 2026-12-11\ntitle: Teaching an agent my voice\npoint:\naudience:\npost:",
		"An agent learns my voice better from my edits than from rules.",
		"### The problem\n\n- Voice rules overcorrect.",
	),
	"two-way-doors-in-practice.md": idea(
		"stage: seed\nplanted: 2026-12-10\ntended: 2026-12-11\ntitle:\npoint:\naudience:\npost:",
		'Auto-merge whatever is low risk and easy to roll back, and ask "who gets hurt?"',
	),
	"good-architects.md": idea(
		"stage: ready\nplanted: 2026-12-13\ntended: 2026-12-14\ntitle: Good architects, not good architecture\npoint: Architecture holds up because someone keeps making good calls.\naudience: Senior engineers stepping into architect roles\npost:",
		"It's not about good architecture, it's about a good architect.",
	),
	"why-emdash.md": idea(
		"stage: published\nplanted: 2026-12-01\ntended: 2026-12-09\ntitle: Why I moved the blog to EmDash\npoint: A CMS I can extend beats one I fight.\naudience: Developers running a personal site\npost: why-i-moved-the-blog-to-emdash",
		"I moved the blog to EmDash.",
	),
	"static-today-editable-tomorrow.md": idea(
		"stage: seed\nplanted: 2026-12-10\ntended: 2026-12-10\ntitle:\npoint:\naudience:\npost:",
		"A static site turns every small edit into a paid hour.",
	),
	"README.md": "# Digital garden\n\nBlog ideas.\n",
	"_template.md": idea("stage: seed\nplanted: YYYY-MM-DD\ntended: YYYY-MM-DD\ntitle:\npoint:\naudience:\npost:", "One sentence."),
};

export const DRAFTS: Record<string, string> = {
	"attention-is-the-currency-now.md":
		'---\ntitle: "Attention is the currency now"\ncreated: 2026-12-10\nsource: test\n---\n\n# Attention is the currency now\n\nMy attention runs out first.\n',
	"the-patterns-didnt-change.md":
		"---\ntitle: \"The patterns didn't change. The speed did.\"\ncreated: 2026-12-08\nsource: test\n---\n\nShort one.\n",
	"README.md": "# Blog post first drafts\n",
};

/** A temp repo root with digital-garden/ and blog-drafts/. Call `cleanup` after. */
export async function makeRepo(extraGarden: Record<string, string> = {}) {
	const root = await mkdtemp(path.join(tmpdir(), "writing-studio-"));
	await mkdir(path.join(root, "digital-garden"));
	await mkdir(path.join(root, "blog-drafts"));
	for (const [name, text] of Object.entries({ ...GARDEN, ...extraGarden })) {
		await writeFile(path.join(root, "digital-garden", name), text);
	}
	for (const [name, text] of Object.entries(DRAFTS)) {
		await writeFile(path.join(root, "blog-drafts", name), text);
	}
	return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

// Stub SDK messages, with only the fields the studio reads.
const asMessage = (m: object) => m as unknown as SDKMessage;

export const systemInit = (sessionId: string) =>
	asMessage({ type: "system", subtype: "init", session_id: sessionId });

export const messageStart = (sessionId: string, parent: string | null = null) =>
	asMessage({
		type: "stream_event",
		parent_tool_use_id: parent,
		session_id: sessionId,
		event: { type: "message_start", message: {} },
	});

export const textDelta = (sessionId: string, text: string, parent: string | null = null) =>
	asMessage({
		type: "stream_event",
		parent_tool_use_id: parent,
		session_id: sessionId,
		event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
	});

export const result = (sessionId: string, subtype = "success", extra: object = {}) =>
	asMessage({ type: "result", subtype, session_id: sessionId, is_error: false, result: "", errors: [], ...extra });

/** A main-agent assistant message with a text block and/or a tool call. */
export const assistant = (
	sessionId: string,
	blocks: ({ text: string } | { toolUse: { id: string; name: string; input: object } })[],
	parent: string | null = null,
) =>
	asMessage({
		type: "assistant",
		parent_tool_use_id: parent,
		session_id: sessionId,
		message: {
			role: "assistant",
			content: blocks.map((b) =>
				"text" in b
					? { type: "text", text: b.text }
					: { type: "tool_use", id: b.toolUse.id, name: b.toolUse.name, input: b.toolUse.input },
			),
		},
	});

/** The user message carrying a tool's result, as MCP results arrive: text blocks. */
export const toolResult = (sessionId: string, toolUseId: string, text: string, isError = false) =>
	asMessage({
		type: "user",
		parent_tool_use_id: null,
		session_id: sessionId,
		message: {
			role: "user",
			content: [
				{ type: "tool_result", tool_use_id: toolUseId, content: [{ type: "text", text }], ...(isError ? { is_error: true } : {}) },
			],
		},
	});

/** The SDK messages of a hand-off agent that calls content_create and gets `answer` back. */
export const handOffReply = (answer: string, { isError = false, id = "toolu_create" } = {}) => [
	systemInit("sdk-handoff"),
	assistant("sdk-handoff", [{ toolUse: { id, name: "mcp__emdash__content_create", input: {} } }]),
	toolResult("sdk-handoff", id, answer, isError),
	assistant("sdk-handoff", [{ text: isError ? `The tool failed: ${answer}` : "Created the post." }]),
	result("sdk-handoff", "success", { total_cost_usd: 0.02 }),
];

/** EmDash's content_create answer: `{ item }` as JSON text. */
export const createdPost = (id: string, slug: string, status = "draft") =>
	JSON.stringify({ item: { id, slug, status, data: { title: "x" } } }, null, 2);

/** Resolves when `signal` aborts, by rejecting like the SDK does. */
export const untilAborted = (signal: AbortSignal | undefined) =>
	new Promise<never>((_, reject) => {
		const fail = () => reject(Object.assign(new Error("Operation aborted"), { name: "AbortError" }));
		if (signal?.aborted) fail();
		else signal?.addEventListener("abort", fail, { once: true });
	});

/** A post the fake EmDash holds, by slug. */
export interface FakePost {
	id: string;
	status?: string;
	title?: string;
	updatedAt?: string;
}

/**
 * A stand-in for EmDash, as a fetch. Its MCP endpoint: content_get finds the
 * posts in `posts` by slug and answers NOT_FOUND for the rest, in JSON or as
 * server-sent events. Its REST list, `GET …/_emdash/api/content/posts?status=…`:
 * the posts with that status (all of them for `status=all` or none given).
 * `fail` makes the next calls fail instead: an HTTP status, or an error to
 * throw (a network failure). A GET's call has an empty body.
 */
export function fakeEmdash({ sse = false } = {}) {
	const posts = new Map<string, FakePost>();
	const calls: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
	const state: { fail?: number | Error } = {};
	const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const method = (init?.method ?? "GET").toUpperCase();
		if (method === "GET") {
			const url = new URL(String(input));
			calls.push({ url: String(input), method, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: {} });
			if (state.fail instanceof Error) throw state.fail;
			if (typeof state.fail === "number") return new Response("Unauthorized", { status: state.fail });
			if (url.pathname !== "/_emdash/api/content/posts") return new Response("Not found", { status: 404 });
			const status = url.searchParams.get("status");
			const items = [...posts].flatMap(([slug, p]) => {
				const s = p.status ?? "draft";
				if (status && status !== "all" && s !== status) return [];
				return [{ id: p.id, slug, status: s, data: { title: p.title }, ...(p.updatedAt ? { updatedAt: p.updatedAt } : {}) }];
			});
			return Response.json({ success: true, data: { items } });
		}
		const body = JSON.parse(String(init?.body)) as {
			id: number;
			params: { name: string; arguments: { collection: string; id: string } };
		};
		calls.push({
			url: String(input),
			method,
			headers: Object.fromEntries(new Headers(init?.headers).entries()),
			body: body as unknown as Record<string, unknown>,
		});
		if (state.fail instanceof Error) throw state.fail;
		if (typeof state.fail === "number") return new Response("Unauthorized", { status: state.fail });
		const post = posts.get(body.params.arguments.id);
		const toolResult = post
			? {
					content: [
						{
							type: "text",
							text: JSON.stringify({
								item: { id: post.id, slug: body.params.arguments.id, status: post.status ?? "draft", data: { title: post.title } },
								_rev: "rev1",
							}),
						},
					],
				}
			: { content: [{ type: "text", text: `[NOT_FOUND] Content item not found: ${body.params.arguments.id}` }], isError: true };
		const message = JSON.stringify({ jsonrpc: "2.0", id: body.id, result: toolResult });
		return sse
			? new Response(`event: message\ndata: ${message}\n\n`, { headers: { "Content-Type": "text/event-stream" } })
			: new Response(message, { headers: { "Content-Type": "application/json" } });
	}) as typeof globalThis.fetch;
	return { fetch, posts, calls, state };
}

/** What a fakeGit command answers: a result (missing fields default to success), or an error to reject with. */
export type FakeReply = Partial<RunResult> | Error;

/** The key a fakeGit script uses: "git push", "gh auth status", "gh pr create". */
export const commandKey = (file: string, args: readonly string[]) =>
	[file, ...args.slice(0, file === "gh" ? 2 : 1)].join(" ");

export const PR_URL = "https://github.com/aslaker/adamslaker.dev/pull/99";

/**
 * A stand-in Runner for git and gh that records every call. By default it's
 * on `branch`, logged in, both paths changed, no PR open, and `gh pr create`
 * prints PR_URL. `on(key, reply)` overrides one command; a function reply
 * sees the args and may return a promise, to hold the command open.
 */
export function fakeGit({ branch = "blog/teaching-an-agent-my-voice" } = {}) {
	const calls: { file: string; args: string[]; cwd: string }[] = [];
	type Entry = FakeReply | ((args: readonly string[]) => FakeReply | Promise<FakeReply>);
	const script = new Map<string, Entry>([
		["git rev-parse", { stdout: `${branch}\n` }],
		["git status", { stdout: " M digital-garden/x.md\n?? blog-drafts/x.md\n" }],
		["git rev-list", { stdout: "0\n" }],
		["gh pr list", { stdout: "\n" }],
		["gh pr create", { stdout: `Creating pull request for ${branch} into main\n\n${PR_URL}\n` }],
	]);
	const run: Runner = async (file, args, { cwd }) => {
		calls.push({ file, args: [...args], cwd });
		const entry = script.get(commandKey(file, args));
		const reply = await (typeof entry === "function" ? entry(args) : entry);
		if (reply instanceof Error) throw reply;
		return { code: 0, stdout: "", stderr: "", ...reply };
	};
	return {
		run,
		calls,
		/** The calls as "file arg arg …" keys, in order. */
		keys: () => calls.map((c) => commandKey(c.file, c.args)),
		of: (key: string) => calls.filter((c) => commandKey(c.file, c.args) === key),
		on: (key: string, reply: Entry) => void script.set(key, reply),
	};
}

/** An error like execFile's when the program isn't installed. */
export const notInstalled = (file: string) => Object.assign(new Error(`spawn ${file} ENOENT`), { code: "ENOENT" });
