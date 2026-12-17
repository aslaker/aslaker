// @vitest-environment node
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	AGENTS,
	agentOptions,
	agentPrompt,
	EMDASH_TOOLS,
	emdashGate,
	READ_DENY_RULES,
	READ_TOOLS,
	readGate,
	runTurn,
	SHAPING_ROLES,
	shapingPrompt,
	type QueryFn,
} from "./agent.ts";
import { makeRepo, messageStart, result, systemInit, textDelta, untilAborted } from "./test-fixtures.ts";
import { AGENT_IDS, SHAPER_IDS } from "./types.ts";

const appendOf = (options: ReturnType<typeof agentOptions>) => {
	const { systemPrompt } = options;
	return typeof systemPrompt === "object" && "append" in systemPrompt ? (systemPrompt.append ?? "") : "";
};

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

describe("agentOptions", () => {
	it("locks every panel agent down: read tools, secrets denied, no MCP, no connectors, no hooks (INV-4, INV-7, INV-8)", () => {
		for (const agentId of AGENT_IDS) {
			const abortController = new AbortController();
			const options = agentOptions({ agentId, root: "/repo", abortController });

			expect(options).toMatchObject({
				cwd: "/repo",
				settingSources: ["project"],
				skills: ["writing-style"],
				strictMcpConfig: true,
				mcpServers: {},
				settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
				tools: ["Read", "Glob", "Skill"],
				allowedTools: ["Skill"],
				disallowedTools: ["Read(./.dev.vars*)", "Read(./.env*)", "Read(./.wrangler/**)"],
				includePartialMessages: true,
				systemPrompt: { type: "preset", preset: "claude_code" },
			});
			expect(options.abortController).toBe(abortController);
			expect(typeof options.canUseTool).toBe("function");
			expect(options).not.toHaveProperty("resume");
		}
		expect(READ_TOOLS).toEqual(["Read", "Glob", "Skill"]);
		expect(READ_DENY_RULES).toHaveLength(3);
	});

	it("runs the Drafter on Opus and the commenters on Sonnet (REQ-25)", () => {
		const model = (agentId: (typeof AGENT_IDS)[number]) =>
			agentOptions({ agentId, root: "/repo", abortController: new AbortController() }).model;
		expect(AGENT_IDS.map(model)).toEqual(["opus", "sonnet", "sonnet", "sonnet"]);
	});

	it("tells every agent to load writing-style first, and only the Drafter to write the post (INV-8, REQ-22)", () => {
		for (const agentId of AGENT_IDS) {
			const append = appendOf(agentOptions({ agentId, root: "/repo", abortController: new AbortController() }));
			expect(append).toMatch(/load the writing-style skill/);
			expect(append).toMatch(/VOICE\.md/);
			expect(append).toMatch(/LEARNED\.md/);
		}
		const drafter = appendOf(agentOptions({ agentId: "drafter", root: "/repo", abortController: new AbortController() }));
		expect(drafter).toMatch(/full post in Markdown/);
		expect(drafter).toContain("<!-- change: First draft -->");
		expect(drafter).toMatch(/under 12 words/);

		for (const agentId of ["clio", "editor", "skeptic"] as const) {
			const append = appendOf(agentOptions({ agentId, root: "/repo", abortController: new AbortController() }));
			expect(append).toMatch(/at most 150 words/);
			expect(append).toMatch(/Never rewrite the post/);
		}
		expect(AGENTS.clio.role).toMatch(/hook.*title.*slop.*voice/s);
		expect(AGENTS.editor.role).toMatch(/LEARNED\.md/);
		expect(AGENTS.skeptic.role).toMatch(/point earned.*audience/s);
	});

	it("resumes the agent's saved SDK session when there is one", () => {
		const options = agentOptions({ agentId: "clio", root: "/repo", resume: "sdk-c", abortController: new AbortController() });
		expect(options.resume).toBe("sdk-c");
	});

	it("gates every panel agent's tools with the repo's read gate (INV-7)", async () => {
		const r = await makeRepo();
		cleanups.push(r.cleanup);
		await mkdir(path.join(r.root, ".claude", "skills", "writing-style"), { recursive: true });
		await writeFile(path.join(r.root, ".claude", "skills", "writing-style", "VOICE.md"), "Voice");
		await writeFile(path.join(r.root, ".dev.vars"), "EMDASH_TOKEN=secret\n");
		const opts = { signal: new AbortController().signal, toolUseID: "t1" } as never;

		for (const agentId of AGENT_IDS) {
			const { canUseTool } = agentOptions({ agentId, root: r.root, abortController: new AbortController() });
			expect(await canUseTool!("Read", { file_path: ".claude/skills/writing-style/VOICE.md" }, opts), agentId).toEqual({
				behavior: "allow",
			});
			expect(await canUseTool!("Read", { file_path: "/etc/hosts" }, opts), agentId).toMatchObject({ behavior: "deny" });
			expect(await canUseTool!("Read", { file_path: ".dev.vars" }, opts), agentId).toMatchObject({ behavior: "deny" });
		}
	});
});

