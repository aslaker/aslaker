// @vitest-environment node
// The Codex runner with a fake `codex`: when it refuses, what it sends, and
// what it makes of the answer.
import { readdir, rm } from "node:fs/promises";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ThreadFile } from "../../shared/agents.ts";
import { makeStudioRepo } from "../git-fixtures.ts";
import { fakeClaude, serveAgents } from "./agent-fixtures.ts";
import { answer, DONE, fakeCodex, item, MODEL, say, VERSION, type Behavior, type FakeCodex } from "./codex-fixtures.ts";
import { stampFile, type Proof } from "./codex-proof.ts";
import { createCodexRunner, type CodexOptions } from "./codex.ts";
import { reviseRole, roleOf, suggestRole } from "./roles.ts";
import type { TurnInput } from "./runner.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup(behavior: Behavior = {}, { proven = true, ...options }: Partial<CodexOptions> & { proven?: boolean } = {}) {
	const codex = await fakeCodex(behavior);
	cleanups.push(codex.cleanup);
	if (proven) await codex.prove();
	const runner = createCodexRunner({ root: codex.at("worktree"), ...codex.options, log: () => {}, ...options });
	const seen: string[] = [];
	const input = (extra: Partial<TurnInput> = {}): TurnInput => ({
		agent: "skeptic",
		setting: { provider: "codex", model: MODEL, effort: "high" },
		role: roleOf("skeptic", "draft"),
		context: { step: "draft", fields: { title: "T", point: "P", audience: "" }, body: "The body.", seed: "", notes: "", alongside: [], comments: [] },
		message: "Go",
		abort: new AbortController().signal,
		onDelta: (text) => seen.push(text),
		onReset: () => seen.push("(reset)"),
		...extra,
	});
	return { codex, runner, input, seen, run: (extra?: Partial<TurnInput>) => runner.run(input(extra)) };
}
const leftIn = (codex: FakeCodex) => readdir(codex.at("tmp"));

describe("a proven turn (REQ-98.1, REQ-98.3, REQ-98.4, REQ-98.7)", () => {
	it("streams each message, and the last one is the reply", async () => {
		const { codex, run, seen } = await setup({ lines: [item("reasoning"), say("Let me see."), { type: "error", message: "Reconnecting…" }, say("It's earned."), DONE], stderr: "noise" });
		expect(await run()).toEqual({ text: "It's earned.", outcome: "done" });
		expect(seen).toEqual(["(reset)", "Let me see.", "(reset)", "It's earned."]);

		const [turn, ...more] = await codex.turns();
		expect(more).toEqual([]);
		expect(turn!.args).toEqual(expect.arrayContaining(["-m", MODEL, "--effort", "high"]));
		expect(turn!.cwd.startsWith(codex.at("tmp"))).toBe(true);
		expect(turn!.inside).toEqual([]);
		expect(turn!.instructions).toContain("You have no tools");
		expect(await leftIn(codex)).toEqual([]);
		for (const { file, env } of codex.spawned) {
			expect(file).toBe("/usr/bin/sandbox-exec");
			expect(Object.keys(env).sort()).toEqual(["HOME", "LANG", "PATH", "TMPDIR"]);
		}
	});

	it("sends the role, the voice files and the post, and nothing about loading or reading files", async () => {
		const { codex, run } = await setup();
		const roles = [...(["drafter", "clio", "editor", "skeptic"] as const).map((a) => roleOf(a, "draft")), roleOf("clio", "shape"), roleOf("skeptic", "shape"), reviseRole("editor"), suggestRole("excerpt")];
		for (const role of roles) await run({ role });
		const turns = await codex.turns();
		expect(turns).toHaveLength(roles.length);
		for (const { stdin } of turns) {
			for (const part of ["You are ", "The VOICE text.", "The LEARNED text.", "The SAMPLES text.", "The body.", "You have no tools"]) expect(stdin).toContain(part);
			expect(stdin).not.toMatch(/skill|can read files|load the/i);
		}
	});

	it("uses a new folder each time", async () => {
		const { codex, run } = await setup();
		await run();
		await run();
		const [a, b] = await codex.turns();
		expect(a!.cwd).not.toBe(b!.cwd);
	});
});

