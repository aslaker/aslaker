// @vitest-environment node
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENT_IDS } from "../types.ts";
import { DEFAULTS_PATH, fakeClaude } from "./agent-fixtures.ts";
import { createClaudeCheck, LEFT_OUT } from "./claude.ts";
import { DEFAULTS_FILE, OVERRIDES_FILE, readSettings, settingFor } from "./settings.ts";

let root: string;
const write = async (file: string, content: unknown) => {
	await mkdir(path.dirname(path.join(root, file)), { recursive: true });
	await writeFile(path.join(root, file), typeof content === "string" ? content : JSON.stringify(content));
};
const override = (entry: unknown, agent = "skeptic") => write(OVERRIDES_FILE, { agents: { [agent]: entry } });
beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "studio-settings-"));
	await mkdir(path.dirname(path.join(root, DEFAULTS_FILE)), { recursive: true });
	await copyFile(DEFAULTS_PATH, path.join(root, DEFAULTS_FILE));
});
afterEach(() => vi.unstubAllEnvs());
afterEach(() => rm(root, { recursive: true, force: true }));

const check = () => {
	const claude = fakeClaude();
	return { claude, info: createClaudeCheck(root, claude.query) };
};
const messageFor = async (agent: "skeptic" | "clio" = "skeptic") => {
	const result = await settingFor(root, agent, check().info);
	return "error" in result ? result.error.message : result;
};

describe("settingFor", () => {
	it("finds four valid Claude entries in the committed defaults (REQ-49.2)", async () => {
		const settings = await readSettings(root);
		expect(Object.keys(settings)).toEqual([...AGENT_IDS]);
		for (const s of Object.values(settings)) expect(s).toMatchObject({ setting: { provider: "claude", effort: "high" }, file: DEFAULTS_FILE });
	});

	it("takes the whole override entry, even when the defaults don't parse (REQ-49.1)", async () => {
		await override({ provider: "codex", model: "m-1", effort: "low" });
		await write(DEFAULTS_FILE, "{");
		expect(await messageFor()).toEqual({ setting: { provider: "codex", model: "m-1", effort: "low" }, file: OVERRIDES_FILE });
		expect(await messageFor("clio")).toMatch(/^`plugins\/writing-studio\/agents\.config\.json`: isn't valid JSON/);
	});

	it.each([
		[{ provider: "openai", model: "x", effort: "high" }, "unknown provider 'openai' for the Skeptic. Use claude or codex."],
		[{ provider: "claude", effort: "high" }, "no model for the Skeptic. An entry needs a provider, model and effort."],
		[{ provider: "claude", model: "opus", effort: "ultra" }, "unknown effort 'ultra' for the Skeptic. Use low, medium, high, xhigh or max."],
		[{ provider: "claude", model: "opus", effort: "high", speed: 1 }, "unknown field 'speed' for the Skeptic. An entry has a provider, model and effort."],
		[{ provider: "claude", model: "opus\nStudio-Author: human", effort: "high" }, "isn't a model id"],
		[{ provider: "claude", model: "opuss", effort: "high" }, "unknown model 'opuss' for the Skeptic. Claude Code has opus, sonnet, haiku."],
		[{ provider: "claude", model: "sonnet", effort: "max" }, "the model 'sonnet' has no effort 'max', for the Skeptic. Use low, medium or high."],
		[{ provider: "claude", model: "haiku", effort: "high" }, "has no effort levels"],
		["opus", "has to be an object"],
	])("names the file and the problem: %j (REQ-53)", async (entry, problem) => {
		await override(entry);
		const message = await messageFor();
		expect(message).toMatch(/^`\.studio\/agents\.json`: /);
		expect(message).toContain(problem);
		// The others aren't affected.
		expect(await messageFor("clio")).toHaveProperty("setting");
	});

	it.each([
		["{ broken", "isn't valid JSON"],
		["[]", 'needs an "agents" object'],
		[{ agents: { skeptik: {} } }, "unknown agent 'skeptik'"],
		[{ agents: {}, agent: {} }, "unknown field 'agent'"],
	])("stops every agent when the overrides are %j", async (content, problem) => {
		await write(OVERRIDES_FILE, content);
		for (const s of Object.values(await readSettings(root))) expect(s).toMatchObject({ error: { file: OVERRIDES_FILE, message: expect.stringContaining(problem) } });
	});

	it("takes a model by its full id too", async () => {
		await override({ provider: "claude", model: "claude-opus-9", effort: "max" });
		expect(await messageFor()).toHaveProperty("setting");
	});
});

describe("the Claude Code check", () => {
	it("runs once for agents that start together, and keeps a good answer for a minute", async () => {
		const claude = fakeClaude();
		let now = 0;
		const info = createClaudeCheck(root, claude.query, () => now);
		await Promise.all([info(), info(), info()]);
		now = 59_000;
		await info();
		expect(claude.checks.count).toBe(1);
		now = 61_000;
		await info();
		expect(claude.checks.count).toBe(2);
	});

	it("asks under the agents' lockdown, with no model and no other credentials (INV-8)", async () => {
		for (const name of LEFT_OUT) vi.stubEnv(name, "x");
		const { claude, info } = check();
		await info();
		const [options] = claude.checks.options;
		expect(options).toMatchObject({ cwd: root, strictMcpConfig: true, mcpServers: {}, settings: { disableClaudeAiConnectors: true, disableAllHooks: true } });
		expect(Object.keys(options!.mcpServers!)).toEqual([]);
		expect(options).not.toHaveProperty("model");
		expect(options!.env).toHaveProperty("PATH");
		for (const name of LEFT_OUT) expect(options!.env).not.toHaveProperty(name);
	});

	it("never keeps a missing login or a failure (REQ-53.2)", async () => {
		const { claude, info } = check();
		claude.state.account = { tokenSource: "none" };
		expect(await settingFor(root, "clio", info)).toMatchObject({ error: { message: expect.stringContaining("Claude Code isn't logged in") } });
		claude.state.account = { email: "x@example.com" };
		expect(await settingFor(root, "clio", info)).toHaveProperty("setting");
		const broken = vi.fn().mockRejectedValue(new Error("spawn failed"));
		expect(await settingFor(root, "clio", broken)).toMatchObject({ error: { message: expect.stringContaining("spawn failed") } });
	});

	it("asks for nothing when the setting is Codex", async () => {
		await override({ provider: "codex", model: "m", effort: "high" });
		const { claude, info } = check();
		await settingFor(root, "skeptic", info);
		expect(claude.checks.count).toBe(0);
	});
});
