// @vitest-environment node
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import type { QueryFn } from "./agent.ts";
import {
	createInput,
	emdashBody,
	handoffGate,
	handoffOptions,
	handoffPrompt,
	runHandOff,
	type Expected,
} from "./handoff.ts";
import { assistant, createdPost, handOffReply, result, systemInit, toolResult } from "./test-fixtures.ts";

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