describe("nothing is sent", () => {
	it("on another OS (REQ-99)", async () => {
		const { codex, run } = await setup({}, { platform: "linux" });
		expect(await run()).toMatchObject({ outcome: "error", error: expect.stringContaining("macOS only") });
		expect(codex.spawned).toEqual([]);
	});

	it("with a voice file missing", async () => {
		const { codex, run } = await setup();
		await rm(codex.at("worktree/.claude/skills/writing-style/LEARNED.md"));
		expect(await run()).toMatchObject({ outcome: "error", error: expect.stringContaining("LEARNED.md") });
		expect(codex.spawned).toEqual([]);
	});

	it("over the cap (REQ-98.6)", async () => {
		const { codex, run, input } = await setup();
		expect(await run({ context: { ...input().context, body: "x".repeat(250 * 1024) } })).toMatchObject({ outcome: "error", error: expect.stringContaining("200 KB") });
		expect(codex.spawned).toEqual([]);
	});

	it("without a stamp, or with one that differs in any field, and says which (REQ-76.10, INV-9)", async () => {
		const { codex, run } = await setup({}, { proven: false });
		const refusal = (differs = "") => ({ text: "", outcome: "error", error: `Codex isn't connected: the secrets proof hasn't passed for ${VERSION}${differs}. Run \`npm run proof:codex\`` });
		expect(await run()).toEqual(refusal());
		for (const [other, field] of <[Partial<Proof>, string][]>[
			[{ codexVersion: "codex-cli 1.0.0" }, "the Codex version"],
			[{ codexPath: "/elsewhere/codex" }, "the Codex install"],
			[{ macos: "1.0" }, "the macOS version"],
			[{ launchHash: "x" }, "the studio's Codex code"],
			[{ suiteHash: "x" }, "the attack suite"],
			[{ models: ["made-up-2"] }, "the model"],
		]) {
			await rm(stampFile(codex.at("home")), { force: true });
			await codex.prove(other);
			expect(await run(), field).toEqual(refusal(` (the closest proof differs in ${field})`));
		}
		expect(await codex.turns()).toEqual([]);
		await codex.prove();
		expect(await run()).toMatchObject({ outcome: "done" });
	});

	it("for a model or effort Codex doesn't have (INV-8)", async () => {
		const { codex, run } = await setup();
		await codex.prove({ models: ["made-up-2"] });
		expect(await run({ setting: { provider: "codex", model: "made-up-2", effort: "high" } })).toMatchObject({ outcome: "error", error: expect.stringContaining("no model 'made-up-2'") });
		expect(await run({ setting: { provider: "codex", model: MODEL, effort: "max" } })).toMatchObject({ outcome: "error", error: expect.stringContaining("no effort 'max'") });
		expect(await codex.turns()).toEqual([]);
	});

	it("when it's stopped before it starts", async () => {
		const { codex, run } = await setup();
		expect(await run({ abort: AbortSignal.abort() })).toEqual({ text: "", outcome: "stopped" });
		expect(codex.spawned).toEqual([]);
	});
});

