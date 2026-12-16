// @vitest-environment node
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";

import { denyTool, drafterOptions, drafterPrompt, READ_TOOLS, runTurn, type QueryFn } from "./agent.ts";
import { messageStart, result, systemInit, textDelta, untilAborted } from "./test-fixtures.ts";

describe("drafterOptions", () => {
	it("locks the Drafter down: read tools, no MCP, no connectors, no hooks, project skills", () => {
		const abortController = new AbortController();
		const options = drafterOptions({ root: "/repo", abortController });

		expect(options).toMatchObject({
			cwd: "/repo",
			settingSources: ["project"],
			skills: ["writing-style"],
			model: "opus",
			strictMcpConfig: true,
			mcpServers: {},
			settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
			tools: ["Read", "Grep", "Glob", "Skill"],
			allowedTools: ["Read", "Grep", "Glob", "Skill"],
			includePartialMessages: true,
			systemPrompt: { type: "preset", preset: "claude_code" },
		});
		expect(options.abortController).toBe(abortController);
		expect(options.canUseTool).toBe(denyTool);
		expect(options).not.toHaveProperty("resume");
		expect(READ_TOOLS).toEqual(["Read", "Grep", "Glob", "Skill"]);
	});

	it("tells the Drafter to load writing-style and reply with the post only", () => {
		const { systemPrompt } = drafterOptions({ root: "/repo", abortController: new AbortController() });
		const append = typeof systemPrompt === "object" && "append" in systemPrompt ? systemPrompt.append : "";

		expect(append).toMatch(/writing-style/);
		expect(append).toMatch(/VOICE\.md/);
		expect(append).toMatch(/LEARNED\.md/);
		expect(append).toMatch(/SAMPLES\.md/);
		expect(append).toMatch(/full post in Markdown and nothing else/);
	});

	it("resumes the saved SDK session when there is one", () => {
		const options = drafterOptions({ root: "/repo", resume: "sdk-1", abortController: new AbortController() });
		expect(options.resume).toBe("sdk-1");
	});

	it("denies every tool that reaches canUseTool", async () => {
		const signal = new AbortController().signal;
		for (const tool of ["Write", "Edit", "Bash", "WebFetch", "mcp__emdash__content_publish"]) {
			await expect(denyTool(tool, {}, { signal, toolUseID: "t1" } as never)).resolves.toMatchObject({
				behavior: "deny",
				message: expect.stringContaining(tool),
			});
		}
	});
});

describe("drafterPrompt", () => {
	it("sends the whole garden file and the message on the first turn", () => {
		const prompt = drafterPrompt({
			gardenText: "---\nstage: seed\n---\n\n## Seed\n\nThe idea.\n",
			message: "Write the first draft.",
			resuming: false,
		});
		expect(prompt).toContain("---\nstage: seed\n---\n\n## Seed\n\nThe idea.");
		expect(prompt.trimEnd().endsWith("Write the first draft.")).toBe(true);
		expect(prompt.indexOf("The idea.")).toBeLessThan(prompt.indexOf("Write the first draft."));
	});

	it("sends only the message when resuming", () => {
		expect(drafterPrompt({ gardenText: "ignored", message: "Tighten it up", resuming: true })).toBe("Tighten it up");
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
		options: drafterOptions({ root: "/repo", abortController }),
		query,
		onDelta: (t) => deltas.push(t),
		onReset,
	});
	return { turn, deltas, onReset };
};

describe("runTurn", () => {
	it("streams the main agent's text and ends done", async () => {
		const { turn, deltas, onReset } = run(
			stub([systemInit("sdk-1"), messageStart("sdk-1"), textDelta("sdk-1", "# Title"), textDelta("sdk-1", "\n\nBody"), result("sdk-1")]),
		);
		expect(await turn).toEqual({ text: "# Title\n\nBody", sdkSessionId: "sdk-1", outcome: "done" });
		expect(deltas).toEqual(["# Title", "\n\nBody"]);
		expect(onReset).toHaveBeenCalledTimes(1);
	});

	it("starts over on each new message, so text before a tool call isn't the draft", async () => {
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

	it("counts a non-success result as an error", async () => {
		const { turn } = run(
			stub([messageStart("s"), textDelta("s", "Half"), result("s", "error_during_execution", { errors: ["API overloaded"] })]),
		);
		expect(await turn).toEqual({ text: "Half", sdkSessionId: "s", outcome: "error", error: "API overloaded" });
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
		const { turn, deltas } = run(
			stub([systemInit("s"), messageStart("s"), textDelta("s", "Partial")], untilAborted),
			controller,
		);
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
