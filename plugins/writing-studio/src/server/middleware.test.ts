// @vitest-environment node
import { access, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { denyTool, READ_TOOLS, type QueryFn } from "./agent.ts";
import { createStudioMiddleware } from "./middleware.ts";
import { makeRepo, messageStart, result, systemInit, textDelta, untilAborted } from "./test-fixtures.ts";
import type { SessionFile, TurnLine } from "./types.ts";

const SLUG = "two-way-doors-in-practice";
const TERMINAL = ["done", "stopped", "error"];

interface Call {
	prompt: string;
	options: Options;
}

/**
 * A stub query() that records each call. `script(n)` gives the messages for
 * call n and what happens after them: "end", "wait" (until aborted) or an
 * error to throw.
 */
function stubQuery(script: (n: number) => { messages: SDKMessage[]; then?: "end" | "wait" | Error }) {
	const calls: Call[] = [];
	const query: QueryFn = async function* ({ prompt, options }) {
		calls.push({ prompt, options });
		const { messages, then = "end" } = script(calls.length);
		for (const m of messages) yield m;
		if (then === "wait") await untilAborted(options.abortController?.signal);
		else if (then instanceof Error) throw then;
	};
	return { query, calls };
}

/** INV-4, INV-7, INV-8: every query runs locked down at the repo root with project settings. */
function expectLockedDown(options: Options, root: string) {
	expect(options).toMatchObject({
		cwd: root,
		settingSources: ["project"],
		strictMcpConfig: true,
		mcpServers: {},
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
	});
	expect(options.tools).toEqual(READ_TOOLS);
	expect(options.allowedTools).toEqual(READ_TOOLS);
	expect(options.canUseTool).toBe(denyTool);
}

const draftReply = (sdk: string, ...chunks: string[]) => [
	systemInit(sdk),
	messageStart(sdk),
	...chunks.map((c) => textDelta(sdk, c)),
	result(sdk),
];

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

async function setup(query: QueryFn = stubQuery(() => ({ messages: [] })).query) {
	const { root, cleanup } = await makeRepo();
	const handle = createStudioMiddleware({ root, query });
	const server = createServer((req, res) =>
		handle(req, res, () => {
			res.statusCode = 418;
			res.end("next");
		}),
	);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	cleanups.push(cleanup, () => {
		server.closeAllConnections();
		return new Promise((resolve) => server.close(resolve));
	});

	const call = (route: string, init: RequestInit & { json?: unknown } = {}) =>
		fetch(`${base}/__studio${route}`, {
			...init,
			headers: { Origin: base, "Content-Type": "application/json", ...init.headers },
			body: init.json === undefined ? init.body : JSON.stringify(init.json),
		});
	const sessionFile = (file: string) => path.join(root, ".studio", "sessions", SLUG, file);
	const turns = async () =>
		(await readFile(sessionFile("turns.jsonl"), "utf8"))
			.split("\n")
			.filter(Boolean)
			.map((l) => JSON.parse(l) as TurnLine);
	const session = async () => JSON.parse(await readFile(sessionFile("session.json"), "utf8")) as SessionFile;
	return { root, base, call, sessionFile, turns, session };
}

/** Opens a turn and reads its server-sent events as they arrive. */
async function openTurn(
	call: Awaited<ReturnType<typeof setup>>["call"],
	text: string,
	signal?: AbortSignal,
) {
	const res = await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text }, signal });
	const events: { event: string; data: Record<string, unknown> }[] = [];
	const reader = res.body!.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let ended = false;

	/** Reads until `pred` holds for the events so far, or the stream ends. */
	async function readUntil(pred: () => boolean) {
		while (!pred() && !ended) {
			const { value, done } = await reader.read();
			if (done) {
				ended = true;
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			let i;
			while ((i = buffer.indexOf("\n\n")) !== -1) {
				const block = buffer.slice(0, i);
				buffer = buffer.slice(i + 2);
				events.push({
					event: /^event: (.*)$/m.exec(block)![1]!,
					data: JSON.parse(/^data: (.*)$/m.exec(block)![1]!),
				});
			}
		}
		return events;
	}
	return {
		res,
		events,
		readUntil,
		readAll: () => readUntil(() => false),
		cancel: () => reader.cancel().catch(() => {}),
	};
}

