// @vitest-environment node
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { localDate, parseFrontMatter, shapeGardenFile, shapingNotes } from "../shared/garden.ts";
import { AGENTS, READ_DENY_RULES, READ_TOOLS, SHAPING_ROLES, type QueryFn } from "./agent.ts";
import { createInput, emdashBody } from "./handoff.ts";
import { createStudioMiddleware } from "./middleware.ts";
import {
	assistant,
	createdPost,
	fakeEmdash,
	fakeGit,
	handOffReply,
	makeRepo,
	messageStart,
	notInstalled,
	PR_URL,
	result,
	systemInit,
	textDelta,
	untilAborted,
} from "./test-fixtures.ts";
import type { HandoffProgress, SessionFile, SessionView, ShapeResult, ShapingFields, TurnLine } from "./types.ts";

/**
 * A hold the next session write waits on, so a test can read the hand-off's
 * progress after its last step and before the request ends.
 */
const writes = vi.hoisted(() => ({ hold: undefined as Promise<unknown> | undefined }));
vi.mock("./files.ts", async (importOriginal) => {
	const files = await importOriginal<typeof import("./files.ts")>();
	return {
		...files,
		updateSession: async (...args: Parameters<typeof files.updateSession>) => {
			const hold = writes.hold;
			writes.hold = undefined;
			if (hold) await hold;
			return files.updateSession(...args);
		},
	};
});

const SLUG = "two-way-doors-in-practice";
/** The idea with a title, so it can be handed off. */
const TITLED = "teaching-an-agent-my-voice";
const TERMINAL = ["done", "stopped", "error"];
const PANEL = ["drafter", "clio", "editor", "skeptic"];
const TOKEN = "test-token-not-real";
/** The environment `npm run dev:local` gives the dev server. */
const LOCAL = { WRITING_STUDIO_TARGET: "local" };

interface Call {
	agent: string;
	prompt: string;
	options: Options;
}

/** Which agent a query is for, from its options: the hand-off or a panel role. */
function agentOf(options: Options): string {
	if (options.mcpServers && "emdash" in options.mcpServers) return "handoff";
	const sp = options.systemPrompt;
	const append = typeof sp === "object" && "append" in sp ? (sp.append ?? "") : "";
	return /^You are (?:the )?(Drafter|Clio|Editor|Skeptic)\b/.exec(append)?.[1]?.toLowerCase() ?? "unknown";
}

type Script = (c: { agent: string; n: number; prompt: string; options: Options }) => {
	messages: SDKMessage[];
	then?: "end" | "wait" | Error;
	/** Awaited before the messages, so a test can hold a call open. */
	before?: Promise<unknown>;
};

/** The post slug the hand-off prompt asks for. */
const askedSlug = (prompt: string) => /"slug":"([^"]+)"/.exec(prompt)?.[1] ?? TITLED;

/** A reply that streams `text` in one delta and ends with a success result. */
const reply = (sdk: string, text: string, cost = 0.01) => [
	systemInit(sdk),
	messageStart(sdk),
	textDelta(sdk, text),
	result(sdk, "success", { total_cost_usd: cost }),
];

/** Each agent's default reply; the Drafter's ends with a change note. */
const defaultScript: Script = ({ agent, n, prompt }) => {
	if (agent === "handoff") return { messages: handOffReply(createdPost("01POST", askedSlug(prompt))) };
	if (agent === "drafter") {
		const note = n === 1 ? "First draft" : `Revision ${n}`;
		return { messages: reply("sdk-drafter", `# Draft ${n}\n\nBody ${n}.\n<!-- change: ${note} -->`, 0.3) };
	}
	return { messages: reply(`sdk-${agent}`, `${agent} comment ${n}`) };
};

/**
 * A stub query() that records each call. `script` gives the messages for an
 * agent's nth call and what happens after them: "end", "wait" (until
 * aborted) or an error to throw. Every call waits a moment before it ends,
 * so calls that run in parallel overlap.
 */
function stubQuery(script: Script = defaultScript) {
	const calls: Call[] = [];
	let active = 0;
	let maxActive = 0;
	const query: QueryFn = async function* ({ prompt, options }) {
		const agent = agentOf(options);
		const n = calls.filter((c) => c.agent === agent).length + 1;
		calls.push({ agent, prompt, options });
		active += 1;
		maxActive = Math.max(maxActive, active);
		try {
			const { messages, then = "end", before } = script({ agent, n, prompt, options });
			if (before) await Promise.race([before, untilAborted(options.abortController?.signal)]);
			for (const m of messages) yield m;
			await new Promise((r) => setTimeout(r, 5));
			if (then === "wait") await untilAborted(options.abortController?.signal);
			else if (then instanceof Error) throw then;
		} finally {
			active -= 1;
		}
	};
	return { query, calls, maxActive: () => maxActive, of: (agent: string) => calls.filter((c) => c.agent === agent) };
}

/** INV-4, INV-7, INV-8: every panel query runs locked down at the repo root with project settings. */
function expectLockedDown(options: Options, root: string) {
	expect(options).toMatchObject({
		cwd: root,
		settingSources: ["project"],
		skills: ["writing-style"],
		strictMcpConfig: true,
		mcpServers: {},
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
	});
	expect(options.tools).toEqual(READ_TOOLS);
	expect(options.allowedTools).toEqual(["Skill"]);
	expect(options.disallowedTools).toEqual(READ_DENY_RULES);
	expect(typeof options.canUseTool).toBe("function");
}

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	writes.hold = undefined;
	while (cleanups.length) await cleanups.pop()!();
});

/** A studio on a local port. `env` is its environment: `npm run dev:local`'s unless a test says otherwise. */
async function setup(
	query: QueryFn = stubQuery().query,
	emdash = fakeEmdash(),
	git = fakeGit(),
	env: Record<string, string | undefined> = LOCAL,
) {
	const { root, cleanup } = await makeRepo();
	const handle = createStudioMiddleware({ root, query, fetch: emdash.fetch, run: git.run, env });
	const server = createServer((req, res) =>
		handle(req, res, () => {
			res.statusCode = 418;
			res.end("next");
		}),
	);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
	const base = `http://${host}`;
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
	const sessionFile = (file: string, slug = SLUG) => path.join(root, ".studio", "sessions", slug, file);
	const turns = async (slug = SLUG) =>
		(await readFile(sessionFile("turns.jsonl", slug), "utf8"))
			.split("\n")
			.filter(Boolean)
			.map((l) => JSON.parse(l) as TurnLine);
	const session = async (slug = SLUG) => JSON.parse(await readFile(sessionFile("session.json", slug), "utf8")) as SessionFile;
	const start = (slug = SLUG) => call("/sessions", { method: "POST", json: { slug } });
	return { root, base, host, call, sessionFile, turns, session, start, emdash, git };
}

type Call_ = Awaited<ReturnType<typeof setup>>["call"];