describe("agentOptions while shaping", () => {
	const lockdown = {
		cwd: "/repo",
		settingSources: ["project"],
		skills: ["writing-style"],
		strictMcpConfig: true,
		mcpServers: {},
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
		tools: ["Read", "Glob", "Skill"],
		allowedTools: ["Skill"],
		disallowedTools: ["Read(./.dev.vars*)", "Read(./.env*)", "Read(./.wrangler/**)"],
		includePartialMessages: true,
		model: "sonnet",
	};

	it("swaps in the shaping role and keeps the panel's lockdown (INV-7, INV-8)", () => {
		for (const agentId of SHAPER_IDS) {
			const panel = agentOptions({ agentId, root: "/repo", resume: "sdk-s", abortController: new AbortController() });
			const shaping = agentOptions({ agentId, root: "/repo", resume: "sdk-s", abortController: new AbortController(), shaping: true });

			expect(shaping).toMatchObject({ ...lockdown, resume: "sdk-s" });
			expect(typeof shaping.canUseTool).toBe("function");
			expect(appendOf(shaping)).toBe(SHAPING_ROLES[agentId]);
			expect(appendOf(panel)).toBe(AGENTS[agentId].role);
			// Everything but the role is the panel's.
			const { systemPrompt: _a, canUseTool: _b, abortController: _c, ...rest } = shaping;
			const { systemPrompt: _d, canUseTool: _e, abortController: _f, ...panelRest } = panel;
			expect(rest).toEqual(panelRest);
		}
	});

	it("refuses to shape with the Drafter or the Editor", () => {
		for (const agentId of ["drafter", "editor"] as const) {
			expect(() => agentOptions({ agentId, root: "/repo", abortController: new AbortController(), shaping: true })).toThrow(
				/doesn't shape/,
			);
		}
	});

	it("gives each shaper writing-style, the garden, its own fields, the limits and the proposal block (REQ-12, INV-8)", () => {
		for (const agentId of SHAPER_IDS) {
			const role = SHAPING_ROLES[agentId];
			expect(role).toMatch(/load the writing-style skill/);
			expect(role).toMatch(/VOICE\.md/);
			expect(role).toMatch(/digital-garden\//);
			expect(role).toMatch(/README/);
			expect(role).toMatch(/at most three questions, one line each/);
			expect(role).toMatch(/within 150 words/);
			expect(role).toMatch(/exactly one block/);
			expect(role).toMatch(/nothing after it/);
			expect(role).toMatch(/even when it hasn't changed/);
			expect(role).toMatch(/read files in this repo but not change them/);
		}
		expect(SHAPING_ROLES.clio).toMatch(/^You are Clio\b/);
		expect(SHAPING_ROLES.clio).toMatch(/working title/);
		expect(SHAPING_ROLES.clio).toContain('<proposal>{"title": "…"}</proposal>');
		expect(SHAPING_ROLES.skeptic).toMatch(/^You are the Skeptic\b/);
		expect(SHAPING_ROLES.skeptic).toMatch(/point \(the main claim, in one sentence\)/);
		expect(SHAPING_ROLES.skeptic).toMatch(/audience \(who it's for, in a phrase\)/);
		expect(SHAPING_ROLES.skeptic).toContain('<proposal>{"point": "…", "audience": "…"}</proposal>');
	});
});

describe("shapingPrompt", () => {
	const gardenText = "---\nstage: seed\ntitle:\n---\n\n## Seed\n\nThe idea.\n";
	const card = { title: "Hers", point: "", audience: "Engineering leads" };

	it("gives a first turn the garden file, then the card, then Adam's message to both (REQ-12)", () => {
		const clio = shapingPrompt({ agentId: "clio", gardenText, message: "Help me shape this idea.", resuming: false, target: "all", card });
		expect(clio).toContain("<garden-idea>\n---\nstage: seed\ntitle:\n---\n\n## Seed\n\nThe idea.\n</garden-idea>");
		expect(clio).toContain("<card>\ntitle: Hers\npoint: (empty)\naudience: Engineering leads\n</card>");
		expect(clio).toMatch(/Adam's message to you and the Skeptic:\n\nHelp me shape this idea\.$/);
		expect(clio.indexOf("</garden-idea>")).toBeLessThan(clio.indexOf("<card>"));

		const skeptic = shapingPrompt({ agentId: "skeptic", gardenText, message: "Go", resuming: false, target: "all", card });
		expect(skeptic).toMatch(/Adam's message to you and Clio:\n\nGo$/);
	});

	it("gives a resumed turn the card and the message only, to the one addressed (REQ-13)", () => {
		const prompt = shapingPrompt({ agentId: "skeptic", gardenText, message: "Narrower", resuming: true, target: "skeptic", card });
		expect(prompt).not.toContain("<garden-idea>");
		expect(prompt).toContain("<card>");
		expect(prompt).toMatch(/Adam's message to you:\n\nNarrower$/);
	});
});

describe("readGate", () => {
	const signal = new AbortController().signal;
	const ask = (gate: ReturnType<typeof readGate>, tool: string, input: Record<string, unknown>) =>
		gate(tool, input, { signal, toolUseID: "t1" } as never);

	async function repo() {
		const r = await makeRepo();
		cleanups.push(r.cleanup);
		await mkdir(path.join(r.root, ".claude", "skills", "writing-style"), { recursive: true });
		await writeFile(path.join(r.root, ".claude", "skills", "writing-style", "VOICE.md"), "Voice");
		await writeFile(path.join(r.root, ".dev.vars"), "EMDASH_TOKEN=secret\n");
		return r.root;
	}

	it("allows reads of repo files, like the voice files (INV-7)", async () => {
		const root = await repo();
		const gate = readGate(root);
		for (const file_path of [
			".claude/skills/writing-style/VOICE.md",
			path.join(root, ".claude/skills/writing-style/VOICE.md"),
			"digital-garden/README.md",
		]) {
			expect(await ask(gate, "Read", { file_path })).toEqual({ behavior: "allow" });
		}
	});

	it("denies secrets, paths outside the repo and anything but Read and Glob (INV-7)", async () => {
		const root = await repo();
		const gate = readGate(root);
		for (const file_path of [
			".dev.vars",
			path.join(root, ".dev.vars"),
			".dev.vars.example",
			".env",
			".env.local",
			".wrangler/x",
			".wrangler/state/v3/d1/db.sqlite",
			"src/../.dev.vars",
			"/etc/hosts",
			"../x",
			path.join(root, "..", "x"),
		]) {
			expect(await ask(gate, "Read", { file_path }), file_path).toMatchObject({ behavior: "deny" });
		}
		expect(await ask(gate, "Read", {})).toMatchObject({ behavior: "deny" });
		for (const tool of ["Write", "Edit", "Bash", "Grep", "WebFetch", "Task", "mcp__emdash__content_create"]) {
			expect(await ask(gate, tool, { file_path: "README.md" }), tool).toMatchObject({
				behavior: "deny",
				message: expect.stringContaining(tool),
			});
		}
	});

	it("denies a symlink in the repo that points at a secret or outside", async () => {
		const root = await repo();
		await symlink(path.join(root, ".dev.vars"), path.join(root, "innocent.txt"));
		await symlink("/etc/hosts", path.join(root, "hosts.txt"));
		const gate = readGate(root);
		expect(await ask(gate, "Read", { file_path: "innocent.txt" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Read", { file_path: "hosts.txt" })).toMatchObject({ behavior: "deny" });
	});

	it("allows Glob inside the repo with a relative pattern, and denies the rest", async () => {
		const root = await repo();
		const gate = readGate(root);
		expect(await ask(gate, "Glob", { pattern: "**/*.md" })).toEqual({ behavior: "allow" });
		expect(await ask(gate, "Glob", { pattern: "*.md", path: path.join(root, "digital-garden") })).toEqual({ behavior: "allow" });
		expect(await ask(gate, "Glob", { pattern: "*", path: "/etc" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "*", path: ".wrangler" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "../**/*" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "/etc/*" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", {})).toMatchObject({ behavior: "deny" });
	});
});

describe("emdashGate", () => {
	it("allows the six draft tools with draft-only input (INV-3)", async () => {
		expect(EMDASH_TOOLS).toEqual([
			"mcp__emdash__content_list",
			"mcp__emdash__content_get",
			"mcp__emdash__content_create",
			"mcp__emdash__content_update",
			"mcp__emdash__content_compare",
			"mcp__emdash__schema_get_collection",
		]);
		for (const tool of EMDASH_TOOLS) {
			expect(await emdashGate(tool, { collection: "posts" }), tool).toEqual({ behavior: "allow" });
		}
		expect(await emdashGate("mcp__emdash__content_create", { collection: "posts", status: "draft", data: {} })).toEqual({
			behavior: "allow",
		});
		expect(await emdashGate("mcp__emdash__content_update", { collection: "posts", id: "1", data: { title: "T" } })).toEqual({
			behavior: "allow",
		});
	});

	it("denies publish, delete and schema tools, and any other server's tools (INV-3)", async () => {
		for (const tool of [
			"mcp__emdash__content_publish",
			"mcp__emdash__content_unpublish",
			"mcp__emdash__content_delete",
			"mcp__emdash__content_permanent_delete",
			"mcp__emdash__content_schedule",
			"mcp__emdash__schema_delete_collection",
			"mcp__other__content_create",
			"Read",
		]) {
			expect(await emdashGate(tool, {}), tool).toMatchObject({ behavior: "deny", message: expect.stringContaining(tool) });
		}
	});

	it("denies a content_create or content_update that publishes or unpublishes (INV-3)", async () => {
		const deny = { behavior: "deny" };
		expect(await emdashGate("mcp__emdash__content_create", { collection: "posts", data: {}, status: "published" })).toMatchObject(deny);
		expect(await emdashGate("mcp__emdash__content_create", { collection: "posts", data: {}, publishedAt: "2026-12-16" })).toMatchObject(deny);
		expect(await emdashGate("mcp__emdash__content_create", { collection: "posts", data: {}, publishedAt: null })).toMatchObject(deny);
		expect(await emdashGate("mcp__emdash__content_update", { id: "1", status: "draft" })).toMatchObject(deny);
		expect(await emdashGate("mcp__emdash__content_update", { id: "1", status: "published" })).toMatchObject(deny);
		expect(await emdashGate("mcp__emdash__content_update", { id: "1", publishedAt: "2026-12-16" })).toMatchObject(deny);
	});
});

describe("agentPrompt", () => {
	const gardenText = "---\nstage: seed\n---\n\n## Seed\n\nThe idea.\n";

	it("sends the Drafter the whole garden file and the message on its first turn", () => {
		const prompt = agentPrompt({ agentId: "drafter", gardenText, message: "Write the first draft.", resuming: false, target: "all" });
		expect(prompt).toContain("<garden-idea>\n---\nstage: seed\n---\n\n## Seed\n\nThe idea.\n</garden-idea>");
		expect(prompt.trimEnd().endsWith("Write the first draft.")).toBe(true);
	});

	it("sends a resumed Drafter only the message, plus the panel's comments since its last version", () => {
		expect(agentPrompt({ agentId: "drafter", gardenText, message: "Tighten it up", resuming: true, target: "drafter" })).toBe(
			"Tighten it up",
		);
		const prompt = agentPrompt({
			agentId: "drafter",
			gardenText,
			message: "Use Clio's hook",
			resuming: true,
			target: "all",
			panelComments: [
				{ agentId: "clio", text: "Lead with the bug." },
				{ agentId: "skeptic", text: "Who is this for?" },
			],
		});
		expect(prompt.startsWith("Use Clio's hook\n\n<panel-comments>")).toBe(true);
		expect(prompt).toContain("Act on it only where Adam's message asks you to.");
		expect(prompt).toContain("Each comment names the version its author read");
		expect(prompt).toContain("Clio (on the idea): Lead with the bug.");
		expect(prompt).toContain("Skeptic (on the idea): Who is this for?");
		expect(prompt).not.toContain("<garden-idea>");
	});

	it("labels each comment with the version its author read", () => {
		const prompt = agentPrompt({
			agentId: "drafter",
			gardenText,
			message: "Go",
			resuming: true,
			target: "all",
			panelComments: [
				{ agentId: "editor", text: "Too long.", on: 1 },
				{ agentId: "clio", text: "Better hook?", on: 2 },
				{ agentId: "skeptic", text: "For whom?" },
			],
		});
		expect(prompt).toContain("Editor (on v1): Too long.\n\nClio (on v2): Better hook?\n\nSkeptic (on the idea): For whom?");
	});

	it("gives a fresh Drafter the latest version to revise when versions exist", () => {
		const prompt = agentPrompt({
			agentId: "drafter",
			gardenText,
			message: "Tighten it up",
			resuming: false,
			target: "drafter",
			latest: { version: 3, text: "# Three\n\nBody three." },
		});
		expect(prompt).toContain("<garden-idea>");
		expect(prompt).toContain("latest version of the post. Revise it; don't start over");
		expect(prompt).toContain('<draft version="3">\n# Three\n\nBody three.\n</draft>');
		expect(prompt.indexOf("</garden-idea>")).toBeLessThan(prompt.indexOf('<draft version="3">'));
		expect(prompt.indexOf("</draft>")).toBeLessThan(prompt.indexOf("Tighten it up"));
		// A resumed Drafter has its versions in its session already.
		expect(
			agentPrompt({ agentId: "drafter", gardenText, message: "Tighten it up", resuming: true, target: "all", latest: { version: 3, text: "x" } }),
		).toBe("Tighten it up");
		// No versions yet: just the idea and the message.
		expect(agentPrompt({ agentId: "drafter", gardenText, message: "Write it", resuming: false, target: "all" })).not.toContain("<draft");
	});

	it("tells commenters in a whole-panel round that the Drafter is revising the version they see", () => {
		const latest = { version: 2, text: "Two" };
		const toAll = agentPrompt({ agentId: "skeptic", gardenText, message: "Sharper", resuming: true, target: "all", latest });
		expect(toAll).toContain("The Drafter is revising v2 from Adam's message below at the same time as you comment.");
		expect(toAll.indexOf("</draft>")).toBeLessThan(toAll.indexOf("The Drafter is revising v2"));
		const toOne = agentPrompt({ agentId: "skeptic", gardenText, message: "Sharper", resuming: true, target: "skeptic", latest });
		expect(toOne).not.toContain("is revising");
	});

	it("gives a commenter the idea on its first turn, the latest version and Adam's message (REQ-22)", () => {
		const prompt = agentPrompt({
			agentId: "clio",
			gardenText,
			message: "Thoughts?",
			resuming: false,
			target: "all",
			latest: { version: 1, text: "# Draft one\n\nBody." },
		});
		expect(prompt).toContain("<garden-idea>");
		expect(prompt).toContain('<draft version="1">\n# Draft one\n\nBody.\n</draft>');
		expect(prompt).toMatch(/Adam's message to the panel:\n\nThoughts\?$/);
		expect(prompt.indexOf("<garden-idea>")).toBeLessThan(prompt.indexOf("<draft"));
	});

	it("tells a commenter when there's no draft yet, and who Adam wrote to", () => {
		const round1 = agentPrompt({ agentId: "skeptic", gardenText, message: "Write the first draft.", resuming: false, target: "all" });
		expect(round1).toContain("There's no draft yet: the Drafter is writing the first one now. Comment on the idea.");
		expect(round1).not.toContain("<draft");

		const toYou = agentPrompt({
			agentId: "editor",
			gardenText,
			message: "Check v2",
			resuming: true,
			target: "editor",
			latest: { version: 2, text: "Two" },
		});
		expect(toYou).not.toContain("<garden-idea>");
		expect(toYou).toContain('<draft version="2">');
		expect(toYou).toMatch(/Adam's message to you:\n\nCheck v2$/);

		const alone = agentPrompt({ agentId: "clio", gardenText, message: "Title?", resuming: true, target: "clio" });
		expect(alone).toContain("There's no draft yet. Comment on the idea.");
	});
});

/** A stub query() that yields `messages`, then optionally runs `after`. */
const stub = (messages: SDKMessage[], after?: (signal?: AbortSignal) => Promise<void>): QueryFn =>
	async function* ({ options }) {
		for (const m of messages) yield m;
		await after?.(options.abortController?.signal);
	};

const run = (query: QueryFn, abortController = new AbortController()) => {
	const deltas: string[] = [];
	const onReset = vi.fn();
	const turn = runTurn({
		prompt: "Write the first draft.",
		options: agentOptions({ agentId: "drafter", root: "/repo", abortController }),
		query,
		onDelta: (t) => deltas.push(t),
		onReset,
	});
	return { turn, deltas, onReset };
};

describe("runTurn", () => {
	it("streams the main agent's text and ends done, with the reported cost", async () => {
		const { turn, deltas, onReset } = run(
			stub([
				systemInit("sdk-1"),
				messageStart("sdk-1"),
				textDelta("sdk-1", "# Title"),
				textDelta("sdk-1", "\n\nBody"),
				result("sdk-1", "success", { total_cost_usd: 0.37 }),
			]),
		);
		expect(await turn).toEqual({ text: "# Title\n\nBody", sdkSessionId: "sdk-1", outcome: "done", costUsd: 0.37 });
		expect(deltas).toEqual(["# Title", "\n\nBody"]);
		expect(onReset).toHaveBeenCalledTimes(1);
	});

	it("starts over on each new message, so text before a tool call isn't the reply", async () => {
		const { turn, onReset } = run(
			stub([
				messageStart("s"),
				textDelta("s", "Let me read VOICE.md first."),
				messageStart("s"),
				textDelta("s", "# The post"),
				result("s"),
			]),
		);
		expect((await turn).text).toBe("# The post");
		expect(onReset).toHaveBeenCalledTimes(2);
	});

	it("ignores subagent stream events", async () => {
		const { turn, deltas } = run(
			stub([messageStart("s"), textDelta("s", "Draft"), messageStart("s", "tool-1"), textDelta("s", "subagent", "tool-1"), result("s")]),
		);
		expect((await turn).text).toBe("Draft");
		expect(deltas).toEqual(["Draft"]);
	});

	it("counts a non-success result as an error, keeping its cost", async () => {
		const { turn } = run(
			stub([
				messageStart("s"),
				textDelta("s", "Half"),
				result("s", "error_during_execution", { errors: ["API overloaded"], total_cost_usd: 0.01 }),
			]),
		);
		expect(await turn).toEqual({ text: "Half", sdkSessionId: "s", outcome: "error", error: "API overloaded", costUsd: 0.01 });
	});

	it("counts a success result flagged is_error as an error", async () => {
		const { turn } = run(stub([result("s", "success", { is_error: true, result: "Not logged in" })]));
		expect(await turn).toMatchObject({ outcome: "error", error: "Not logged in" });
	});

	it("counts a thrown error as an error and keeps the session id", async () => {
		const { turn } = run(
			stub([systemInit("s"), messageStart("s"), textDelta("s", "Par")], async () => {
				throw new Error("CLI crashed");
			}),
		);
		expect(await turn).toEqual({ text: "Par", sdkSessionId: "s", outcome: "error", error: "CLI crashed" });
	});

	it("treats an abort as a stop and keeps the partial text", async () => {
		const controller = new AbortController();
		const { turn, deltas } = run(stub([systemInit("s"), messageStart("s"), textDelta("s", "Partial")], untilAborted), controller);
		await vi.waitFor(() => expect(deltas).toEqual(["Partial"]));
		controller.abort();
		expect(await turn).toEqual({ text: "Partial", sdkSessionId: "s", outcome: "stopped" });
	});

	it("treats a query that ends quietly after an abort as a stop", async () => {
		const controller = new AbortController();
		const { turn } = run(
			stub([messageStart("s"), textDelta("s", "Cut")], async () => {
				controller.abort();
			}),
			controller,
		);
		expect(await turn).toMatchObject({ text: "Cut", outcome: "stopped" });
	});
});
