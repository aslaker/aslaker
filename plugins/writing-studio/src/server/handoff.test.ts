// @vitest-environment node
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import type { QueryFn } from "./agent.ts";
import {
	createInput,
	emdashBase,
	emdashBody,
	handoffGate,
	handoffOptions,
	handoffPrompt,
	isHandOffDraft,
	lookupPost,
	runHandOff,
	type Expected,
} from "./handoff.ts";
import { assistant, createdPost, fakeEmdash, handOffReply, result, systemInit, toolResult } from "./test-fixtures.ts";

const expected: Expected = {
	title: "Teaching an agent my voice",
	slug: "teaching-an-agent-my-voice",
	body: "My rules made me a caricature.\n\n## The fix\n\nEdits, not rules.",
};
const signal = new AbortController().signal;
const ask = (tool: string, input: Record<string, unknown>) =>
	handoffGate(expected)(tool, input, { signal, toolUseID: "t1" } as never);
const create = (input: Record<string, unknown>) => ask("mcp__emdash__content_create", input);
const good = createInput(expected);

describe("emdashBody", () => {
	it("drops a first-line # heading, since the title field carries the title", () => {
		expect(emdashBody("# Teaching an agent my voice\n\nBody.\n\n## Part\n\nMore.\n")).toBe("Body.\n\n## Part\n\nMore.");
		expect(emdashBody("\n\n# Title\r\nBody.")).toBe("Body.");
	});

	it("keeps a body without one, and other headings", () => {
		expect(emdashBody("Body first.\n\n# Later heading")).toBe("Body first.\n\n# Later heading");
		expect(emdashBody("## Not a title\n\nBody.")).toBe("## Not a title\n\nBody.");
	});
});

describe("handoffOptions", () => {
	it("connects only the site MCP server, with no built-in tools or project settings (INV-4, INV-7)", () => {
		const abortController = new AbortController();
		const options = handoffOptions({
			root: "/repo",
			mcpUrl: "http://localhost:4321/_emdash/api/mcp",
			token: "test-token",
			expected,
			abortController,
		});
		expect(options).toMatchObject({
			model: "sonnet",
			cwd: "/repo",
			settingSources: [],
			tools: [],
			allowedTools: [],
			strictMcpConfig: true,
			settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
			maxTurns: 10,
		});
		expect(options.mcpServers).toEqual({
			emdash: {
				type: "http",
				url: "http://localhost:4321/_emdash/api/mcp",
				headers: { Authorization: "Bearer test-token" },
				alwaysLoad: true,
			},
		});
		expect(options.abortController).toBe(abortController);
	});

	it("gates the agent with handoffGate for the expected post (INV-3)", async () => {
		const { canUseTool } = handoffOptions({
			root: "/repo",
			mcpUrl: "http://localhost:4321/_emdash/api/mcp",
			token: "test-token",
			expected,
			abortController: new AbortController(),
		});
		const opts = { signal, toolUseID: "t1" } as never;
		expect(await canUseTool!("mcp__emdash__content_create", good, opts)).toEqual({ behavior: "allow" });
		expect(await canUseTool!("mcp__emdash__content_create", { ...good, slug: "other" }, opts)).toMatchObject({ behavior: "deny" });
		expect(await canUseTool!("mcp__emdash__content_update", { collection: "posts", id: "1", data: {} }, opts)).toMatchObject({
			behavior: "deny",
		});
		expect(await canUseTool!("mcp__emdash__content_publish", { collection: "posts", id: "1" }, opts)).toMatchObject({
			behavior: "deny",
		});
	});
});