describe("origin check", () => {
	it("refuses a request from another origin with 403", async () => {
		const { call } = await setup();
		const evil = { Origin: "https://evil.example" };

		expect((await call("/garden", { headers: evil })).status).toBe(403);
		expect((await call("/sessions", { method: "POST", headers: evil, json: { slug: SLUG } })).status).toBe(403);
		expect((await call("/sessions", { method: "POST", headers: { Origin: "null" }, json: { slug: SLUG } })).status).toBe(403);
	});

	it("allows the dev server's own origin and requests with no Origin", async () => {
		const { call, base } = await setup();
		expect((await call("/garden")).status).toBe(200);
		expect((await fetch(`${base}/__studio/garden`)).status).toBe(200);
	});

	it("passes everything outside /__studio on", async () => {
		const { base } = await setup();
		for (const route of ["/blog", "/_emdash/admin", "/__studiox"]) {
			const res = await fetch(`${base}${route}`);
			expect(res.status).toBe(418);
		}
	});
});

describe("lists", () => {
	it("GET /garden lists the garden ideas", async () => {
		const { call } = await setup();
		const res = await call("/garden");
		const garden = (await res.json()) as { slug: string; status: string }[];

		expect(res.headers.get("content-type")).toMatch(/application\/json/);
		expect(garden).toHaveLength(5);
		expect(garden.find((g) => g.slug === SLUG)?.status).toBe("seed");
	});

	it("GET /garden still answers 200 when a garden file is broken, listing it with an error", async () => {
		const { call, root } = await setup();
		await writeFile(path.join(root, "digital-garden", "broken-idea.md"), "---\nstage: [seed\n---\n\n## Seed\n\nOops.\n");
		const res = await call("/garden");
		const garden = (await res.json()) as { slug: string; status?: string; error?: string }[];

		expect(res.status).toBe(200);
		expect(garden).toHaveLength(6);
		expect(garden.find((g) => g.slug === "broken-idea")?.error).toEqual(expect.any(String));
		expect(garden.filter((g) => g.error === undefined)).toHaveLength(5);
	});

	it("GET /drafts lists blog-drafts/", async () => {
		const { call } = await setup();
		const drafts = (await (await call("/drafts")).json()) as { slug: string; title: string; created: string }[];
		expect(drafts.map((d) => [d.title, d.created])).toEqual([
			["Attention is the currency now", "2026-12-10"],
			["The patterns didn't change. The speed did.", "2026-12-08"],
		]);
	});

	it("answers unknown routes with 404", async () => {
		const { call } = await setup();
		expect((await call("/nope")).status).toBe(404);
		expect((await call("/garden", { method: "POST", json: {} })).status).toBe(404);
	});
});