describe("a turn that fails (INV-7, INV-8)", () => {
	it.each<[string, Behavior, string]>([
		["a bad exit", { lines: [say("Half")], exit: 3, stderr: "sk-very-secret" }, "exit code 3"],
		["a bad exit after a whole turn", { exit: 1 }, "exit code 1"],
		["no end", { lines: [say("Half")] }, "before the reply was complete"],
		["no login", { lines: [{ type: "turn.failed", error: { message: "unexpected status 401 Unauthorized: key sk-very-secret" } }], exit: 1 }, "Run `codex login`"],
		["a failed turn", { lines: [{ type: "turn.failed", error: { message: "Overloaded: see https://x.example/a?token=sk-very-secret or /Users/me/.codex/auth.json, key sk-very-secret" } }], exit: 1 }, "Codex failed: Overloaded"],
	])("%s", async (_name, behavior, error) => {
		const { codex, run } = await setup(behavior);
		const result = await run();
		expect(result).toMatchObject({ outcome: "error", error: expect.stringContaining(error) });
		expect(result.error).not.toMatch(/very-secret|auth\.json|x\.example/);
		expect(await leftIn(codex)).toEqual([]);
	});

	it("logs the end of Codex's stderr on the server, scrubbed, and never for a good turn", async () => {
		const logged: string[] = [];
		const noise = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
		const { codex, run } = await setup({ lines: [say("Half")], exit: 2, stderr: `${noise}\nsandbox: deny file-read; key sk-very-secret, see https://x.example/a, mail me@example.com\n` }, { log: (text) => logged.push(text) });
		expect(await run()).toMatchObject({ outcome: "error" });
		expect(logged).toHaveLength(1);
		expect(logged[0]).toContain("skeptic's Codex turn failed (Codex ended with exit code 2");
		expect(logged[0]).toContain("sandbox: deny file-read");
		expect(logged[0]).not.toMatch(/very-secret|x\.example|me@example/);
		expect(logged[0]).not.toContain("line 10\n");
		await codex.behave({ stderr: "noise" });
		expect(await run()).toMatchObject({ outcome: "done" });
		expect(logged).toHaveLength(1);
	});

	it.each<[string, object, string]>([
		["a tool call", item("tool_call"), "tool_call"],
		["a command", item("command_execution", { command: "cat x" }), "command_execution"],
		["an item nobody knows", item("brand_new"), "brand_new"],
		["another model", { type: "item.completed", item: { type: "error", message: `model rerouted: ${MODEL} -> made-up-2 (policy)` } }, "made-up-2 instead of made-up-1"],
	])("%s stops it, and the reply isn't used", async (_name, line, error) => {
		// It would never end by itself.
		const { codex, run, seen } = await setup({ lines: [say("Before"), line, say("After"), DONE], hang: true });
		expect(await run()).toMatchObject({ text: "", outcome: "error", error: expect.stringContaining(error) });
		expect(seen).toEqual(["(reset)", "Before", "(reset)"]);
		expect(await leftIn(codex)).toEqual([]);
	});

	it("Stop answers at once with what came, and the folder goes", async () => {
		const { codex, runner, input, seen } = await setup({ lines: [say("So far")], hang: true });
		const controller = new AbortController();
		const running = runner.run(input({ abort: controller.signal }));
		await vi.waitFor(() => expect(seen).toContain("So far"), { timeout: 10_000 });
		controller.abort();
		expect(await running).toEqual({ text: "So far", outcome: "stopped" });
		await vi.waitFor(async () => expect(await leftIn(codex)).toEqual([]), { timeout: 10_000 });
	});
});