describe("handoffPrompt", () => {
	it("asks for one content_create with exactly the expected input", () => {
		const prompt = handoffPrompt(expected);
		expect(prompt).toContain("mcp__emdash__content_create");
		expect(prompt).toContain(JSON.stringify(good));
		expect(prompt).toMatch(/Don't set status/);
		expect(prompt).toMatch(/one post only/i);
		expect(prompt).toMatch(/error.*stop/);
	});
});

describe("handoffGate", () => {
	it("allows the expected content_create, with or without status draft, and read tools", async () => {
		expect(await create(good)).toEqual({ behavior: "allow" });
		expect(await create({ ...good, status: "draft" })).toEqual({ behavior: "allow" });
		expect(await create({ ...good, data: { ...good.data, content: `\r\n${expected.body.replaceAll("\n", "\r\n")}\n` } })).toEqual({
			behavior: "allow",
		});
		expect(await ask("mcp__emdash__schema_get_collection", { slug: "posts" })).toEqual({ behavior: "allow" });
		expect(await ask("mcp__emdash__content_get", { collection: "posts", id: "x" })).toEqual({ behavior: "allow" });
	});

	it("denies anything else, saying what to fix (INV-3)", async () => {
		const denied = async (input: Record<string, unknown>, fix: RegExp) =>
			expect(await create(input)).toMatchObject({ behavior: "deny", message: expect.stringMatching(fix) });

		await denied({ ...good, status: "published" }, /draft/);
		await denied({ ...good, publishedAt: "2026-12-16" }, /publishedAt/);
		await denied({ ...good, collection: "pages" }, /"posts"/);
		await denied({ ...good, slug: "other" }, /teaching-an-agent-my-voice/);
		await denied({ ...good, seo: {} }, /Remove seo/);
		await denied({ ...good, data: { ...good.data, title: "Other" } }, /Teaching an agent my voice/);
		await denied({ ...good, data: { ...good.data, excerpt: "x" } }, /exactly two fields/);
		await denied({ ...good, data: { title: expected.title } }, /exactly two fields/);
		await denied({ ...good, data: { ...good.data, content: "Shortened." } }, /exactly the post body/);
		await denied({ ...good, data: { ...good.data, content: [{ _type: "block" }] } }, /exactly the post body/);
		await denied({ collection: "posts", slug: expected.slug }, /data/);

		expect(await ask("mcp__emdash__content_update", { collection: "posts", id: "1", data: {} })).toMatchObject({
			behavior: "deny",
		});
		for (const tool of ["mcp__emdash__content_publish", "mcp__emdash__content_permanent_delete", "mcp__emdash__schema_delete_collection", "Read"]) {
			expect(await ask(tool, {}), tool).toMatchObject({ behavior: "deny" });
		}
	});
});

const stub = (messages: SDKMessage[], then?: Error): QueryFn =>
	async function* () {
		for (const m of messages) yield m;
		if (then) throw then;
	};
const run = (query: QueryFn) =>
	runHandOff({
		prompt: "p",
		options: handoffOptions({ root: "/r", mcpUrl: "http://h/_emdash/api/mcp", token: "t", expected, abortController: new AbortController() }),
		query,
	});

describe("runHandOff", () => {
	it("takes the post from the content_create result (REQ-28)", async () => {
		expect(await run(stub(handOffReply(createdPost("01POST", "teaching-an-agent-my-voice"))))).toEqual({
			ok: true,
			postId: "01POST",
			slug: "teaching-an-agent-my-voice",
			status: "draft",
		});
	});

	it("takes a bare item too, and keeps the post even when the agent fails afterwards", async () => {
		const bare = JSON.stringify({ id: "01BARE", slug: "s" });
		expect(await run(stub(handOffReply(bare)))).toEqual({ ok: true, postId: "01BARE", slug: "s" });
		expect(await run(stub(handOffReply(createdPost("01P", "s")).slice(0, 3), new Error("CLI crashed")))).toMatchObject({
			ok: true,
			postId: "01P",
		});
	});

	it("fails with the MCP error when content_create errors (REQ-31)", async () => {
		expect(await run(stub(handOffReply("[UNAUTHORIZED] Invalid token", { isError: true })))).toEqual({
			ok: false,
			error: "[UNAUTHORIZED] Invalid token",
		});
	});

	it("fails with the result error, a thrown error, or the agent's last text", async () => {
		expect(await run(stub([systemInit("s"), result("s", "error_max_turns", { errors: [] })]))).toEqual({
			ok: false,
			error: "The hand-off agent stopped with error_max_turns",
		});
		expect(await run(stub([systemInit("s")], new Error("fetch failed")))).toEqual({ ok: false, error: "fetch failed" });
		expect(
			await run(stub([assistant("s", [{ text: "I can't reach the EmDash server." }]), result("s")])),
		).toEqual({ ok: false, error: "I can't reach the EmDash server." });
		expect(await run(stub([result("s")]))).toEqual({
			ok: false,
			error: "The hand-off agent finished without creating the post",
		});
	});

	it("ignores results of other tools and subagents, and a create answer without an id", async () => {
		const messages = [
			assistant("s", [{ toolUse: { id: "get-1", name: "mcp__emdash__content_get", input: {} } }]),
			toolResult("s", "get-1", createdPost("01OTHER", "other")),
			assistant("s", [{ toolUse: { id: "c-1", name: "mcp__emdash__content_create", input: {} } }], "parent-tool"),
			toolResult("s", "c-1", createdPost("01SUB", "sub")),
			assistant("s", [{ toolUse: { id: "c-2", name: "mcp__emdash__content_create", input: {} } }]),
			toolResult("s", "c-2", JSON.stringify({ ok: true })),
			result("s"),
		];
		expect(await run(stub(messages))).toEqual({
			ok: false,
			error: 'content_create answered without a post id and slug: {"ok":true}',
		});
	});
});

describe("emdashBase", () => {
	it.each([
		["https://adamslaker.dev", "https://adamslaker.dev"],
		["https://adamslaker.dev/", "https://adamslaker.dev"],
		["http://localhost:4321", "http://localhost:4321"],
		["HTTPS://AdamSlaker.dev:443/", "https://adamslaker.dev"],
	])("takes %s as %s", (value, base) => {
		expect(emdashBase(value)).toBe(base);
	});

	it.each(["ftp://x", "https://x/admin", "not a url", "", "https://x/?a=1", "https://x/#top", "https://user:pw@x", "javascript:alert(1)"])(
		"refuses %j",
		(value) => {
			expect(emdashBase(value)).toBeNull();
		},
	);
});

describe("lookupPost", () => {
	const args = (fetch: typeof globalThis.fetch) => ({
		mcpUrl: "https://example.test/_emdash/api/mcp",
		token: "secret-token",
		slug: expected.slug,
		fetch,
	});

	it("sends one content_get on posts, with the token and both accept types", async () => {
		const emdash = fakeEmdash();
		await lookupPost(args(emdash.fetch));
		expect(emdash.calls).toHaveLength(1);
		const [call] = emdash.calls;
		expect(call!.url).toBe("https://example.test/_emdash/api/mcp");
		expect(call!.headers).toMatchObject({
			authorization: "Bearer secret-token",
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		});
		expect(call!.body).toEqual({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: "content_get", arguments: { collection: "posts", id: expected.slug } },
		});
	});

	it.each([false, true])("finds a post in a JSON or SSE answer (sse: %s)", async (sse) => {
		const emdash = fakeEmdash({ sse });
		emdash.posts.set(expected.slug, { id: "01POST", title: expected.title });
		expect(await lookupPost(args(emdash.fetch))).toEqual({
			found: true,
			post: { postId: "01POST", slug: expected.slug, status: "draft", title: expected.title },
		});
	});

	it("answers not found on NOT_FOUND", async () => {
		expect(await lookupPost(args(fakeEmdash().fetch))).toEqual({ found: false });
		expect(await lookupPost(args(fakeEmdash({ sse: true }).fetch))).toEqual({ found: false });
	});

	it("throws on a 401, a network error, a non-JSON answer and a tool error, without the token", async () => {
		const emdash = fakeEmdash();
		emdash.state.fail = 401;
		const unauthorized = await lookupPost(args(emdash.fetch)).catch((e: Error) => e);
		expect(unauthorized).toBeInstanceOf(Error);
		expect((unauthorized as Error).message).toMatch(/401/);

		emdash.state.fail = new TypeError("fetch failed");
		await expect(lookupPost(args(emdash.fetch))).rejects.toThrow("fetch failed");

		const html = (async () => new Response("<html>login</html>", { status: 200 })) as typeof fetch;
		await expect(lookupPost(args(html))).rejects.toThrow(/JSON-RPC/);

		const denied = (async () =>
			Response.json({
				jsonrpc: "2.0",
				id: 1,
				result: { content: [{ type: "text", text: "[INSUFFICIENT_SCOPE] Needs content:read" }], isError: true },
			})) as typeof fetch;
		await expect(lookupPost(args(denied))).rejects.toThrow(/INSUFFICIENT_SCOPE/);

		for (const err of [unauthorized, await lookupPost(args(html)).catch((e: Error) => e)]) {
			expect((err as Error).message).not.toContain("secret-token");
		}
	});
});

describe("isHandOffDraft", () => {
	const post = { postId: "01POST", slug: expected.slug, status: "draft", title: expected.title };
	it("matches a draft with the expected slug and title only", () => {
		expect(isHandOffDraft(post, expected)).toBe(true);
		expect(isHandOffDraft({ ...post, title: "Something else" }, expected)).toBe(false);
		expect(isHandOffDraft({ ...post, status: "published" }, expected)).toBe(false);
		expect(isHandOffDraft({ ...post, slug: "other" }, expected)).toBe(false);
	});
});