describe("sessions", () => {
	it("POST /sessions creates the session files and marks the idea drafting", async () => {
		const { call, sessionFile } = await setup();
		const res = await call("/sessions", { method: "POST", json: { slug: SLUG } });

		expect(res.status).toBe(201);
		expect(await res.json()).toMatchObject({ session: { slug: SLUG, source: { garden: SLUG } }, turns: [] });
		for (const file of ["session.json", "turns.jsonl", "current.md"]) {
			await expect(access(sessionFile(file))).resolves.toBeUndefined();
		}
		const garden = (await (await call("/garden")).json()) as { slug: string; status: string }[];
		expect(garden.find((g) => g.slug === SLUG)?.status).toBe("drafting");
	});

	it("answers 404 for an unknown or malformed slug, 409 for a second start, 400 for bad JSON", async () => {
		const { call } = await setup();
		const start = (body: RequestInit) => call("/sessions", { method: "POST", ...body });

		expect((await start({ body: JSON.stringify({ slug: "no-such-idea" }) })).status).toBe(404);
		expect((await start({ body: JSON.stringify({ slug: "../../etc" }) })).status).toBe(404);
		expect((await start({ body: JSON.stringify({}) })).status).toBe(404);
		expect((await start({ body: "{not json" })).status).toBe(400);
		expect((await start({ body: JSON.stringify({ slug: SLUG }) })).status).toBe(201);
		expect((await start({ body: JSON.stringify({ slug: SLUG }) })).status).toBe(409);
	});

	it("GET /sessions/:slug returns the session and turns, or 404", async () => {
		const { call } = await setup();
		expect((await call(`/sessions/${SLUG}`)).status).toBe(404);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });
		const res = await call(`/sessions/${SLUG}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ session: { slug: SLUG }, turns: [] });
	});
});

describe("turns", () => {
	it("streams delta events before done and saves both turns", async () => {
		const { query, calls } = stubQuery(() => ({ messages: draftReply("sdk-1", "# Who gets hurt", "\n\nBody.") }));
		const { call, turns, session, root } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		const turn = await openTurn(call, "Write the first draft.");
		expect(turn.res.headers.get("content-type")).toMatch(/text\/event-stream/);
		const events = await turn.readAll();

		expect(events.map((e) => e.event)).toEqual(["reset", "delta", "delta", "done"]);
		expect(events.filter((e) => e.event === "delta").map((e) => e.data.text)).toEqual(["# Who gets hurt", "\n\nBody."]);
		expect(await turns()).toEqual([
			{ role: "user", text: "Write the first draft.", at: expect.any(String) },
			{ role: "agent", agentId: "drafter", text: "# Who gets hurt\n\nBody.", at: expect.any(String) },
		]);
		expect((await session()).agents.drafter.sdkSessionId).toBe("sdk-1");

		// The first turn carries the garden file and runs locked down at the repo root.
		const garden = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		expect(calls[0]!.prompt).toContain(garden.trim());
		expect(calls[0]!.prompt).toContain("Write the first draft.");
		expectLockedDown(calls[0]!.options, root);
		expect(calls[0]!.options.resume).toBeUndefined();
	});

	it("resumes the saved SDK session on the next turn and sends only the message", async () => {
		const { query, calls } = stubQuery(() => ({ messages: draftReply("sdk-1", "Draft") }));
		const { call, session, root } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		await (await openTurn(call, "Write the first draft.")).readAll();
		await (await openTurn(call, "Tighten it up")).readAll();

		expect(calls[1]!.options.resume).toBe("sdk-1");
		expect(calls[1]!.prompt).toBe("Tighten it up");
		expectLockedDown(calls[1]!.options, root);
		expect((await session()).agents.drafter.sdkSessionId).toBe("sdk-1");
	});

	it("drops a saved SDK session the CLI no longer has, so the next turn starts fresh", async () => {
		const { query, calls } = stubQuery((n) =>
			n === 2
				? {
						messages: [
							result("sdk-1", "error_during_execution", {
								errors: ["No conversation found with session ID: sdk-1"],
							}),
						],
					}
				: { messages: draftReply(n === 1 ? "sdk-1" : "sdk-2", "Draft") },
		);
		const { call, session, turns, root } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		await (await openTurn(call, "Write the first draft.")).readAll();
		const resumed = await (await openTurn(call, "Tighten it up")).readAll();

		expect(calls[1]!.options.resume).toBe("sdk-1");
		expect(resumed.at(-1)).toEqual({
			event: "error",
			data: { message: "No conversation found with session ID: sdk-1" },
		});
		expect((await turns()).at(-1)).toMatchObject({ role: "agent", error: expect.stringMatching(/No conversation found/) });
		expect((await session()).agents.drafter).toEqual({});

		await (await openTurn(call, "Try again")).readAll();
		const garden = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		expect(calls[2]!.options.resume).toBeUndefined();
		expect(calls[2]!.prompt).toContain(garden.trim());
		expect(calls[2]!.prompt).toContain("Try again");
		expect((await session()).agents.drafter.sdkSessionId).toBe("sdk-2");
	});

	it("keeps the saved SDK session when a resumed turn fails for another reason", async () => {
		const { query, calls } = stubQuery((n) =>
			n === 2
				? { messages: [result("sdk-1", "error_during_execution", { errors: ["API overloaded"] })] }
				: { messages: draftReply("sdk-1", "Draft") },
		);
		const { call, session } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		await (await openTurn(call, "Write the first draft.")).readAll();
		const failed = await (await openTurn(call, "Tighten it up")).readAll();
		expect(failed.at(-1)).toEqual({ event: "error", data: { message: "API overloaded" } });
		expect((await session()).agents.drafter.sdkSessionId).toBe("sdk-1");

		await (await openTurn(call, "Try again")).readAll();
		expect(calls[2]!.options.resume).toBe("sdk-1");
		expect(calls[2]!.prompt).toBe("Try again");
	});

	it("stops a running turn, sends stopped and saves the partial text", async () => {
		const { query, calls } = stubQuery(() => ({
			messages: [systemInit("sdk-1"), messageStart("sdk-1"), textDelta("sdk-1", "Partial")],
			then: "wait",
		}));
		const { call, turns, session } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		const turn = await openTurn(call, "Write the first draft.");
		await turn.readUntil(() => turn.events.some((e) => e.event === "delta"));
		const stop = await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect(await stop.json()).toEqual({ stopped: true });
		const events = await turn.readAll();

		expect(events.map((e) => e.event)).toEqual(["reset", "delta", "stopped"]);
		expect(calls[0]!.options.abortController?.signal.aborted).toBe(true);
		expect((await turns())[1]).toEqual({
			role: "agent",
			agentId: "drafter",
			text: "Partial",
			at: expect.any(String),
			stopped: true,
		});
		expect((await session()).agents.drafter.sdkSessionId).toBe("sdk-1");
	});

	it("answers Stop with 200 when nothing is running", async () => {
		const { call } = await setup();
		const res = await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ stopped: false });
	});

	it("sends error when the query throws, saves it, and runs the next turn", async () => {
		const { query } = stubQuery((n) =>
			n === 1
				? { messages: [messageStart("sdk-1"), textDelta("sdk-1", "Half")], then: new Error("CLI crashed") }
				: { messages: draftReply("sdk-2", "Whole") },
		);
		const { call, turns } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		const first = await (await openTurn(call, "Write the first draft.")).readAll();
		expect(first.at(-1)).toEqual({ event: "error", data: { message: "CLI crashed" } });
		expect(first.filter((e) => TERMINAL.includes(e.event))).toHaveLength(1);

		const second = await (await openTurn(call, "Try again")).readAll();
		expect(second.at(-1)?.event).toBe("done");

		expect((await turns()).map((t) => (t.role === "agent" ? [t.text, t.error ?? null] : t.text))).toEqual([
			"Write the first draft.",
			["Half", "CLI crashed"],
			"Try again",
			["Whole", null],
		]);
	});

	it("answers 409 while a turn runs, 400 for an empty message, 404 without a session", async () => {
		const { query } = stubQuery(() => ({ messages: [messageStart("s")], then: "wait" }));
		const { call } = await setup(query);

		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Hi" } })).status).toBe(404);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "  " } })).status).toBe(400);
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", body: "nope" })).status).toBe(400);

		const running = await openTurn(call, "Write the first draft.");
		await running.readUntil(() => running.events.length > 0);
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Again" } })).status).toBe(409);

		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect((await running.readAll()).at(-1)?.event).toBe("stopped");
	});

	it("stops the turn when the client disconnects", async () => {
		const { query, calls } = stubQuery(() => ({
			messages: [systemInit("sdk-1"), messageStart("sdk-1"), textDelta("sdk-1", "Before the tab closed")],
			then: "wait",
		}));
		const { call, turns } = await setup(query);
		await call("/sessions", { method: "POST", json: { slug: SLUG } });

		const client = new AbortController();
		const turn = await openTurn(call, "Write the first draft.", client.signal);
		await turn.readUntil(() => turn.events.some((e) => e.event === "delta"));
		client.abort();
		await turn.cancel();

		await vi.waitFor(async () => expect((await turns())[1]).toMatchObject({ stopped: true, text: "Before the tab closed" }));
		expect(calls[0]!.options.abortController?.signal.aborted).toBe(true);
	});
});