describe("through the studio's routes", () => {
	const FRONT = '---\ntitle: "A post"\nstage: ready\npoint: P\naudience: A\n---\n';
	const SEED = { "posts/a/seed.md": "---\nstage: growing\n---\n\nA thought.\n" };
	async function studioWith(behavior: Behavior = {}, files: Record<string, string> = { "posts/a/post.md": `${FRONT}\nText.\n`, ...SEED }) {
		const repo = await makeStudioRepo({ files });
		cleanups.push(repo.cleanup);
		const codex = await fakeCodex(behavior);
		cleanups.push(codex.cleanup);
		await codex.prove();
		const claude = fakeClaude();
		const studio = await serveAgents(repo, claude, { codex: { ...codex.options, voice: async () => "The voice." } });
		cleanups.push(studio.close, studio.settle);
		const on = (...agents: string[]) => studio.override(Object.fromEntries(agents.map((a) => [a, { provider: "codex", model: MODEL, effort: "high" }])));
		const thread = async (agent: string) => JSON.parse(await repo.read(`.studio/threads/a/${agent}.json`)) as ThreadFile;
		return { codex, claude, studio, on, thread };
	}

	it("shows the reply and its setting (REQ-98.8)", async () => {
		const { studio, on, claude } = await studioWith({ lines: answer("Not yet.") });
		await on("skeptic");
		const { replies } = await studio.turn({ message: "Go", target: "skeptic" });
		expect(replies.skeptic).toMatchObject({ outcome: "done", text: "Not yet.", setting: { provider: "codex", model: MODEL, effort: "high" } });
		expect(claude.calls).toEqual([]);
	});

	it("keeps a failure on that agent's turn, and never asks Claude for it (INV-8)", async () => {
		const { studio, on, claude } = await studioWith({ lines: [], exit: 1 });
		await on("skeptic");
		const { replies } = await studio.turn({ message: "Go", target: "all" });
		expect(replies.skeptic).toMatchObject({ outcome: "error", error: expect.stringContaining("exit code 1") });
		for (const agent of ["drafter", "clio", "editor"] as const) expect(replies[agent]).toMatchObject({ outcome: "done" });
		expect(claude.of("skeptic")).toEqual([]);
	});

	it("replays its earlier exchanges, back to the last change of provider (REQ-52)", async () => {
		const { codex, studio, on, claude, thread } = await studioWith({ lines: answer("Codex says one.") });
		const last = async () => (await codex.turns()).at(-1)!.stdin;
		claude.state.scripts.skeptic = "Claude says zero.";
		await studio.turn({ message: "Zero", target: "skeptic" });
		await on("skeptic");
		await studio.turn({ message: "One", target: "skeptic" });
		expect(await last()).not.toContain("<earlier>");
		expect((await thread("skeptic")).conversation).toBeNull();

		await codex.behave({ lines: [], exit: 1 });
		await studio.turn({ message: "Broken", target: "skeptic" });
		await codex.behave({});
		await studio.turn({ message: "Two", target: "skeptic" });
		expect(await last()).toContain("<earlier>\nAdam: One\n\nYou: Codex says one.\n</earlier>");
		expect(await last()).toMatch(/Adam's message to you:\n\nTwo$/);

		await studio.override({});
		await studio.turn({ message: "Three", target: "skeptic" });
		expect(claude.of("skeptic").at(-1)!.prompt).not.toContain("<earlier>");
		expect(claude.of("skeptic").at(-1)!.options).not.toHaveProperty("resume");
	});

	it("replays its Shape proposals in Shape, and starts over in Draft", async () => {
		const { codex, studio, on } = await studioWith({ lines: answer('Because.\n\n<proposal>{"titles": ["One", "Two"]}</proposal>') }, SEED);
		const last = async () => (await codex.turns()).at(-1)!.stdin;
		const step = async (to: string, files: Record<string, string> = {}) =>
			expect(await studio.call("POST", "/posts/a/step", { base: (await studio.view()).contentHash, files, to })).toMatchObject({ status: 200 });
		await step("shape");
		await on("clio");
		expect((await studio.turn({ opening: true })).replies.clio).toMatchObject({ outcome: "done", proposals: { title: ["One", "Two"] } });
		await studio.turn({ message: "The second one.", target: "clio" });
		expect(await last()).toContain('<earlier>\nAdam: I just moved this seed to Shape. Propose titles for it.\n\nYou: Because.\n\n<proposal>{"titles":["One","Two"]}</proposal>\n</earlier>');

		await codex.behave({});
		await step("draft", { "post.md": `${FRONT}\nText.\n` });
		await studio.turn({ message: "And now?", target: "clio" });
		expect(await last()).toContain("And now?");
		expect(await last()).not.toContain("<earlier>");
	});

	it("replays a committed draft as its version and note, and ten exchanges at most", async () => {
		const { codex, studio, on } = await studioWith({ lines: answer("A new body.\n\n<!-- change: Shorter -->") });
		await on("drafter");
		expect((await studio.turn({ message: "Draft it", target: "drafter" })).replies.drafter).toMatchObject({ outcome: "done", version: { n: 1 } });
		// The same text again, which makes no commit.
		for (let n = 1; n <= 10; n++) await studio.turn({ message: `Again ${n}.`, target: "drafter" });
		const turns = await codex.turns();
		expect(turns[1]!.stdin).toContain("Adam: Draft it\n\nYou: (You wrote v1 of the post: Shorter)");
		expect(turns.at(-1)!.stdin.match(/^You: /gm)).toHaveLength(10);
		expect(turns.at(-1)!.stdin).not.toContain("Adam: Again 10.");
		await studio.turn({ message: "Last", target: "drafter" });
		expect((await codex.turns()).at(-1)!.stdin).not.toContain("Draft it");
	});
});