/** Opens a turn and reads its server-sent events as they arrive. */
async function openTurn(
	call: Call_,
	text: string,
	{ slug = SLUG, target, signal }: { slug?: string; target?: string; signal?: AbortSignal } = {},
) {
	const res = await call(`/sessions/${slug}/turn`, {
		method: "POST",
		json: { text, ...(target === undefined ? {} : { target }) },
		signal,
	});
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

const turnAll = async (call: Call_, text: string, opts?: Parameters<typeof openTurn>[2]) =>
	(await openTurn(call, text, opts)).readAll();

describe("origin check", () => {
	it("refuses a request from another origin with 403", async () => {
		const { call } = await setup();
		const evil = { Origin: "https://evil.example" };

		expect((await call("/garden", { headers: evil })).status).toBe(403);
		expect((await call("/sessions", { method: "POST", headers: evil, json: { slug: SLUG } })).status).toBe(403);
		expect((await call("/sessions", { method: "POST", headers: { Origin: "null" }, json: { slug: SLUG } })).status).toBe(403);
		expect((await call(`/sessions/${SLUG}/hand-off`, { method: "POST", headers: evil, json: {} })).status).toBe(403);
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
		expect((await call(`/sessions/${SLUG}/publish`, { method: "POST", json: {} })).status).toBe(404);
	});
});

describe("the EmDash target", () => {
	const PROD_VARS = `EMDASH_URL=https://adamslaker.dev\nEMDASH_TOKEN=${TOKEN}\n`;
	/** A studio in `env` with `vars` as its .dev.vars. */
	async function target(env: Record<string, string | undefined>, vars: string, emdash = fakeEmdash()) {
		const studio = await setup(stubQuery().query, emdash, fakeGit(), env);
		await writeFile(path.join(studio.root, ".dev.vars"), vars);
		/** GET a route, with its status and body text; the token is never in it. */
		const get = async (route: string) => {
			const res = await studio.call(route);
			const text = await res.text();
			expect(text).not.toContain(TOKEN);
			expect(text).not.toContain("local-token-not-real");
			return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
		};
		return { ...studio, get };
	}

	it("GET /target names production by default, and its origin (T-1)", async () => {
		const { get } = await target({}, PROD_VARS);
		expect(await get("/target")).toEqual({ status: 200, body: { kind: "production", origin: "https://adamslaker.dev" } });
	});

	it("GET /target says nothing is set up without EMDASH_URL, naming npm run dev:local (T-2)", async () => {
		const { get } = await target({}, `EMDASH_TOKEN=${TOKEN}\n`);
		const { status, body } = await get("/target");
		expect(status).toBe(200);
		expect(body).toEqual({ kind: "production", problem: expect.stringContaining("EMDASH_URL") });
		expect(body.problem).toContain("npm run dev:local");
	});

	it("GET /target names production and the missing EMDASH_TOKEN (T-3)", async () => {
		const { get } = await target({}, "EMDASH_URL=https://adamslaker.dev\nEMDASH_LOCAL_TOKEN=local-token-not-real\n");
		const { body } = await get("/target");
		expect(body).toMatchObject({ kind: "production", origin: "https://adamslaker.dev" });
		expect(body.problem).toContain("EMDASH_TOKEN");
	});

	it("GET /target names local under dev:local, whatever EMDASH_URL says (T-4)", async () => {
		const { get, host } = await target(LOCAL, `${PROD_VARS}EMDASH_LOCAL_TOKEN=local-token-not-real\n`);
		expect(await get("/target")).toEqual({ status: 200, body: { kind: "local", origin: `http://${host}` } });
	});

	it("GET /target names a bad target value and what it may be (T-8)", async () => {
		const { get } = await target({ WRITING_STUDIO_TARGET: "production" }, PROD_VARS);
		const { body } = await get("/target");
		expect(body).toEqual({ problem: expect.stringContaining("WRITING_STUDIO_TARGET") });
		expect(body.problem).toContain('"local"');
	});

	it("reads .dev.vars fresh on each request", async () => {
		const { get, root } = await target({}, "");
		expect((await get("/target")).body).toHaveProperty("problem");
		await writeFile(path.join(root, ".dev.vars"), PROD_VARS);
		expect((await get("/target")).body).toEqual({ kind: "production", origin: "https://adamslaker.dev" });
	});

	it("GET /emdash-drafts lists production's drafts with editor links there, read with the token (T-7)", async () => {
		const emdash = fakeEmdash();
		emdash.posts.set("why-emdash", { id: "01DRAFT", title: "Why I moved the blog to EmDash", updatedAt: "2026-12-14T09:30:00.000Z" });
		emdash.posts.set("untitled-one", { id: "01BARE" });
		const { get } = await target({}, PROD_VARS, emdash);

		expect(await get("/emdash-drafts")).toEqual({
			status: 200,
			body: {
				target: { kind: "production", origin: "https://adamslaker.dev" },
				drafts: [
					{
						id: "01DRAFT",
						slug: "why-emdash",
						title: "Why I moved the blog to EmDash",
						updatedAt: "2026-12-14T09:30:00.000Z",
						href: "https://adamslaker.dev/_emdash/admin/content/posts/01DRAFT",
					},
					{ id: "01BARE", slug: "untitled-one", title: "untitled-one", href: "https://adamslaker.dev/_emdash/admin/content/posts/01BARE" },
				],
			},
		});
		// One read-only GET, at the target, with the token.
		expect(emdash.calls.map((c) => [c.method, c.url])).toEqual([
			["GET", "https://adamslaker.dev/_emdash/api/content/posts?status=draft"],
		]);
		expect(emdash.calls[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
	});

	it("GET /emdash-drafts leaves out posts that aren't drafts", async () => {
		// A token without content:read_drafts gets published posts back instead.
		const emdash = fakeEmdash();
		emdash.posts.set("live-post", { id: "01LIVE", title: "Live", status: "published" });
		const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input).replace("status=draft", "status=all");
			return emdash.fetch(url, init);
		}) as typeof globalThis.fetch;
		const { get } = await target({}, PROD_VARS, { ...emdash, fetch });
		expect((await get("/emdash-drafts")).body.drafts).toEqual([]);
	});

	it("GET /emdash-drafts lists the local EmDash under dev:local, with relative links, never calling EMDASH_URL (T-4)", async () => {
		const emdash = fakeEmdash();
		emdash.posts.set("local-post", { id: "01LOCAL", title: "Local post" });
		const { get, host } = await target(LOCAL, `${PROD_VARS}EMDASH_LOCAL_TOKEN=local-token-not-real\n`, emdash);

		const { status, body } = await get("/emdash-drafts");
		expect(status).toBe(200);
		expect(body).toEqual({
			target: { kind: "local", origin: `http://${host}` },
			drafts: [{ id: "01LOCAL", slug: "local-post", title: "Local post", href: "/_emdash/admin/content/posts/01LOCAL" }],
		});
		expect(emdash.calls.map((c) => c.url)).toEqual([`http://${host}/_emdash/api/content/posts?status=draft`]);
		expect(emdash.calls[0]!.headers.authorization).toBe("Bearer local-token-not-real");
	});

	it.each([
		["no EMDASH_URL (T-2)", {}, `EMDASH_TOKEN=${TOKEN}\n`, ["EMDASH_URL", "npm run dev:local"]],
		["no EMDASH_TOKEN (T-3)", {}, "EMDASH_URL=https://adamslaker.dev\n", ["EMDASH_TOKEN"]],
		["no EMDASH_LOCAL_TOKEN (T-5)", LOCAL, PROD_VARS, ["EMDASH_LOCAL_TOKEN"]],
		["a bad EMDASH_URL (T-6)", {}, `EMDASH_URL=https://x/admin\nEMDASH_TOKEN=${TOKEN}\n`, ["EMDASH_URL", "no path"]],
		["a bad target value (T-8)", { WRITING_STUDIO_TARGET: "prod" }, PROD_VARS, ["WRITING_STUDIO_TARGET", '"local"']],
	] as const)("GET /emdash-drafts answers 412 with %s, calling no EmDash", async (_, env, vars, names) => {
		const emdash = fakeEmdash();
		const { get } = await target(env, vars, emdash);
		const { status, body } = await get("/emdash-drafts");
		expect(status).toBe(412);
		for (const name of names) expect(body.error).toContain(name);
		expect(body.error).not.toContain("https://x/admin");
		expect(emdash.calls).toEqual([]);
	});

	it.each([
		["a 401", 401 as number | Error, /EmDash answered 401/],
		["a network error", new TypeError("fetch failed"), /fetch failed/],
	])("GET /emdash-drafts answers 502 naming the origin when EmDash fails with %s (T-7)", async (_, fail, reason) => {
		const emdash = fakeEmdash();
		emdash.state.fail = fail;
		const { get } = await target({}, PROD_VARS, emdash);
		const { status, body } = await get("/emdash-drafts");
		expect(status).toBe(502);
		expect(body.error).toMatch(/^Couldn't load drafts from https:\/\/adamslaker\.dev: /);
		expect(body.error).toMatch(reason);
	});

	it("GET /emdash-drafts answers 502 on an answer that isn't the list", async () => {
		const html = Object.assign(fakeEmdash(), { fetch: (async () => new Response("<html>Sign in</html>")) as typeof fetch });
		const { get } = await target({}, PROD_VARS, html);
		const { status, body } = await get("/emdash-drafts");
		expect(status).toBe(502);
		expect(body.error).toMatch(/^Couldn't load drafts from https:\/\/adamslaker\.dev: .*JSON/);
	});
});

describe("sessions", () => {
	it("POST /sessions creates the session files and marks the idea drafting", async () => {
		const { call, sessionFile, start } = await setup();
		const res = await start();

		expect(res.status).toBe(201);
		expect(await res.json()).toMatchObject({ session: { slug: SLUG, source: { garden: SLUG }, agents: {} }, turns: [] });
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
		const { call, start } = await setup();
		expect((await call(`/sessions/${SLUG}`)).status).toBe(404);
		await start();
		const res = await call(`/sessions/${SLUG}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ session: { slug: SLUG }, turns: [] });
	});
});

describe("panel turns", () => {
	it("starts all four agents before any ends and streams each one's events (REQ-20)", async () => {
		const stub = stubQuery();
		const { call, turns, session, root, start } = await setup(stub.query);
		await start();

		const turn = await openTurn(call, "Write the first draft.");
		expect(turn.res.headers.get("content-type")).toMatch(/text\/event-stream/);
		const events = await turn.readAll();

		expect(stub.maxActive()).toBe(4);
		expect(stub.calls.map((c) => c.agent).sort()).toEqual([...PANEL].sort());
		for (const kind of ["delta", "reset", "reply"]) {
			const agents = events.filter((e) => e.event === kind).map((e) => e.data.agent);
			expect(agents.sort(), kind).toEqual([...PANEL].sort());
		}
		expect(events.find((e) => e.event === "delta" && e.data.agent === "clio")?.data.text).toBe("clio comment 1");
		expect(events.filter((e) => TERMINAL.includes(e.event))).toEqual([{ event: "done", data: {} }]);
		expect(events.at(-1)?.event).toBe("done");
		expect(events.find((e) => e.event === "reply" && e.data.agent === "drafter")?.data).toEqual({
			agent: "drafter",
			outcome: "done",
			version: 1,
			summary: "First draft",
		});
		expect(events.find((e) => e.event === "reply" && e.data.agent === "skeptic")?.data).toEqual({ agent: "skeptic", outcome: "done" });

		const saved = await turns();
		expect(saved[0]).toEqual({ role: "user", text: "Write the first draft.", at: expect.any(String), target: "all" });
		expect(saved.slice(1).map((t) => (t.role === "agent" ? t.agentId : "user")).sort()).toEqual([...PANEL].sort());
		expect(saved.find((t) => t.role === "agent" && t.agentId === "drafter")).toEqual({
			role: "agent",
			agentId: "drafter",
			text: "# Draft 1\n\nBody 1.",
			at: expect.any(String),
			version: 1,
			summary: "First draft",
			costUsd: 0.3,
		});
		expect(saved.find((t) => t.role === "agent" && t.agentId === "editor")).toEqual({
			role: "agent",
			agentId: "editor",
			text: "editor comment 1",
			at: expect.any(String),
			costUsd: 0.01,
		});
		expect((await session()).agents).toEqual({
			drafter: { sdkSessionId: "sdk-drafter" },
			clio: { sdkSessionId: "sdk-clio" },
			editor: { sdkSessionId: "sdk-editor" },
			skeptic: { sdkSessionId: "sdk-skeptic" },
		});

		// The first turn carries the garden file, and every agent runs locked down at the repo root.
		const garden = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		for (const c of stub.calls) {
			expect(c.prompt, c.agent).toContain(garden.trim());
			expect(c.prompt, c.agent).toContain("Write the first draft.");
			expectLockedDown(c.options, root);
			expect(c.options.resume).toBeUndefined();
		}
		// REQ-25: the Drafter on Opus, the commenters on Sonnet.
		expect(Object.fromEntries(stub.calls.map((c) => [c.agent, c.options.model]))).toEqual({
			drafter: "opus",
			clio: "sonnet",
			editor: "sonnet",
			skeptic: "sonnet",
		});
		// Round one: there's no draft yet, so the commenters comment on the idea.
		expect(stub.of("clio")[0]!.prompt).toContain("the Drafter is writing the first one now");
	});

	it("resumes each agent's own session and gives the commenters the latest version (REQ-20, REQ-22)", async () => {
		const stub = stubQuery();
		const { call, start } = await setup(stub.query);
		await start();

		await turnAll(call, "Write the first draft.");
		await turnAll(call, "Lead with the hook");

		const second = stub.calls.slice(4);
		expect(Object.fromEntries(second.map((c) => [c.agent, c.options.resume]))).toEqual({
			drafter: "sdk-drafter",
			clio: "sdk-clio",
			editor: "sdk-editor",
			skeptic: "sdk-skeptic",
		});
		for (const c of second.filter((c) => c.agent !== "drafter")) {
			expect(c.prompt).toContain('<draft version="1">\n# Draft 1\n\nBody 1.\n</draft>');
			expect(c.prompt).not.toContain("<garden-idea>");
			expect(c.prompt).toMatch(/Adam's message to the panel:\n\nLead with the hook$/);
		}
		// The commenters know the Drafter is revising the version they see.
		for (const c of second.filter((c) => c.agent !== "drafter")) {
			expect(c.prompt).toContain("The Drafter is revising v1 from Adam's message");
		}
		// The Drafter gets the message and what the panel said in round one, on the idea.
		const drafter = second.find((c) => c.agent === "drafter")!.prompt;
		expect(drafter.startsWith("Lead with the hook\n\n<panel-comments>")).toBe(true);
		for (const line of [
			"Clio (on the idea): clio comment 1",
			"Editor (on the idea): editor comment 1",
			"Skeptic (on the idea): skeptic comment 1",
		]) {
			expect(drafter).toContain(line);
		}
	});

	it("gives the Drafter only the unseen, finished comments, each labelled with the version it read", async () => {
		// Round 1 to all (the Skeptic fails), round 2 to Clio only, round 3 to all.
		const stub = stubQuery((c) =>
			c.agent === "skeptic" && c.n === 1
				? { messages: [result("sdk-skeptic", "error_during_execution", { errors: ["API overloaded"] })] }
				: defaultScript(c),
		);
		const { call, start } = await setup(stub.query);
		await start();

		await turnAll(call, "Write the first draft.");
		await turnAll(call, "Is the title right?", { target: "clio" });
		await turnAll(call, "Lead with the hook");

		const drafter = stub.of("drafter")[1]!.prompt;
		const comments = /<panel-comments>[\s\S]*?\n\n([\s\S]*)\n<\/panel-comments>/.exec(drafter)![1]!.split("\n\n");
		// Round one's replies land in the order they finish.
		expect(comments.sort()).toEqual(
			["Clio (on the idea): clio comment 1", "Editor (on the idea): editor comment 1", "Clio (on v1): clio comment 2"].sort(),
		);
	});

	it("doesn't count a failed Drafter turn as having seen the comments", async () => {
		const stub = stubQuery((c) =>
			c.agent === "drafter" && c.n === 2
				? { messages: [result("sdk-drafter", "error_during_execution", { errors: ["API overloaded"] })] }
				: defaultScript(c),
		);
		const { call, start } = await setup(stub.query);
		await start();

		await turnAll(call, "Write the first draft.");
		await turnAll(call, "Lead with the hook");
		await turnAll(call, "Try again", { target: "drafter" });

		const third = stub.of("drafter")[2]!.prompt;
		for (const line of ["Clio (on the idea): clio comment 1", "Clio (on v1): clio comment 2", "Skeptic (on v1): skeptic comment 2"]) {
			expect(third).toContain(line);
		}
	});

	it("sends to one agent only (REQ-21), and refuses an unknown target", async () => {
		const stub = stubQuery();
		const { call, turns, session, start } = await setup(stub.query);
		await start();

		const events = await turnAll(call, "Is this title any good?", { target: "clio" });

		expect(stub.calls.map((c) => c.agent)).toEqual(["clio"]);
		expect(stub.calls[0]!.prompt).toMatch(/There's no draft yet\. Comment on the idea\.[\s\S]*Adam's message to you:/);
		expect(events.filter((e) => e.event === "reply")).toEqual([{ event: "reply", data: { agent: "clio", outcome: "done" } }]);
		expect(await turns()).toEqual([
			{ role: "user", text: "Is this title any good?", at: expect.any(String), target: "clio" },
			{ role: "agent", agentId: "clio", text: "clio comment 1", at: expect.any(String), costUsd: 0.01 },
		]);
		expect((await session()).agents).toEqual({ clio: { sdkSessionId: "sdk-clio" } });

		for (const target of ["everyone", "Drafter", 3]) {
			const res = await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Hi", target } });
			expect(res.status, String(target)).toBe(400);
			expect(((await res.json()) as { error: string }).error).toMatch(/Unknown target/);
		}
		expect(await turns()).toHaveLength(2);
	});

	it("saves numbered versions with change summaries, and none for a stopped Drafter (REQ-23)", async () => {
		const texts: Record<number, string> = {
			1: "# Title\n\nOne.\n\nTwo.",
			2: "# Title\n\nOne.\n\nTwo.\n\nAn example.\n<!-- change: Added an example -->",
			4: "# Title\n\nOne changed.\n\nTwo.\n\nAn example.",
		};
		const stub = stubQuery(({ agent, n }) =>
			agent === "drafter" && n === 3
				? { messages: [systemInit("sdk-drafter"), messageStart("sdk-drafter"), textDelta("sdk-drafter", "# Half")], then: "wait" }
				: { messages: reply("sdk-drafter", texts[n] ?? "") },
		);
		const { call, turns, start } = await setup(stub.query);
		await start();

		const r1 = await turnAll(call, "Write the first draft.", { target: "drafter" });
		const r2 = await turnAll(call, "Add an example", { target: "drafter" });
		const r3 = await openTurn(call, "Cut it", { target: "drafter" });
		await r3.readUntil(() => r3.events.some((e) => e.event === "delta"));
		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		await r3.readAll();
		await turnAll(call, "Sharper first paragraph", { target: "drafter" });

		const replies = (await turns()).filter((t) => t.role === "agent");
		expect(replies.map((t) => [t.text, t.version ?? null, t.summary ?? null, t.stopped ?? null])).toEqual([
			["# Title\n\nOne.\n\nTwo.", 1, "First draft", null],
			["# Title\n\nOne.\n\nTwo.\n\nAn example.", 2, "Added an example", null],
			["# Half", null, null, true],
			["# Title\n\nOne changed.\n\nTwo.\n\nAn example.", 3, "Changed 1 of 4 paragraphs", null],
		]);
		expect(r1.find((e) => e.event === "reply")?.data).toMatchObject({ version: 1, summary: "First draft" });
		expect(r2.find((e) => e.event === "reply")?.data).toMatchObject({ version: 2, summary: "Added an example" });
		expect(r3.events.find((e) => e.event === "reply")?.data).toEqual({ agent: "drafter", outcome: "stopped" });
	});

	it("drops a dead SDK session for that agent only (REQ-20)", async () => {
		const stub = stubQuery((c) =>
			c.agent === "clio" && c.n === 2
				? { messages: [result("sdk-clio", "error_during_execution", { errors: ["No conversation found with session ID: sdk-clio"] })] }
				: defaultScript(c),
		);
		const { call, session, root, start } = await setup(stub.query);
		await start();

		await turnAll(call, "Write the first draft.");
		const failed = await turnAll(call, "Tighten it up");
		expect(failed.find((e) => e.event === "reply" && e.data.agent === "clio")?.data).toEqual({
			agent: "clio",
			outcome: "error",
			error: "No conversation found with session ID: sdk-clio",
		});
		expect(failed.at(-1)?.event).toBe("done");
		expect((await session()).agents).toEqual({
			drafter: { sdkSessionId: "sdk-drafter" },
			clio: {},
			editor: { sdkSessionId: "sdk-editor" },
			skeptic: { sdkSessionId: "sdk-skeptic" },
		});

		await turnAll(call, "Try again");
		const garden = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		const third = stub.calls.slice(8);
		const clio = third.find((c) => c.agent === "clio")!;
		expect(clio.options.resume).toBeUndefined();
		expect(clio.prompt).toContain(garden.trim());
		expect(clio.prompt).toContain('<draft version="2">');
		expect(third.find((c) => c.agent === "editor")!.options.resume).toBe("sdk-editor");
		expect((await session()).agents.clio).toEqual({ sdkSessionId: "sdk-clio" });
	});

	it("keeps the saved SDK session when a resumed turn fails for another reason", async () => {
		const stub = stubQuery((c) =>
			c.agent === "drafter" && c.n === 2
				? { messages: [result("sdk-drafter", "error_during_execution", { errors: ["API overloaded"] })] }
				: defaultScript(c),
		);
		const { call, session, turns, start } = await setup(stub.query);
		await start();

		await turnAll(call, "Write the first draft.", { target: "drafter" });
		const failed = await turnAll(call, "Tighten it up", { target: "drafter" });
		expect(failed.filter((e) => e.event === "reply" || TERMINAL.includes(e.event))).toEqual([
			{ event: "reply", data: { agent: "drafter", outcome: "error", error: "API overloaded" } },
			{ event: "done", data: {} },
		]);
		expect((await turns()).at(-1)).toMatchObject({ role: "agent", agentId: "drafter", error: "API overloaded" });
		expect((await turns()).at(-1)).not.toHaveProperty("version");
		expect((await session()).agents.drafter?.sdkSessionId).toBe("sdk-drafter");

		await turnAll(call, "Try again", { target: "drafter" });
		expect(stub.calls[2]!.options.resume).toBe("sdk-drafter");
		expect(stub.calls[2]!.prompt).toBe("Try again");
	});

	it("stops every running agent, sends stopped and saves the partial texts", async () => {
		const stub = stubQuery(({ agent }) => ({
			messages: [systemInit(`sdk-${agent}`), messageStart(`sdk-${agent}`), textDelta(`sdk-${agent}`, `${agent} partial`)],
			then: "wait",
		}));
		const { call, turns, session, start } = await setup(stub.query);
		await start();

		const turn = await openTurn(call, "Write the first draft.");
		await turn.readUntil(() => turn.events.filter((e) => e.event === "delta").length === 4);
		const stop = await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect(await stop.json()).toEqual({ stopped: true });
		const events = await turn.readAll();

		expect(events.filter((e) => TERMINAL.includes(e.event))).toEqual([{ event: "stopped", data: {} }]);
		expect(events.filter((e) => e.event === "reply").map((e) => e.data.outcome)).toEqual(["stopped", "stopped", "stopped", "stopped"]);
		for (const c of stub.calls) expect(c.options.abortController?.signal.aborted).toBe(true);
		const lines = (await turns()).filter((t) => t.role === "agent");
		expect(lines).toHaveLength(4);
		for (const line of lines) {
			expect(line).toMatchObject({ stopped: true, text: `${line.role === "agent" ? line.agentId : ""} partial` });
			expect(line).not.toHaveProperty("version");
		}
		expect((await session()).agents.drafter?.sdkSessionId).toBe("sdk-drafter");
	});

	it("answers Stop with 200 when nothing is running", async () => {
		const { call } = await setup();
		const res = await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ stopped: false });
	});

	it("saves an agent that throws as a failed reply, ends done, and runs the next turn", async () => {
		const stub = stubQuery((c) =>
			c.n === 1 && c.agent === "drafter"
				? { messages: [messageStart("sdk-drafter"), textDelta("sdk-drafter", "Half")], then: new Error("CLI crashed") }
				: defaultScript(c),
		);
		const { call, turns, start } = await setup(stub.query);
		await start();

		const first = await turnAll(call, "Write the first draft.");
		expect(first.filter((e) => TERMINAL.includes(e.event))).toEqual([{ event: "done", data: {} }]);
		expect(first.find((e) => e.event === "reply" && e.data.agent === "drafter")?.data).toEqual({
			agent: "drafter",
			outcome: "error",
			error: "CLI crashed",
		});

		const second = await turnAll(call, "Try again", { target: "drafter" });
		expect(second.at(-1)?.event).toBe("done");

		const drafter = (await turns()).filter((t) => t.role === "agent" && t.agentId === "drafter");
		expect(drafter.map((t) => (t.role === "agent" ? [t.text, t.error ?? null, t.version ?? null] : null))).toEqual([
			["Half", "CLI crashed", null],
			["# Draft 2\n\nBody 2.", null, 1],
		]);
	});

	it("answers 409 while a turn runs, 400 for an empty message, 404 without a session", async () => {
		const stub = stubQuery(() => ({ messages: [messageStart("s")], then: "wait" }));
		const { call, start } = await setup(stub.query);

		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Hi" } })).status).toBe(404);
		await start();
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "  " } })).status).toBe(400);
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", body: "nope" })).status).toBe(400);

		const running = await openTurn(call, "Write the first draft.");
		await running.readUntil(() => running.events.length > 0);
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Again" } })).status).toBe(409);
		expect((await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Again", target: "clio" } })).status).toBe(409);

		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		expect((await running.readAll()).at(-1)?.event).toBe("stopped");
	});

	it("stops the turn when the client disconnects", async () => {
		const stub = stubQuery(() => ({
			messages: [systemInit("sdk-1"), messageStart("sdk-1"), textDelta("sdk-1", "Before the tab closed")],
			then: "wait",
		}));
		const { call, turns, start } = await setup(stub.query);
		await start();

		const client = new AbortController();
		const turn = await openTurn(call, "Write the first draft.", { target: "drafter", signal: client.signal });
		await turn.readUntil(() => turn.events.some((e) => e.event === "delta"));
		client.abort();
		await turn.cancel();

		await vi.waitFor(async () => expect((await turns())[1]).toMatchObject({ stopped: true, text: "Before the tab closed" }));
		expect(stub.calls[0]!.options.abortController?.signal.aborted).toBe(true);
	});

	it("still runs a story 1 session: drafter-only agents and lines without target or version", async () => {
		const stub = stubQuery();
		const { call, sessionFile, turns, session, start } = await setup(stub.query);
		await start();
		await writeFile(
			sessionFile("session.json"),
			JSON.stringify({ slug: SLUG, source: { garden: SLUG }, agents: { drafter: { sdkSessionId: "sdk-old" } }, createdAt: "t" }),
		);
		await writeFile(
			sessionFile("turns.jsonl"),
			'{"role":"user","text":"Write the first draft.","at":"t"}\n{"role":"agent","agentId":"drafter","text":"# Old v1","at":"t"}\n',
		);

		await turnAll(call, "Now with the panel");
		expect(stub.of("drafter")[0]!.options.resume).toBe("sdk-old");
		expect(stub.of("clio")[0]!.prompt).toContain('<draft version="1">\n# Old v1\n</draft>');
		expect((await turns()).find((t) => t.role === "agent" && t.agentId === "drafter" && t.at !== "t")).toMatchObject({ version: 2 });
		expect((await session()).agents.drafter?.sdkSessionId).toBe("sdk-drafter");
	});
});

describe("pin", () => {
	it("writes the pinned version to current.md, re-pins, and keeps it after a reload (REQ-24)", async () => {
		const { call, sessionFile, start } = await setup();
		await start();
		await turnAll(call, "Write the first draft.", { target: "drafter" });
		await turnAll(call, "Again", { target: "drafter" });

		const first = await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version: 1 } });
		expect(first.status).toBe(200);
		expect(((await first.json()) as SessionView).session.pinned).toBe(1);
		expect(await readFile(sessionFile("current.md"), "utf8")).toBe("# Draft 1\n\nBody 1.\n");

		const second = await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version: 2 } });
		expect(((await second.json()) as SessionView).session.pinned).toBe(2);
		expect(await readFile(sessionFile("current.md"), "utf8")).toBe("# Draft 2\n\nBody 2.\n");
		expect(((await (await call(`/sessions/${SLUG}`)).json()) as SessionView).session.pinned).toBe(2);
	});

	it("answers 404 for an unknown version or session, 400 for a bad one", async () => {
		const { call, start } = await setup();
		expect((await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version: 1 } })).status).toBe(404);
		await start();
		await turnAll(call, "Write the first draft.", { target: "drafter" });
		expect((await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version: 2 } })).status).toBe(404);
		for (const version of [0, 1.5, "1", null]) {
			expect((await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version } })).status, String(version)).toBe(400);
		}
	});
});

describe("hand-off", () => {
	const today = () => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
	};

	/**
	 * A titled idea with two versions, v2 pinned, and the target's token in
	 * .dev.vars: EMDASH_LOCAL_TOKEN under `npm run dev:local` (the default
	 * here), EMDASH_TOKEN for production, whose EMDASH_URL goes in `vars`.
	 */
	async function ready(
		stub = stubQuery(),
		{
			token = true,
			emdash = fakeEmdash(),
			vars = "",
			git = fakeGit({ branch: `blog/${TITLED}` }),
			target = "local" as "local" | "production",
		} = {},
	) {
		const env = await setup(stub.query, emdash, git, target === "local" ? LOCAL : {});
		const { call, root, start } = env;
		const tokenVar = target === "local" ? "EMDASH_LOCAL_TOKEN" : "EMDASH_TOKEN";
		if (token) await writeFile(path.join(root, ".dev.vars"), `SITE_URL=http://x\n${tokenVar}=${TOKEN}\n${vars}`);
		await start(TITLED);
		await turnAll(call, "Write the first draft.", { slug: TITLED, target: "drafter" });
		await turnAll(call, "Again", { slug: TITLED, target: "drafter" });
		await call(`/sessions/${TITLED}/pin`, { method: "POST", json: { version: 2 } });
		const gardenPath = path.join(root, "digital-garden", `${TITLED}.md`);
		const draftPath = path.join(root, "blog-drafts", `${TITLED}.md`);
		const handOff = () => call(`/sessions/${TITLED}/hand-off`, { method: "POST", json: {} });
		return { ...env, stub, gardenPath, draftPath, handOff, gardenBefore: await readFile(gardenPath, "utf8") };
	}

	it("writes the first draft, creates the post through the agent, links the idea and locks the session (REQ-26 to REQ-29)", async () => {
		const { call, host, stub, gardenPath, draftPath, handOff, gardenBefore, session, root, emdash } = await ready();

		const res = await handOff();
		expect(res.status).toBe(200);
		const view = (await res.json()) as SessionView;
		const handoff = {
			postId: "01POST",
			slug: TITLED,
			status: "draft",
			at: expect.any(String),
			firstDraft: "written",
			pr: { url: PR_URL, at: expect.any(String) },
		};
		expect(view.session.handoff).toEqual(handoff);
		expect((await session(TITLED)).handoff).toEqual(handoff);

		// REQ-26, REQ-27: the first-draft file, named for the title, with the pinned v2.
		expect(await readFile(draftPath, "utf8")).toBe(
			`---\ntitle: Teaching an agent my voice\ncreated: ${today()}\nsource: writing-studio\ngarden: ${TITLED}\n---\n\n# Draft 2\n\nBody 2.\n`,
		);

		// REQ-28: one hand-off agent, on the site MCP server with the token, asked for exactly this post.
		const [agent, ...more] = stub.of("handoff");
		expect(more).toEqual([]);
		expect(agent!.options.mcpServers).toEqual({
			emdash: {
				type: "http",
				url: `http://${host}/_emdash/api/mcp`,
				headers: { Authorization: `Bearer ${TOKEN}` },
				alwaysLoad: true,
			},
		});
		expect(agent!.options).toMatchObject({ model: "sonnet", tools: [], settingSources: [], strictMcpConfig: true });
		const expected = { title: "Teaching an agent my voice", slug: TITLED, body: emdashBody("# Draft 2\n\nBody 2.") };
		expect(expected.body).toBe("Body 2.");
		expect(agent!.prompt).toContain(JSON.stringify(createInput(expected)));
		expect(
			await agent!.options.canUseTool!("mcp__emdash__content_create", createInput(expected), {
				signal: new AbortController().signal,
				toolUseID: "t",
			} as never),
		).toEqual({ behavior: "allow" });

		// Local: the lookup also goes to this dev server's EmDash, on posts only.
		expect(emdash.calls.map((c) => [c.url, c.body.params])).toEqual([
			[`http://${host}/_emdash/api/mcp`, { name: "content_get", arguments: { collection: "posts", id: TITLED } }],
		]);

		// REQ-29: the garden file gets post and nothing else.
		const gardenAfter = await readFile(gardenPath, "utf8");
		expect(gardenAfter).toBe(gardenBefore.replace("\npost:\n", `\npost: ${TITLED}\n`));
		expect(gardenAfter).toContain("stage: growing");
		const garden = (await (await call("/garden")).json()) as { slug: string; status: string }[];
		expect(garden.find((g) => g.slug === TITLED)?.status).toBe("in EmDash");

		// The lock: no more turns, pins or hand-offs, and no agent runs.
		const callsBefore = stub.calls.length;
		const locked = [
			await call(`/sessions/${TITLED}/turn`, { method: "POST", json: { text: "One more" } }),
			await call(`/sessions/${TITLED}/turn`, { method: "POST", json: { text: "One more", target: "clio" } }),
			await call(`/sessions/${TITLED}/pin`, { method: "POST", json: { version: 1 } }),
			await handOff(),
		];
		expect(locked.map((r) => r.status)).toEqual([409, 409, 409, 409]);
		expect(stub.calls.length).toBe(callsBefore);
		expect(await readFile(path.join(root, ".studio", "sessions", TITLED, "current.md"), "utf8")).toBe("# Draft 2\n\nBody 2.\n");
	});

	it("keeps a first-draft file that's already there, byte for byte, and hands off (INV-2)", async () => {
		const { draftPath, handOff, session } = await ready();
		await writeFile(draftPath, "---\ntitle: Earlier\n---\n\nThe real first draft.\n");
		const before = await readFile(draftPath);

		const res = await handOff();
		expect(res.status).toBe(200);
		expect((await readFile(draftPath)).equals(before)).toBe(true);
		expect((await session(TITLED)).handoff).toMatchObject({ firstDraft: "kept", postId: "01POST" });
	});

	it.each([
		["the query throws", { messages: [systemInit("h")], then: new Error("connect ECONNREFUSED") }, /ECONNREFUSED/],
		["the MCP tool errors", { messages: handOffReply("[UNAUTHORIZED] Invalid API token", { isError: true }) }, /Invalid API token/],
		["no content_create result", { messages: [systemInit("h"), result("h", "error_max_turns")] }, /error_max_turns/],
	] as const)("answers 502 when %s, writes nothing, and a later hand-off runs (REQ-31)", async (_, failure, reason) => {
		let attempt = 0;
		const stub = stubQuery((c) => {
			if (c.agent !== "handoff") return defaultScript(c);
			attempt += 1;
			return attempt === 1 ? { messages: [...failure.messages], then: "then" in failure ? failure.then : "end" } : defaultScript(c);
		});
		const { gardenPath, handOff, gardenBefore, session, draftPath } = await ready(stub);

		const res = await handOff();
		expect(res.status).toBe(502);
		expect(((await res.json()) as { error: string }).error).toMatch(reason);
		expect((await session(TITLED)).handoff).toBeUndefined();
		expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore);
		await expect(access(draftPath)).rejects.toThrow();

		const retry = await handOff();
		expect(retry.status).toBe(200);
		expect((await session(TITLED)).handoff).toMatchObject({ postId: "01POST", firstDraft: "written" });
		expect(await readFile(draftPath, "utf8")).toMatch(/\n# Draft 2\n\nBody 2\.\n$/);
	});

	it("saves the re-pinned version when a failed hand-off is retried after a re-pin", async () => {
		let attempt = 0;
		const stub = stubQuery((c) => {
			if (c.agent !== "handoff") return defaultScript(c);
			attempt += 1;
			return attempt === 1 ? { messages: handOffReply("[INTERNAL_ERROR] Boom", { isError: true }) } : defaultScript(c);
		});
		const { call, handOff, draftPath, session } = await ready(stub);

		expect((await handOff()).status).toBe(502);
		await call(`/sessions/${TITLED}/pin`, { method: "POST", json: { version: 1 } });
		expect((await handOff()).status).toBe(200);

		expect(await readFile(draftPath, "utf8")).toMatch(/\n---\n\n# Draft 1\n\nBody 1\.\n$/);
		expect(stub.of("handoff")[1]!.prompt).toContain('"content":"Body 1."');
		expect((await session(TITLED)).handoff).toMatchObject({ firstDraft: "written" });
	});

	it("names the first draft and the post for the title, not the garden slug", async () => {
		const stub = stubQuery();
		const { call, root, start, session } = await setup(stub.query);
		await writeFile(path.join(root, ".dev.vars"), `EMDASH_LOCAL_TOKEN=${TOKEN}\n`);
		const garden = "good-architects";
		const postSlug = "good-architects-not-good-architecture";
		await start(garden);
		await turnAll(call, "Write the first draft.", { slug: garden, target: "drafter" });
		await call(`/sessions/${garden}/pin`, { method: "POST", json: { version: 1 } });

		const res = await call(`/sessions/${garden}/hand-off`, { method: "POST", json: {} });
		expect(res.status).toBe(200);

		const file = await readFile(path.join(root, "blog-drafts", `${postSlug}.md`), "utf8");
		expect(parseFrontMatter(file).data).toMatchObject({
			title: "Good architects, not good architecture",
			source: "writing-studio",
			garden,
		});
		expect(stub.of("handoff")[0]!.prompt).toContain(`"slug":"${postSlug}"`);
		expect((await session(garden)).handoff).toMatchObject({ slug: postSlug });
		const gardenFile = parseFrontMatter(await readFile(path.join(root, "digital-garden", `${garden}.md`), "utf8"));
		expect(gardenFile.data).toMatchObject({ post: postSlug, stage: "ready" });
		await expect(access(path.join(root, "blog-drafts", `${garden}.md`))).rejects.toThrow();
	});

	it("blocks pin, turns and a second hand-off while the hand-off runs", async () => {
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		const stub = stubQuery((c) => (c.agent === "handoff" ? { ...defaultScript(c), before: gate } : defaultScript(c)));
		const { call, handOff, session, sessionFile } = await ready(stub);

		const running = handOff();
		await vi.waitFor(() => expect(stub.of("handoff")).toHaveLength(1));
		const during = [
			await call(`/sessions/${TITLED}/pin`, { method: "POST", json: { version: 1 } }),
			await call(`/sessions/${TITLED}/turn`, { method: "POST", json: { text: "One more", target: "clio" } }),
			await handOff(),
		];
		expect(during.map((r) => r.status)).toEqual([409, 409, 409]);
		expect(await call(`/sessions/${TITLED}/stop`, { method: "POST", json: {} }).then((r) => r.json())).toEqual({ stopped: false });

		release();
		expect((await running).status).toBe(200);
		expect(stub.of("handoff")).toHaveLength(1);
		expect(stub.of("clio")).toHaveLength(0);
		expect((await session(TITLED)).pinned).toBe(2);
		expect(await readFile(sessionFile("current.md", TITLED), "utf8")).toBe("# Draft 2\n\nBody 2.\n");
	});

	it("stops the hand-off agent when the client disconnects, freeing the session", async () => {
		const stub = stubQuery((c) => (c.agent === "handoff" ? { messages: [systemInit("h")], then: "wait" } : defaultScript(c)));
		const { call, session } = await ready(stub);

		const client = new AbortController();
		const request = call(`/sessions/${TITLED}/hand-off`, { method: "POST", json: {}, signal: client.signal }).catch((e: unknown) => e);
		await vi.waitFor(() => expect(stub.of("handoff")).toHaveLength(1));
		client.abort();
		await request;

		await vi.waitFor(() => expect(stub.of("handoff")[0]!.options.abortController?.signal.aborted).toBe(true));
		await vi.waitFor(async () => {
			const res = await call(`/sessions/${TITLED}/turn`, { method: "POST", json: { text: "Still there?", target: "clio" } });
			expect(res.status).toBe(200);
			await res.text();
		});
		expect((await session(TITLED)).handoff).toBeUndefined();
	});

	it("keeps the lock when linking the garden file fails after the post exists", async () => {
		let gardenPath = "";
		const stub = stubQuery((c) => {
			if (c.agent !== "handoff") return defaultScript(c);
			// The garden file goes away before EmDash answers.
			return { ...defaultScript(c), before: rm(gardenPath) };
		});
		const env = await ready(stub);
		gardenPath = env.gardenPath;
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});

		const res = await env.handOff();
		expect(res.status).toBe(500);
		expect(((await res.json()) as { error: string }).error).toMatch(/ENOENT/);
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
		expect((await env.session(TITLED)).handoff).toMatchObject({ postId: "01POST" });
		expect((await env.handOff()).status).toBe(409);
		expect(stub.of("handoff")).toHaveLength(1);
	});

	it("answers 412 without EMDASH_LOCAL_TOKEN in .dev.vars, before any agent runs or file is written (REQ-31, T-5)", async () => {
		const { stub, handOff, root, draftPath, session } = await ready(stubQuery(), { token: false });
		const check = async () => {
			const res = await handOff();
			expect(res.status).toBe(412);
			const { error } = (await res.json()) as { error: string };
			expect(error).toContain("EMDASH_LOCAL_TOKEN");
			expect(error).toContain(".dev.vars");
			expect(stub.of("handoff")).toEqual([]);
			await expect(access(draftPath)).rejects.toThrow();
			expect((await session(TITLED)).handoff).toBeUndefined();
		};
		await check();
		await writeFile(path.join(root, ".dev.vars"), "# EMDASH_LOCAL_TOKEN=commented-out\nEMDASH_TOKEN=a-production-token\nOTHER=1\n");
		await check();

		// Read fresh: adding the token makes the next hand-off run.
		await writeFile(path.join(root, ".dev.vars"), `EMDASH_LOCAL_TOKEN=${TOKEN}\n`);
		expect((await handOff()).status).toBe(200);
	});

	it("answers 409 without a pin or a title, 404 without a session", async () => {
		const stub = stubQuery();
		const { call, root, start } = await setup(stub.query);
		await writeFile(path.join(root, ".dev.vars"), `EMDASH_LOCAL_TOKEN=${TOKEN}\n`);
		const handOff = (slug: string) => call(`/sessions/${slug}/hand-off`, { method: "POST", json: {} });

		expect((await handOff(TITLED)).status).toBe(404);
		await start(TITLED);
		await turnAll(call, "Write the first draft.", { slug: TITLED, target: "drafter" });
		const noPin = await handOff(TITLED);
		expect(noPin.status).toBe(409);
		expect(((await noPin.json()) as { error: string }).error).toMatch(/Pin a version first/);

		await start(SLUG);
		await turnAll(call, "Write the first draft.", { target: "drafter" });
		await call(`/sessions/${SLUG}/pin`, { method: "POST", json: { version: 1 } });
		const noTitle = await handOff(SLUG);
		expect(noTitle.status).toBe(409);
		expect(((await noTitle.json()) as { error: string }).error).toMatch(/has no title/);
		expect(stub.of("handoff")).toEqual([]);
	});

	it("answers 409 while a turn runs", async () => {
		const stub = stubQuery((c) =>
			c.agent === "clio" && c.n === 1 ? { messages: [messageStart("sdk-clio")], then: "wait" } : defaultScript(c),
		);
		const { call, handOff } = await ready(stub);

		const running = await openTurn(call, "Hmm?", { slug: TITLED, target: "clio" });
		await running.readUntil(() => running.events.length > 0);
		const res = await handOff();
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toMatch(/Wait for the panel/);
		await call(`/sessions/${TITLED}/stop`, { method: "POST", json: {} });
		await running.readAll();
		expect(stub.of("handoff")).toEqual([]);
	});

	describe("progress", () => {
		type Git = ReturnType<typeof fakeGit>;
		const states = (p: HandoffProgress) => Object.fromEntries(p.steps.map((st) => [st.id, st.state]));
		const gated = () => {
			let release!: () => void;
			const gate = new Promise<void>((r) => (release = r));
			return { gate, release };
		};
		/** Holds `key` open until released; `reply` is what it answers then. */
		const holdCommand = (git: Git, key: string, reply: { code?: number; stderr?: string } = {}) => {
			const { gate, release } = gated();
			git.on(key, async () => {
				await gate;
				return reply;
			});
			return release;
		};

		it("answers no steps when nothing runs, and each step's state while the hand-off runs", async () => {
			const agent = gated();
			const stub = stubQuery((c) => (c.agent === "handoff" ? { ...defaultScript(c), before: agent.gate } : defaultScript(c)));
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const releasePush = holdCommand(git, "git push");
			const { call, handOff } = await ready(stub, { git });
			const progress = async () => (await (await call(`/sessions/${TITLED}/progress`)).json()) as HandoffProgress;

			expect(await progress()).toEqual({ steps: [] });
			const running = handOff();
			await vi.waitFor(() => expect(stub.of("handoff")).toHaveLength(1));
			const during = await progress();
			expect(during.steps.map((st) => [st.id, st.label])).toEqual([
				["lookup", "Check EmDash for this post"],
				["create", "Create the EmDash draft"],
				["save", "Save the first draft and link the idea"],
				["commit", "Commit the first draft"],
				["push", "Push the branch"],
				["pr", "Open the PR"],
			]);
			expect(states(during)).toEqual({
				lookup: "done",
				create: "running",
				save: "pending",
				commit: "pending",
				push: "pending",
				pr: "pending",
			});

			agent.release();
			await vi.waitFor(() => expect(git.keys()).toContain("git push"));
			expect(states(await progress())).toEqual({
				lookup: "done",
				create: "done",
				save: "done",
				commit: "done",
				push: "running",
				pr: "pending",
			});
			releasePush();
			expect((await running).status).toBe(200);
			expect(await progress()).toEqual({ steps: [] });
		});

		it("skips create when it recovers the post already in EmDash", async () => {
			const emdash = fakeEmdash();
			emdash.posts.set(TITLED, { id: "01EARLIER", title: "Teaching an agent my voice" });
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const release = holdCommand(git, "git push");
			const { call, handOff } = await ready(stubQuery(), { emdash, git });

			const running = handOff();
			await vi.waitFor(() => expect(git.keys()).toContain("git push"));
			const during = (await (await call(`/sessions/${TITLED}/progress`)).json()) as HandoffProgress;
			expect(states(during)).toMatchObject({ lookup: "done", create: "skipped", save: "done", commit: "done", push: "running" });
			release();
			expect((await running).status).toBe(200);
		});

		it("marks push failed and leaves the PR step pending when the push fails", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const { gate, release } = gated();
			// The PR result's session write waits, so the steps can be read after the push failed.
			git.on("git push", () => {
				writes.hold = gate;
				return { code: 1, stderr: "fatal: network down" };
			});
			const { call, handOff } = await ready(stubQuery(), { git });
			const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

			const running = handOff();
			await vi.waitFor(async () => {
				const p = (await (await call(`/sessions/${TITLED}/progress`)).json()) as HandoffProgress;
				expect(states(p)).toEqual({
					lookup: "done",
					create: "done",
					save: "done",
					commit: "done",
					push: "failed",
					pr: "pending",
				});
			});
			release();
			expect((await running).status).toBe(200);
			warned.mockRestore();
		});

		it("reports only commit, push and pr for a retry, with pr relabelled when it links the open PR", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			git.on("gh auth status", { code: 1, stderr: "not logged in" });
			const { call, handOff } = await ready(stubQuery(), { git });
			const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
			expect((await handOff()).status).toBe(200);
			warned.mockRestore();

			git.on("gh auth status", { code: 0 });
			git.on("gh pr list", { stdout: "https://github.com/o/r/pull/7\n" });
			const { gate, release } = gated();
			git.on("git push", () => {
				writes.hold = gate;
				return { code: 0 };
			});
			const retry = call(`/sessions/${TITLED}/pr`, { method: "POST", json: {} });
			await vi.waitFor(async () => {
				const p = (await (await call(`/sessions/${TITLED}/progress`)).json()) as HandoffProgress;
				expect(p.steps).toEqual([
					{ id: "commit", label: "Commit the first draft", state: "done" },
					{ id: "push", label: "Push the branch", state: "done" },
					{ id: "pr", label: "Link the open PR", state: "done" },
				]);
			});
			release();
			expect((await retry).status).toBe(200);
			expect(await (await call(`/sessions/${TITLED}/progress`)).json()).toEqual({ steps: [] });
		});
	});

	describe("the first-draft PR", () => {
		const FIRST = `blog-drafts/${TITLED}.md`;
		const GARDEN = `digital-garden/${TITLED}.md`;
		const TITLE = "Teaching an agent my voice";
		const argv = (git: ReturnType<typeof fakeGit>, key: string) => git.of(key).map((c) => c.args);

		it("commits only the first draft and the garden file, pushes and opens the PR, and links it (PR-1)", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const { handOff, session, root, draftPath, gardenPath, gardenBefore } = await ready(stubQuery(), { git });

			const res = await handOff();
			expect(res.status).toBe(200);
			const view = (await res.json()) as SessionView;
			expect(view.session.handoff?.pr).toEqual({ url: PR_URL, at: expect.any(String) });
			expect((await session(TITLED)).handoff?.pr).toEqual(view.session.handoff?.pr);

			expect(git.keys()).toEqual([
				"git rev-parse",
				"gh auth status",
				"git status",
				"git add",
				"git commit",
				"git push",
				"gh pr list",
				"gh pr create",
			]);
			// Exactly the two paths, by pathspec: nothing else Adam has staged or lying around.
			expect(argv(git, "git add")).toEqual([["add", "--", FIRST, GARDEN]]);
			expect(argv(git, "git commit")).toEqual([["commit", "--only", "-m", `blog: first draft of "${TITLE}"`, "--", FIRST, GARDEN]]);
			expect(argv(git, "git push")).toEqual([["push", "-u", "origin", "HEAD"]]);
			const create = argv(git, "gh pr create")[0]!;
			expect(create.slice(0, 8)).toEqual(["pr", "create", "--base", "main", "--head", `blog/${TITLED}`, "--title", `Blog draft: ${TITLE}`]);
			const body = create[9]!;
			expect(body).toContain(FIRST);
			expect(body).toContain(GARDEN);
			expect(body).toContain("The draft is only in the local EmDash.");
			// The commands run at the repo root, and no .dev.vars value reaches them.
			expect(git.calls.every((c) => c.cwd === root)).toBe(true);
			expect(JSON.stringify(git.calls)).not.toContain(TOKEN);

			// The files as the hand-off wrote them, before git ran.
			expect(await readFile(draftPath, "utf8")).toMatch(/# Draft 2/);
			expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore.replace("\npost:\n", `\npost: ${TITLED}\n`));
		});

		it("opens the PR for a recovered hand-off, with the production editor link (PR-2)", async () => {
			const emdash = fakeEmdash();
			emdash.posts.set(TITLED, { id: "01EARLIER", title: TITLE });
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const { stub, handOff, session } = await ready(stubQuery(), {
				emdash,
				git,
				vars: "EMDASH_URL=https://adamslaker.dev\n",
				target: "production",
			});

			expect((await handOff()).status).toBe(200);
			expect(stub.of("handoff")).toEqual([]);
			expect((await session(TITLED)).handoff).toMatchObject({ recovered: true, pr: { url: PR_URL } });
			expect(argv(git, "git add")).toEqual([["add", "--", FIRST, GARDEN]]);
			expect(argv(git, "gh pr create")[0]![9]).toContain("https://adamslaker.dev/_emdash/admin/content/posts/01EARLIER");
		});

		it("records the PR that's already open for the branch instead of opening another (PR-3)", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			git.on("gh pr list", { stdout: "https://github.com/o/r/pull/7\n" });
			const { handOff, session } = await ready(stubQuery(), { git });

			expect((await handOff()).status).toBe(200);
			expect((await session(TITLED)).handoff?.pr).toEqual({
				url: "https://github.com/o/r/pull/7",
				existing: true,
				at: expect.any(String),
			});
			expect(git.keys()).toContain("git push");
			expect(git.of("gh pr create")).toEqual([]);
		});

		it.each([
			["not on a blog/ branch (PR-4)", (git: ReturnType<typeof fakeGit>): void => git.on("git rev-parse", { stdout: "main\n" }), /^not on a blog\/ branch \(on main\)$/, false],
			[
				"gh isn't logged in (PR-5)",
				(git: ReturnType<typeof fakeGit>): void => git.on("gh auth status", { code: 1, stderr: "not logged in" }),
				/^gh isn't logged in to github\.com \(not logged in\): run `gh auth login`/,
				false,
			],
			[
				"nothing to commit (PR-6)",
				(git: ReturnType<typeof fakeGit>): void => git.on("git status", { stdout: "" }),
				/^nothing to commit$/,
				false,
			],
			[
				"the push fails (PR-8)",
				(git: ReturnType<typeof fakeGit>): void => git.on("git push", { code: 128, stderr: "remote: Permission denied\nfatal: unable to access\n" }),
				/^git push failed: fatal: unable to access$/,
				true,
			],
			["gh isn't installed (PR-8)", (git: ReturnType<typeof fakeGit>): void => git.on("gh auth status", notInstalled("gh")), /gh isn't installed/, false],
		] as const)("still answers 200 and keeps the hand-off when %s, recording why", async (_, arrange, reason, staged) => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			arrange(git);
			const { handOff, session, draftPath, gardenPath, gardenBefore } = await ready(stubQuery(), { git });
			const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

			const res = await handOff();
			expect(res.status).toBe(200);
			warned.mockRestore();
			const handoff = (await session(TITLED)).handoff!;
			expect(handoff).toMatchObject({ postId: "01POST", firstDraft: "written" });
			expect(handoff.pr).toEqual({ error: expect.stringMatching(reason), at: expect.any(String) });
			expect(((await res.json()) as SessionView).session.handoff?.pr).toEqual(handoff.pr);
			expect(git.keys().includes("git add")).toBe(staged);
			expect(await readFile(draftPath, "utf8")).toMatch(/# Draft 2/);
			expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore.replace("\npost:\n", `\npost: ${TITLED}\n`));
			expect((await handOff()).status).toBe(409);
		});

		it("retries after a failed push without committing again, and answers a recorded PR as it is (PR-7, PR-9)", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			git.on("git push", { code: 1, stderr: "fatal: network down" });
			const { call, handOff, session } = await ready(stubQuery(), { git });
			const retry = () => call(`/sessions/${TITLED}/pr`, { method: "POST", json: {} });
			const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

			expect((await handOff()).status).toBe(200);
			warned.mockRestore();
			expect((await session(TITLED)).handoff?.pr).toMatchObject({ error: "git push failed: fatal: network down" });

			// The commit landed; the working tree matches it now.
			git.calls.length = 0;
			git.on("git push", { code: 0 });
			git.on("git status", { stdout: "" });
			git.on("git rev-list", { stdout: "1\n" });
			const res = await retry();
			expect(res.status).toBe(200);
			expect(((await res.json()) as SessionView).session.handoff?.pr).toEqual({ url: PR_URL, at: expect.any(String) });
			expect(git.keys()).toEqual([
				"git rev-parse",
				"gh auth status",
				"git status",
				"git rev-list",
				"git push",
				"gh pr list",
				"gh pr create",
			]);
			expect((await session(TITLED)).handoff).toMatchObject({ postId: "01POST", firstDraft: "written", pr: { url: PR_URL } });

			git.calls.length = 0;
			const again = await retry();
			expect(again.status).toBe(200);
			expect(((await again.json()) as SessionView).session.handoff?.pr).toMatchObject({ url: PR_URL });
			expect(git.calls).toEqual([]);
		});

		it("answers 409 to a retry without a hand-off, or while one runs; runs it for a hand-off from before PRs (PR-9)", async () => {
			const git = fakeGit({ branch: `blog/${TITLED}` });
			const { call, handOff, session, sessionFile } = await ready(stubQuery(), { git });
			const retry = () => call(`/sessions/${TITLED}/pr`, { method: "POST", json: {} });

			const early = await retry();
			expect(early.status).toBe(409);
			expect(((await early.json()) as { error: string }).error).toMatch(/Create the EmDash draft/);
			expect(git.calls).toEqual([]);

			expect((await handOff()).status).toBe(200);
			// A session handed off before the studio opened PRs has no pr.
			const { pr: _, ...legacy } = (await session(TITLED)).handoff!;
			await writeFile(sessionFile("session.json", TITLED), JSON.stringify({ ...(await session(TITLED)), handoff: legacy }));
			git.calls.length = 0;
			let release!: () => void;
			const gate = new Promise<void>((r) => (release = r));
			git.on("git push", async () => {
				await gate;
				return { code: 0 };
			});

			const first = retry();
			await vi.waitFor(() => expect(git.keys()).toContain("git push"));
			const busy = await retry();
			expect(busy.status).toBe(409);
			release();
			expect((await first).status).toBe(200);
			expect((await session(TITLED)).handoff?.pr).toMatchObject({ url: PR_URL });
			expect(git.of("gh pr create")).toHaveLength(1);
		});
	});

	describe("EMDASH_URL and finding a post that's already there", () => {
		const TITLE = "Teaching an agent my voice";
		const ours = { id: "01EARLIER", title: TITLE };
		const recoveredRecord = (postId: string) => ({
			postId,
			slug: TITLED,
			status: "draft",
			at: expect.any(String),
			firstDraft: "written",
			recovered: true,
			pr: { url: PR_URL, at: expect.any(String) },
		});

		/** A hand-off agent that calls content_create, EmDash creates the post, and then the run fails as `end` says. */
		const createsThenFails = (emdash: ReturnType<typeof fakeEmdash>, end: "wait" | Error) =>
			stubQuery((c) => {
				if (c.agent !== "handoff") return defaultScript(c);
				emdash.posts.set(TITLED, { id: "01CREATED", title: TITLE });
				return {
					messages: [
						systemInit("h"),
						assistant("h", [{ toolUse: { id: "toolu_create", name: "mcp__emdash__content_create", input: {} } }]),
					],
					then: end,
				};
			});

		it("talks to the EmDash EMDASH_URL names and records its origin (URL-1)", async () => {
			const emdash = fakeEmdash();
			const { stub, handOff, session } = await ready(stubQuery(), {
				emdash,
				vars: "EMDASH_URL=https://adamslaker.dev/\n",
				target: "production",
			});

			const res = await handOff();
			expect(res.status).toBe(200);
			const [agent] = stub.of("handoff");
			expect(agent!.options.mcpServers).toEqual({
				emdash: {
					type: "http",
					url: "https://adamslaker.dev/_emdash/api/mcp",
					headers: { Authorization: `Bearer ${TOKEN}` },
					alwaysLoad: true,
				},
			});
			expect(agent!.options).toMatchObject({ strictMcpConfig: true, tools: [], settings: { disableClaudeAiConnectors: true } });
			expect(emdash.calls.map((c) => c.url)).toEqual(["https://adamslaker.dev/_emdash/api/mcp"]);
			expect(emdash.calls[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
			const handoff = (await session(TITLED)).handoff;
			expect(handoff).toMatchObject({ postId: "01POST", emdashUrl: "https://adamslaker.dev", firstDraft: "written" });
			expect(handoff).not.toHaveProperty("recovered");
		});

		it("hands off to the dev server's EmDash under dev:local, ignoring EMDASH_URL and EMDASH_TOKEN (T-4)", async () => {
			const emdash = fakeEmdash();
			const { stub, handOff, session, host } = await ready(stubQuery(), {
				emdash,
				vars: "EMDASH_URL=https://adamslaker.dev\nEMDASH_TOKEN=a-production-token\n",
			});

			const res = await handOff();
			expect(res.status).toBe(200);
			expect(await res.text()).not.toContain(TOKEN);
			const [agent] = stub.of("handoff");
			expect(agent!.options.mcpServers).toMatchObject({
				emdash: { url: `http://${host}/_emdash/api/mcp`, headers: { Authorization: `Bearer ${TOKEN}` } },
			});
			// No request to the EMDASH_URL origin, and no emdashUrl: the editor link stays relative.
			expect(emdash.calls.map((c) => c.url)).toEqual([`http://${host}/_emdash/api/mcp`]);
			expect(JSON.stringify(agent!.options)).not.toContain("adamslaker.dev");
			expect((await session(TITLED)).handoff).not.toHaveProperty("emdashUrl");
		});

		it.each([
			["production without EMDASH_URL (T-2)", `EMDASH_TOKEN=${TOKEN}\n`, ["EMDASH_URL", "npm run dev:local"]],
			["production without EMDASH_TOKEN (T-3)", "EMDASH_URL=https://adamslaker.dev\nEMDASH_LOCAL_TOKEN=x\n", ["EMDASH_TOKEN"]],
		])("answers 412 for %s, before any lookup, agent or write", async (_, devVars, names) => {
			const emdash = fakeEmdash();
			const { stub, handOff, root, session, draftPath } = await ready(stubQuery(), { emdash, target: "production" });
			await writeFile(path.join(root, ".dev.vars"), devVars);

			const res = await handOff();
			expect(res.status).toBe(412);
			const { error } = (await res.json()) as { error: string };
			for (const name of names) expect(error).toContain(name);
			expect(error).not.toContain(TOKEN);
			expect(stub.of("handoff")).toEqual([]);
			expect(emdash.calls).toEqual([]);
			await expect(access(draftPath)).rejects.toThrow();
			expect((await session(TITLED)).handoff).toBeUndefined();
		});

		it("answers 412 naming WRITING_STUDIO_TARGET when it's set to something other than local (T-8)", async () => {
			const emdash = fakeEmdash();
			const stub = stubQuery();
			const env = await setup(stub.query, emdash, fakeGit(), { WRITING_STUDIO_TARGET: "staging" });
			await writeFile(path.join(env.root, ".dev.vars"), `EMDASH_URL=https://adamslaker.dev\nEMDASH_TOKEN=${TOKEN}\n`);
			await env.start(TITLED);
			await turnAll(env.call, "Write the first draft.", { slug: TITLED, target: "drafter" });
			await env.call(`/sessions/${TITLED}/pin`, { method: "POST", json: { version: 1 } });

			const res = await env.call(`/sessions/${TITLED}/hand-off`, { method: "POST", json: {} });
			expect(res.status).toBe(412);
			const { error } = (await res.json()) as { error: string };
			expect(error).toContain("WRITING_STUDIO_TARGET");
			expect(error).toContain('"local"');
			expect(stub.of("handoff")).toEqual([]);
			expect(emdash.calls).toEqual([]);
		});

		it.each(["ftp://x", "https://x/admin", "not a url"])(
			"answers 412 naming EMDASH_URL for %j, before any lookup, agent or write (URL-3)",
			async (value) => {
				const emdash = fakeEmdash();
				const { stub, handOff, session, draftPath, gardenPath, gardenBefore } = await ready(stubQuery(), {
					emdash,
					vars: `EMDASH_URL=${value}\n`,
					target: "production",
				});

				const res = await handOff();
				expect(res.status).toBe(412);
				const { error } = (await res.json()) as { error: string };
				expect(error).toContain("EMDASH_URL");
				expect(error).not.toContain(value);
				expect(error).not.toContain(TOKEN);
				expect(stub.of("handoff")).toEqual([]);
				expect(emdash.calls).toEqual([]);
				await expect(access(draftPath)).rejects.toThrow();
				expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore);
				expect((await session(TITLED)).handoff).toBeUndefined();
			},
		);

		it("finishes from the post EmDash created when the run fails after content_create (R1)", async () => {
			const emdash = fakeEmdash();
			const stub = createsThenFails(emdash, new Error("socket hang up"));
			const { handOff, session, draftPath, gardenPath, gardenBefore } = await ready(stub, { emdash });

			const res = await handOff();
			expect(res.status).toBe(200);
			const view = (await res.json()) as SessionView;
			expect(view.session.handoff).toEqual(recoveredRecord("01CREATED"));
			expect((await session(TITLED)).handoff).toEqual(recoveredRecord("01CREATED"));
			expect(await readFile(draftPath, "utf8")).toMatch(/\n---\n\n# Draft 2\n\nBody 2\.\n$/);
			expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore.replace("\npost:\n", `\npost: ${TITLED}\n`));
			// One lookup before the agent, one after it failed.
			expect(emdash.calls).toHaveLength(2);
			expect(stub.of("handoff")).toHaveLength(1);
		});

		it("records the post when the client disconnects after content_create (R1, abort)", async () => {
			const emdash = fakeEmdash();
			const stub = createsThenFails(emdash, "wait");
			const { call, session, draftPath, gardenPath, gardenBefore } = await ready(stub, { emdash });

			const client = new AbortController();
			const request = call(`/sessions/${TITLED}/hand-off`, { method: "POST", json: {}, signal: client.signal }).catch(
				(e: unknown) => e,
			);
			await vi.waitFor(() => expect(emdash.posts.has(TITLED)).toBe(true));
			client.abort();
			await request;

			await vi.waitFor(async () => expect((await session(TITLED)).handoff).toEqual(recoveredRecord("01CREATED")));
			expect(await readFile(draftPath, "utf8")).toMatch(/# Draft 2/);
			await vi.waitFor(async () =>
				expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore.replace("\npost:\n", `\npost: ${TITLED}\n`)),
			);
			expect(stub.of("handoff")[0]!.options.abortController?.signal.aborted).toBe(true);
		});

		it("answers 500 when the first-draft write fails after the post exists, and the retry finishes without the agent (R2)", async () => {
			const emdash = fakeEmdash();
			// The agent's post lands in EmDash, then blog-drafts/ can't be written.
			const stub = stubQuery((c) => {
				if (c.agent === "handoff") emdash.posts.set(TITLED, { id: "01POST", title: TITLE });
				return defaultScript(c);
			});
			const { handOff, session, root, draftPath } = await ready(stub, { emdash });
			const blogDrafts = path.join(root, "blog-drafts");
			await rm(blogDrafts, { recursive: true });
			await writeFile(blogDrafts, "not a directory");

			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			const res = await handOff();
			expect(res.status).toBe(500);
			logged.mockRestore();
			expect((await session(TITLED)).handoff).toBeUndefined();
			expect(stub.of("handoff")).toHaveLength(1);

			await rm(blogDrafts);
			await mkdir(blogDrafts);
			const retry = await handOff();
			expect(retry.status).toBe(200);
			expect((await session(TITLED)).handoff).toEqual(recoveredRecord("01POST"));
			expect(await readFile(draftPath, "utf8")).toMatch(/# Draft 2/);
			expect(stub.of("handoff")).toHaveLength(1);
		});

		it("finishes from this idea's draft already in EmDash without running the agent (R3)", async () => {
			const emdash = fakeEmdash({ sse: true });
			emdash.posts.set(TITLED, ours);
			const { stub, handOff, session, draftPath } = await ready(stubQuery(), {
				emdash,
				vars: "EMDASH_URL=https://adamslaker.dev\n",
				target: "production",
			});

			const res = await handOff();
			expect(res.status).toBe(200);
			expect(stub.of("handoff")).toEqual([]);
			expect((await session(TITLED)).handoff).toEqual({ ...recoveredRecord("01EARLIER"), emdashUrl: "https://adamslaker.dev" });
			expect(await readFile(draftPath, "utf8")).toMatch(/source: writing-studio/);
		});

		it.each([
			["a different title", { id: "01OTHER", title: "Someone else's post" }],
			["a published post", { id: "01OTHER", title: TITLE, status: "published" }],
		])("answers 409 when the slug is held by %s, and runs or writes nothing (SLUG)", async (_, post) => {
			const emdash = fakeEmdash();
			emdash.posts.set(TITLED, post);
			const { stub, handOff, session, draftPath, gardenPath, gardenBefore } = await ready(stubQuery(), { emdash });

			const res = await handOff();
			expect(res.status).toBe(409);
			const { error } = (await res.json()) as { error: string };
			expect(error).toContain(TITLED);
			expect(error).toMatch(/isn't this idea's draft/);
			expect(stub.of("handoff")).toEqual([]);
			await expect(access(draftPath)).rejects.toThrow();
			expect(await readFile(gardenPath, "utf8")).toBe(gardenBefore);
			expect((await session(TITLED)).handoff).toBeUndefined();
		});

		it.each([
			["a 401", 401 as number | Error, /401/],
			["a network error", new TypeError("fetch failed"), /fetch failed/],
		])("answers 502 when the lookup fails with %s, before the agent runs (LOOKUP)", async (_, fail, reason) => {
			const emdash = fakeEmdash();
			emdash.state.fail = fail;
			const { stub, handOff, session, draftPath } = await ready(stubQuery(), { emdash });

			const res = await handOff();
			expect(res.status).toBe(502);
			const { error } = (await res.json()) as { error: string };
			expect(error).toMatch(new RegExp(`^Couldn't check EmDash for ${TITLED}: `));
			expect(error).toMatch(reason);
			expect(error).not.toContain(TOKEN);
			expect(stub.of("handoff")).toEqual([]);
			await expect(access(draftPath)).rejects.toThrow();
			expect((await session(TITLED)).handoff).toBeUndefined();
		});

		it("answers 502 on an answer that isn't JSON (LOOKUP)", async () => {
			const html = Object.assign(fakeEmdash(), {
				fetch: (async () => new Response("<html>Sign in</html>")) as typeof fetch,
			});
			const { stub, handOff } = await ready(stubQuery(), { emdash: html });
			const res = await handOff();
			expect(res.status).toBe(502);
			expect(((await res.json()) as { error: string }).error).toMatch(/^Couldn't check EmDash for /);
			expect(stub.of("handoff")).toEqual([]);
		});

		it("keeps the agent's error when the lookup after a failed run fails too (LOOKUP)", async () => {
			const emdash = fakeEmdash();
			const stub = stubQuery((c) => {
				if (c.agent !== "handoff") return defaultScript(c);
				emdash.state.fail = 503;
				return { messages: handOffReply("[INTERNAL_ERROR] Boom", { isError: true }) };
			});
			const { handOff, session } = await ready(stub, { emdash });

			const res = await handOff();
			expect(res.status).toBe(502);
			expect(((await res.json()) as { error: string }).error).toBe("EmDash didn't create the draft: [INTERNAL_ERROR] Boom");
			expect(emdash.calls).toHaveLength(2);
			expect((await session(TITLED)).handoff).toBeUndefined();
		});
	});
});

/** The role a query runs with: its system prompt's appended text. */
const roleOf = (options: Options) => {
	const sp = options.systemPrompt;
	return typeof sp === "object" && "append" in sp ? (sp.append ?? "") : "";
};
const isShapingCall = (options: Options) => (Object.values(SHAPING_ROLES) as string[]).includes(roleOf(options));

/** Shapers end each reply with a proposal; the Skeptic's also names a title, which isn't its field. */
const shapingScript: Script = (c) => {
	if (!isShapingCall(c.options)) return defaultScript(c);
	if (c.agent === "clio") {
		return { messages: reply("sdk-clio-shape", `Clio round ${c.n}: what's the hook?\n\n<proposal>{"title":"Hers"}</proposal>`) };
	}
	return {
		messages: reply(
			"sdk-skeptic-shape",
			`Skeptic round ${c.n}: who is it for?\n<proposal>{"point":"Point ${c.n}","audience":"Audience ${c.n}","title":"Not mine"}</proposal>\n`,
		),
	};
};

const FULL: ShapingFields = {
	title: "Who gets hurt if this merges?",
	point: "Decide what an agent may merge by who gets hurt, not by size.",
	audience: "Engineering leads",
};

describe("shaping sessions", () => {
	const startShaping = (call: Call_, slug = SLUG) => call("/sessions", { method: "POST", json: { slug, phase: "shaping" } });

	it("starts a shaping session that keeps the file's stage as the status (REQ-12)", async () => {
		const { call, session } = await setup();
		const res = await startShaping(call);

		expect(res.status).toBe(201);
		expect(((await res.json()) as SessionView).session).toMatchObject({ slug: SLUG, phase: "shaping", agents: {} });
		expect((await session()).phase).toBe("shaping");
		const garden = (await (await call("/garden")).json()) as { slug: string; status: string; shaping?: boolean }[];
		expect(garden.find((g) => g.slug === SLUG)).toMatchObject({ status: "seed", shaping: true });

		expect((await startShaping(call)).status).toBe(409);
		const bad = await call("/sessions", { method: "POST", json: { slug: "good-architects", phase: "sculpting" } });
		expect(bad.status).toBe(400);
	});

	it("runs only Clio and the Skeptic, with shaping roles, and saves their proposals (REQ-12, REQ-14)", async () => {
		const stub = stubQuery(shapingScript);
		const { call, root, turns, session } = await setup(stub.query);
		await startShaping(call);

		const events = await turnAll(call, "Help me shape this idea.", { target: "all" });

		expect(stub.calls.map((c) => c.agent).sort()).toEqual(["clio", "skeptic"]);
		expect(stub.maxActive()).toBe(2);
		const garden = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		for (const c of stub.calls) {
			expectLockedDown(c.options, root);
			expect(c.options.model).toBe("sonnet");
			expect(roleOf(c.options), c.agent).toBe(SHAPING_ROLES[c.agent as "clio" | "skeptic"]);
			expect(c.prompt).toContain(garden.trim());
			// No card in the body: the file's (empty) values.
			expect(c.prompt).toContain("<card>\ntitle: (empty)\npoint: (empty)\naudience: (empty)\n</card>");
		}
		expect(stub.of("clio")[0]!.prompt).toMatch(/Adam's message to you and the Skeptic:\n\nHelp me shape this idea\.$/);
		expect(stub.of("skeptic")[0]!.prompt).toMatch(/Adam's message to you and Clio:\n\nHelp me shape this idea\.$/);

		const replies = events.filter((e) => e.event === "reply").map((e) => e.data);
		expect(replies.find((r) => r.agent === "clio")).toEqual({ agent: "clio", outcome: "done", proposal: { title: "Hers" } });
		expect(replies.find((r) => r.agent === "skeptic")).toEqual({
			agent: "skeptic",
			outcome: "done",
			proposal: { point: "Point 1", audience: "Audience 1" },
		});
		expect(events.at(-1)?.event).toBe("done");

		const saved = await turns();
		expect(saved[0]).toEqual({ role: "user", text: "Help me shape this idea.", at: expect.any(String), target: "all", shaping: true });
		expect(saved.find((t) => t.role === "agent" && t.agentId === "skeptic")).toEqual({
			role: "agent",
			agentId: "skeptic",
			text: "Skeptic round 1: who is it for?",
			at: expect.any(String),
			costUsd: 0.01,
			shaping: true,
			proposal: { point: "Point 1", audience: "Audience 1" },
		});
		expect(saved.find((t) => t.role === "agent" && t.agentId === "clio")).toMatchObject({
			text: "Clio round 1: what's the hook?",
			shaping: true,
			proposal: { title: "Hers" },
		});
		expect((await session()).agents).toEqual({
			clio: { sdkSessionId: "sdk-clio-shape" },
			skeptic: { sdkSessionId: "sdk-skeptic-shape" },
		});
		// The garden file is untouched: only the middleware's write changes it.
		expect(await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8")).toBe(garden);
	});

	it("sends to the Skeptic alone, resumed, and refuses the Drafter or the Editor while shaping (REQ-13)", async () => {
		const stub = stubQuery(shapingScript);
		const { call, turns } = await setup(stub.query);
		await startShaping(call);
		await turnAll(call, "Help me shape this idea.");

		const events = await turnAll(call, "Narrower audience?", { target: "skeptic" });
		expect(stub.calls.slice(2).map((c) => c.agent)).toEqual(["skeptic"]);
		const second = stub.of("skeptic")[1]!;
		expect(second.options.resume).toBe("sdk-skeptic-shape");
		expect(second.prompt).not.toContain("<garden-idea>");
		expect(second.prompt).toMatch(/Adam's message to you:\n\nNarrower audience\?$/);
		expect(events.filter((e) => e.event === "reply").map((e) => e.data.agent)).toEqual(["skeptic"]);
		expect((await turns()).filter((t) => t.role === "user").at(-1)).toEqual({
			role: "user",
			text: "Narrower audience?",
			at: expect.any(String),
			target: "skeptic",
			shaping: true,
		});

		const lines = (await turns()).length;
		for (const target of ["drafter", "editor"]) {
			const res = await call(`/sessions/${SLUG}/turn`, { method: "POST", json: { text: "Hi", target } });
			expect(res.status, target).toBe(400);
			expect(((await res.json()) as { error: string }).error).toMatch(/While shaping/);
		}
		expect(await turns()).toHaveLength(lines);
		expect(stub.calls).toHaveLength(3);
	});

	it.each([
		["no block", "Just questions.", "Just questions."],
		["broken JSON", 'Hm.\n<proposal>{"point": "P",</proposal>', 'Hm.\n<proposal>{"point": "P",</proposal>'],
		["no own fields", 'Hm.\n<proposal>{"title":"Not mine"}</proposal>', "Hm."],
	])("saves a reply with %s without a proposal (REQ-14)", async (_, text, saved) => {
		const stub = stubQuery(() => ({ messages: reply("sdk-skeptic-shape", text) }));
		const { call, turns } = await setup(stub.query);
		await startShaping(call);

		const events = await turnAll(call, "Go", { target: "skeptic" });
		expect(events.find((e) => e.event === "reply")?.data).toEqual({ agent: "skeptic", outcome: "done" });
		const line = (await turns()).at(-1)!;
		expect(line).toMatchObject({ role: "agent", agentId: "skeptic", text: saved, shaping: true });
		expect(line).not.toHaveProperty("proposal");
	});

	it("saves no proposal for a stopped reply, and keeps its text without the half block", async () => {
		const stub = stubQuery(() => ({
			messages: [systemInit("sdk-c"), messageStart("sdk-c"), textDelta("sdk-c", 'Options.\n<proposal>{"title":"Ha')],
			then: "wait",
		}));
		const { call, turns } = await setup(stub.query);
		await startShaping(call);

		const turn = await openTurn(call, "Go", { target: "clio" });
		await turn.readUntil(() => turn.events.some((e) => e.event === "delta"));
		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		await turn.readAll();
		const line = (await turns()).at(-1)!;
		expect(line).toMatchObject({ agentId: "clio", text: "Options.", stopped: true, shaping: true });
		expect(line).not.toHaveProperty("proposal");
	});

	it("gives the shapers Adam's card from the body, else the file's values, and refuses a bad card", async () => {
		const stub = stubQuery(shapingScript);
		const { call } = await setup(stub.query);
		const growing = "teaching-an-agent-my-voice";
		await startShaping(call, growing);

		await turnAll(call, "Go", { slug: growing, target: "clio" });
		expect(stub.of("clio")[0]!.prompt).toContain("<card>\ntitle: Teaching an agent my voice\npoint: (empty)\naudience: (empty)\n</card>");

		const res = await call(`/sessions/${growing}/turn`, {
			method: "POST",
			json: { text: "Go", target: "clio", card: { title: "  Mine  ", point: "My\npoint", audience: "" } },
		});
		await res.text();
		expect(stub.of("clio")[1]!.prompt).toContain("<card>\ntitle: Mine\npoint: My point\naudience: (empty)\n</card>");

		for (const card of ["x", null, [1], { title: 3 }]) {
			const bad = await call(`/sessions/${growing}/turn`, { method: "POST", json: { text: "Go", card } });
			expect(bad.status, JSON.stringify(card)).toBe(400);
		}
		expect(stub.calls).toHaveLength(2);
	});

	it("GET /garden/:slug answers the file's text, 404 for an unknown idea", async () => {
		const { call, root } = await setup();
		const res = await call(`/garden/${SLUG}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ slug: SLUG, text: await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8") });
		expect((await call("/garden/no-such-idea")).status).toBe(404);
		expect((await call("/garden/README")).status).toBe(404);
	});
});

describe("shaping writes", () => {
	const gardenPath = (root: string, slug = SLUG) => path.join(root, "digital-garden", `${slug}.md`);

	/** A shaping session for the seed with one round to both shapers. */
	async function shaped(stub = stubQuery(shapingScript)) {
		const env = await setup(stub.query);
		await env.call("/sessions", { method: "POST", json: { slug: SLUG, phase: "shaping" } });
		await turnAll(env.call, "Help me shape this idea.");
		/** Writes `card` with the preview the page would show, unless `preview` is given. */
		const write = async (card: ShapingFields, { notes = false, preview }: { notes?: boolean; preview?: string } = {}) => {
			const view = (await (await env.call(`/sessions/${SLUG}`)).json()) as SessionView;
			const before = await readFile(gardenPath(env.root), "utf8");
			const expected = shapeGardenFile(before, card, {
				notes: notes ? shapingNotes(view.turns, view.session.shaped?.through ?? 0) : [],
				today: localDate(),
			}).text;
			const res = await env.call(`/sessions/${SLUG}/shape`, { method: "POST", json: { ...card, notes, preview: preview ?? expected } });
			return { res, before, expected };
		};
		return { ...env, stub, write };
	}

	it("writes a ready seed: the three fields, ready and today, the body byte for byte (REQ-17)", async () => {
		const { write, root, session, turns } = await shaped();
		const { res, before, expected } = await write(FULL);

		expect(res.status).toBe(200);
		const result = (await res.json()) as ShapeResult;
		const after = await readFile(gardenPath(root), "utf8");
		expect(after).toBe(expected);
		expect(result.text).toBe(after);
		const changed = after.split("\n").filter((l, i) => l !== before.split("\n")[i]);
		expect(changed.sort()).toEqual(
			[
				"stage: ready",
				`tended: ${localDate()}`,
				`title: ${FULL.title}`,
				`point: ${FULL.point}`,
				`audience: ${FULL.audience}`,
			].sort(),
		);
		expect(parseFrontMatter(after).body).toBe(parseFrontMatter(before).body);
		expect(result.item).toMatchObject({ slug: SLUG, stage: "ready", status: "ready", title: FULL.title, shaping: true });
		const through = (await turns()).length;
		expect(result.view.session.shaped).toEqual({ through, at: expect.any(String) });
		expect((await session()).shaped).toEqual(result.view.session.shaped);
		expect(result.view.turns).toHaveLength(through);
	});

	it("writes the card, not the proposal: Adam's title wins (REQ-15)", async () => {
		const { write, root } = await shaped();
		const { res } = await write({ ...FULL, title: "Mine" });
		expect(res.status).toBe(200);
		expect(parseFrontMatter(await readFile(gardenPath(root), "utf8")).data.title).toBe("Mine");
	});

	it("answers 409 and writes nothing when the preview isn't what the write makes now (REQ-16)", async () => {
		const { write, root, session, call } = await shaped();
		const before = await readFile(gardenPath(root), "utf8");

		const stale = await write(FULL, { preview: "---\nstage: seed\n---\n" });
		expect(stale.res.status).toBe(409);
		expect(((await stale.res.json()) as { error: string }).error).toBe(
			`digital-garden/${SLUG}.md changed since the preview. Check it again.`,
		);
		expect(await readFile(gardenPath(root), "utf8")).toBe(before);

		// The file changed after the page read it: the page's preview is of the old file.
		const pagePreview = shapeGardenFile(before, FULL, { notes: [], today: localDate() }).text;
		const edited = before.replace("## Notes\n", "## Notes\n\nAdded by hand.\n");
		await writeFile(gardenPath(root), edited);
		const res = await call(`/sessions/${SLUG}/shape`, { method: "POST", json: { ...FULL, notes: false, preview: pagePreview } });
		expect(res.status).toBe(409);
		expect(await readFile(gardenPath(root), "utf8")).toBe(edited);

		// The page previewed without notes but asks for them.
		const notes = await call(`/sessions/${SLUG}/shape`, {
			method: "POST",
			json: { ...FULL, notes: true, preview: shapeGardenFile(edited, FULL, { notes: [], today: localDate() }).text },
		});
		expect(notes.status).toBe(409);
		expect(await readFile(gardenPath(root), "utf8")).toBe(edited);
		expect((await session()).shaped).toBeUndefined();
	});

	it("saves progress with an empty point: title and audience set, point and stage kept (REQ-18)", async () => {
		const { write, root } = await shaped();
		const { res, before } = await write({ ...FULL, point: "" });
		expect(res.status).toBe(200);
		const after = await readFile(gardenPath(root), "utf8");
		const changed = after.split("\n").filter((l, i) => l !== before.split("\n")[i]);
		expect(changed.sort()).toEqual([`audience: ${FULL.audience}`, `tended: ${localDate()}`, `title: ${FULL.title}`].sort());
		expect(after).toContain("\npoint:\n");
		expect(after).toContain("\nstage: seed\n");
		expect(((await res.json()) as ShapeResult).item).toMatchObject({ status: "seed", shaping: true });
	});

	it("appends shaping notes, and a second write only the lines since the first (REQ-19)", async () => {
		const { write, root, call } = await shaped();
		const today = localDate();
		const first = await write({ ...FULL, point: "" }, { notes: true });
		expect(first.res.status).toBe(200);
		const afterFirst = await readFile(gardenPath(root), "utf8");
		expect(afterFirst).toBe(first.expected);
		expect(
			afterFirst.endsWith(
				`\n## Shaping notes (${today})\n\n- You: Help me shape this idea.\n- Clio proposed the title "Hers".\n- The Skeptic proposed the point "Point 1" and the audience "Audience 1".\n`,
			),
		).toBe(true);

		await turnAll(call, "Sharper point, please.", { target: "skeptic" });
		const second = await write(FULL, { notes: true });
		expect(second.res.status).toBe(200);
		const afterSecond = await readFile(gardenPath(root), "utf8");
		expect(
			afterSecond.endsWith(
				`\n## Shaping notes (${today})\n\n- You: Sharper point, please.\n- The Skeptic proposed the point "Point 2" and the audience "Audience 2".\n`,
			),
		).toBe(true);
		expect(afterSecond.match(/## Shaping notes/g)).toHaveLength(2);

		// Nothing new since: nothing is appended, and nothing else changes either.
		const third = await write(FULL, { notes: true });
		expect(third.res.status).toBe(200);
		expect(await readFile(gardenPath(root), "utf8")).toBe(afterSecond);
	});

	it("answers 400 for a missing preview or a field that isn't text, 404 without a session", async () => {
		const { call, root } = await shaped();
		const before = await readFile(gardenPath(root), "utf8");
		const post = (json: unknown, slug = SLUG) => call(`/sessions/${slug}/shape`, { method: "POST", json });

		expect((await post({ ...FULL, notes: false })).status).toBe(400);
		expect((await post({ ...FULL, title: 3, notes: false, preview: before })).status).toBe(400);
		expect((await post({ title: "T", point: "P", notes: false, preview: before })).status).toBe(400);
		expect((await post({ ...FULL, notes: "yes", preview: before })).status).toBe(400);
		expect((await post({ ...FULL, notes: false, preview: before }, "good-architects")).status).toBe(404);
		expect(await readFile(gardenPath(root), "utf8")).toBe(before);
	});

	it("answers 409 while a turn runs, and for a drafting session", async () => {
		const stub = stubQuery((c) =>
			c.agent === "clio" && c.n === 2 ? { messages: [messageStart("sdk-clio-shape")], then: "wait" } : shapingScript(c),
		);
		const { call, write, root, start } = await shaped(stub);
		const before = await readFile(gardenPath(root), "utf8");

		const running = await openTurn(call, "More titles?", { target: "clio" });
		await running.readUntil(() => running.events.length > 0);
		const busy = await write(FULL);
		expect(busy.res.status).toBe(409);
		expect(((await busy.res.json()) as { error: string }).error).toMatch(/Wait for Clio and the Skeptic/);
		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		await running.readAll();
		expect(await readFile(gardenPath(root), "utf8")).toBe(before);

		await start("good-architects");
		const ready = await readFile(gardenPath(root, "good-architects"), "utf8");
		const drafting = await call("/sessions/good-architects/shape", {
			method: "POST",
			json: { ...FULL, notes: false, preview: shapeGardenFile(ready, FULL, { notes: [], today: localDate() }).text },
		});
		expect(drafting.status).toBe(409);
		expect(await readFile(gardenPath(root, "good-architects"), "utf8")).toBe(ready);
	});
});

describe("moving on to drafting", () => {
	it("switches the same session to drafting with fresh agents, and the next turn runs the panel (REQ-17)", async () => {
		const stub = stubQuery(shapingScript);
		const { call, root, session, turns } = await setup(stub.query);
		await call("/sessions", { method: "POST", json: { slug: SLUG, phase: "shaping" } });
		await turnAll(call, "Help me shape this idea.");
		await turnAll(call, "Narrower?", { target: "skeptic" });
		const text = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		const preview = shapeGardenFile(text, FULL, { notes: [], today: localDate() }).text;
		expect((await call(`/sessions/${SLUG}/shape`, { method: "POST", json: { ...FULL, notes: false, preview } })).status).toBe(200);
		const view = (await (await call(`/sessions/${SLUG}`)).json()) as SessionView;

		const res = await call(`/sessions/${SLUG}/draft`, { method: "POST", json: {} });
		expect(res.status).toBe(200);
		const switched = (await res.json()) as SessionView;
		expect(switched.session).toMatchObject({ phase: "drafting", agents: {} });
		expect(switched.turns).toEqual(view.turns);
		expect((await session()).phase).toBe("drafting");
		const garden = (await (await call("/garden")).json()) as { slug: string; status: string; shaping?: boolean }[];
		expect(garden.find((g) => g.slug === SLUG)).toMatchObject({ status: "drafting" });
		expect(garden.find((g) => g.slug === SLUG)).not.toHaveProperty("shaping");

		// No more shaping writes, and no second switch.
		expect((await call(`/sessions/${SLUG}/shape`, { method: "POST", json: { ...FULL, notes: false, preview } })).status).toBe(409);
		expect((await call(`/sessions/${SLUG}/draft`, { method: "POST", json: {} })).status).toBe(409);

		const before = stub.calls.length;
		await turnAll(call, "Write the first draft.");
		const panel = stub.calls.slice(before);
		expect(panel.map((c) => c.agent).sort()).toEqual([...PANEL].sort());
		const shapedFile = await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8");
		expect(shapedFile).toContain(`title: ${FULL.title}`);
		for (const c of panel) {
			// Fresh SDK sessions with the panel roles and the shaped file.
			expect(c.options.resume, c.agent).toBeUndefined();
			expect(roleOf(c.options), c.agent).toBe(AGENTS[c.agent as keyof typeof AGENTS].role);
			expect(c.prompt, c.agent).toContain(shapedFile.trim());
			expect(c.prompt, c.agent).not.toContain("<card>");
		}
		const saved = await turns();
		expect(saved.find((t) => t.role === "agent" && t.agentId === "drafter")).toMatchObject({ version: 1, summary: "First draft" });
		expect((await session()).agents).toEqual({
			drafter: { sdkSessionId: "sdk-drafter" },
			clio: { sdkSessionId: "sdk-clio" },
			editor: { sdkSessionId: "sdk-editor" },
			skeptic: { sdkSessionId: "sdk-skeptic" },
		});
	});

	it("keeps shaping replies out of the Drafter's panel comments, and numbers versions from v1 (REQ-17)", async () => {
		const stub = stubQuery(shapingScript);
		const { call } = await setup(stub.query);
		await call("/sessions", { method: "POST", json: { slug: SLUG, phase: "shaping" } });
		await turnAll(call, "Help me shape this idea.");
		await call(`/sessions/${SLUG}/draft`, { method: "POST", json: {} });

		const first = await turnAll(call, "Write the first draft.");
		expect(first.find((e) => e.event === "reply" && e.data.agent === "drafter")?.data).toMatchObject({ version: 1 });
		expect(stub.of("drafter")[0]!.prompt).not.toContain("<panel-comments>");
		const second = await turnAll(call, "Lead with the hook");
		expect(second.find((e) => e.event === "reply" && e.data.agent === "drafter")?.data).toMatchObject({ version: 2 });

		const drafter = stub.of("drafter")[1]!.prompt;
		const comments = /<panel-comments>[\s\S]*?\n\n([\s\S]*)\n<\/panel-comments>/.exec(drafter)![1]!.split("\n\n");
		expect(comments.sort()).toEqual(
			["Clio (on the idea): clio comment 2", "Editor (on the idea): editor comment 1", "Skeptic (on the idea): skeptic comment 2"].sort(),
		);
		expect(drafter).not.toMatch(/round 1|Hers|Point 1/);
	});

	it("answers 409 while a turn runs or for a drafting session, 404 without one", async () => {
		const stub = stubQuery((c) =>
			isShapingCall(c.options) && c.agent === "clio" ? { messages: [messageStart("s")], then: "wait" } : shapingScript(c),
		);
		const { call, session, start } = await setup(stub.query);
		const draft = (slug = SLUG) => call(`/sessions/${slug}/draft`, { method: "POST", json: {} });

		expect((await draft()).status).toBe(404);
		await call("/sessions", { method: "POST", json: { slug: SLUG, phase: "shaping" } });
		const running = await openTurn(call, "Help me shape this idea.", { target: "clio" });
		await running.readUntil(() => running.events.length > 0);
		expect((await draft()).status).toBe(409);
		expect((await session()).phase).toBe("shaping");
		await call(`/sessions/${SLUG}/stop`, { method: "POST", json: {} });
		await running.readAll();
		expect((await draft()).status).toBe(200);

		await start("good-architects");
		const res = await draft("good-architects");
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toMatch(/drafting already/);
	});
});
