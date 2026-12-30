// @vitest-environment node
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lockedOptions, READ_DENY_RULES, READ_TOOLS, readGate, runTurn, type QueryFn } from "./agent.ts";
import { makeRepo, messageStart, result, systemInit, textDelta, untilAborted } from "./test-fixtures.ts";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

describe("lockedOptions", () => {
	it("locks an agent down: read tools, secrets denied, no MCP, no connectors, no hooks (INV-7)", () => {
		const abortController = new AbortController();
		const options = lockedOptions({ root: "/repo", model: "opus", role: "You are Clio.", abortController });
		const { canUseTool, abortController: used, ...rest } = options;
		// All of it: an option added here widens what an agent can do.
		expect(rest).toEqual({
			cwd: "/repo",
			settingSources: ["project"],
			skills: ["writing-style"],
			model: "opus",
			strictMcpConfig: true,
			mcpServers: {},
			settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
			tools: ["Read", "Glob", "Skill"],
			allowedTools: ["Skill"],
			disallowedTools: ["Read(./.dev.vars*)", "Read(./.env*)", "Read(./.wrangler/**)"],
			includePartialMessages: true,
			systemPrompt: { type: "preset", preset: "claude_code", append: "You are Clio." },
		});
		expect(used).toBe(abortController);
		expect(typeof canUseTool).toBe("function");
		expect(READ_TOOLS).toEqual(["Read", "Glob", "Skill"]);
		expect(READ_DENY_RULES).toHaveLength(3);
	});

	it("resumes a saved SDK session when there is one", () => {
		expect(lockedOptions({ root: "/repo", model: "opus", role: "", resume: "sdk-c", abortController: new AbortController() }).resume).toBe("sdk-c");
	});

	it("gates the tools with the repo's read gate (INV-7)", async () => {
		const r = await makeRepo();
		cleanups.push(r.cleanup);
		await writeFile(path.join(r.root, ".dev.vars"), "TOKEN=secret\n");
		const opts = { signal: new AbortController().signal, toolUseID: "t1" } as never;
		const { canUseTool } = lockedOptions({ root: r.root, model: "opus", role: "", abortController: new AbortController() });
		expect(await canUseTool!("Read", { file_path: "posts/README.md" }, opts)).toEqual({ behavior: "allow" });
		expect(await canUseTool!("Read", { file_path: "/etc/hosts" }, opts)).toMatchObject({ behavior: "deny" });
		expect(await canUseTool!("Read", { file_path: ".dev.vars" }, opts)).toMatchObject({ behavior: "deny" });
		expect(await canUseTool!("Bash", { command: "ls" }, opts)).toMatchObject({ behavior: "deny" });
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
		await writeFile(path.join(r.root, ".dev.vars"), "TOKEN=secret\n");
		return r.root;
	}

	it("allows reads of repo files, like the voice files (INV-7)", async () => {
		const root = await repo();
		const gate = readGate(root);
		for (const file_path of [
			".claude/skills/writing-style/VOICE.md",
			path.join(root, ".claude/skills/writing-style/VOICE.md"),
			"posts/README.md",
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
		for (const tool of ["Write", "Edit", "Bash", "Grep", "WebFetch", "Task", "mcp__other__write"]) {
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
		expect(await ask(gate, "Glob", { pattern: "*.md", path: path.join(root, "posts") })).toEqual({ behavior: "allow" });
		expect(await ask(gate, "Glob", { pattern: "*", path: "/etc" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "*", path: ".wrangler" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "../**/*" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", { pattern: "/etc/*" })).toMatchObject({ behavior: "deny" });
		expect(await ask(gate, "Glob", {})).toMatchObject({ behavior: "deny" });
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
		options: lockedOptions({ root: "/repo", model: "opus", role: "Role", abortController }),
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
