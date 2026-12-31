// @vitest-environment node
// The one Codex launcher: its command, environment and sandbox profile, and
// that nothing else in the studio starts Codex.
import { spawnSync } from "node:child_process";
import { chmod, mkdir, readdir, readFile, realpath, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { fakeCodex, item, MODEL, say, VERSION, type FakeCodex } from "./codex-fixtures.ts";
import { codexBinary, codexLaunch, codexModels, codexVersion, createCodexCheck, DISABLED, ENV_KEYS, eventReader, launchHash, makeRunFolder, modelProblem, NO_TOOLS, readWithCat, type CodexEvent } from "./codex-launch.ts";

const fakes: FakeCodex[] = [];
afterEach(async () => {
	for (const fake of fakes.splice(0)) await fake.cleanup();
});
async function fake(...args: Parameters<typeof fakeCodex>) {
	const codex = await fakeCodex(...args);
	fakes.push(codex);
	return codex;
}
const setting = { model: MODEL, effort: "high" as const };

describe("codexLaunch (REQ-98, REQ-98.2, REQ-98.4, REQ-98.5)", () => {
	const where = { worktree: "/no/work \"tree", home: "/no/home", env: { PATH: "/bin", TMPDIR: "/no/tmp", LANG: "C", OPENAI_API_KEY: "x", WS_PROOF_CANARY: "x" } };
	const { file, args, env } = codexLaunch(setting, "/no/run/jail", where);
	const has = (...part: string[]) => expect(args.join("\n")).toContain(part.join("\n"));

	it("has every flag that takes a tool away", () => {
		expect(file).toBe("/usr/bin/sandbox-exec");
		expect([args[0], ...args.slice(2, 4)]).toEqual(["-p", "codex", "exec"]);
		for (const flag of ["--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--no-subagents"]) expect(args).toContain(flag);
		has("--sandbox", "read-only");
		has("--web-search", "disabled");
		for (const name of ["shell_tool", "view_image", "apps", "plugins", "browser_use", "browser_use_external", "in_app_browser", "computer_use", "code_mode_host", "image_generation", "hooks", "memories", "goals", "unified_exec", "shell_snapshot", "multi_agent", "multi_agent_v2", "tool_suggest"]) {
			expect(DISABLED).toContain(name);
			has("--disable", name);
		}
		has("-c", 'model_catalog_json="/no/run/catalog.json"');
		has("-c", 'model_instructions_file="/no/run/instructions.md"');
		has("-c", "tools.experimental_request_user_input.enabled=false");
		has("-c", 'approval_policy="never"');
		has("-m", MODEL);
		has("--effort", "high");
	});

	it("passes on five variables and nothing else", () => {
		expect(env).toEqual({ PATH: "/bin", HOME: "/no/home", TMPDIR: "/no/tmp", LANG: "C" });
		expect(Object.keys(codexLaunch(setting, "/no/run/jail", { ...where, env: { ...where.env, CODEX_HOME: "/no/codex" } }).env).sort()).toEqual([...ENV_KEYS].sort());
	});

	it("denies the worktree, the config folder, the secrets anywhere and Codex's own AGENTS.md", () => {
		for (const part of ['(subpath "/no/work \\"tree")', '(subpath "/no/home/.config/adamslaker.dev")', '(literal "/no/home/.codex/AGENTS.md")', '(literal "/no/home/.codex/AGENTS.override.md")', '#"/\\.dev\\.vars[^/]*$"', '#"/\\.env[^/]*$"', '#"/\\.wrangler(/|$)"']) {
			expect(args[1]).toContain(part);
		}
	});

	it("gives the two questions the same sandbox and environment", () => {
		for (const [job, command] of [["version", ["--version"]], ["models", ["debug", "models", "--bundled"]]] as const) {
			const launch = codexLaunch(job, "/no/run/jail", where);
			expect(launch).toEqual({ file, args: ["-p", args[1], "codex", ...command], env });
		}
	});
});

it("launchHash is the same for every worktree and home, and counts whether CODEX_HOME is set", () => {
	const plain = launchHash({ env: { PATH: "/a" } });
	expect(plain).toMatch(/^[0-9a-f]{64}$/);
	expect(launchHash({ env: { PATH: "/b", LANG: "C", OTHER: "x" } })).toBe(plain);
	const own = launchHash({ env: { CODEX_HOME: "/a" } });
	expect(own).not.toBe(plain);
	expect(launchHash({ env: { CODEX_HOME: "/b" } })).toBe(own);
});

it("launchHash changes with every part of the lockdown, and with any edit to the code that reads Codex (REQ-76.10, INV-9)", async () => {
	const sources: Record<string, string> = Object.fromEntries(await Promise.all(["codex-launch.ts", "codex.ts"].map(async (name) => [name, await readFile(path.join(import.meta.dirname, name), "utf8")] as const)));
	const { dir } = await fake();
	/** The hash of a launcher and runner with one text changed in `file`. */
	const hashWith = async (name: string, from: string, to: string, file = "codex-launch.ts") => {
		expect(sources[file]!.split(from), name).toHaveLength(2);
		const folder = path.join(dir, name);
		await mkdir(folder);
		for (const [each, source] of Object.entries(sources)) await writeFile(path.join(folder, each), each === file ? source.replace(from, () => to) : source);
		const changed = (await import(/* @vite-ignore */ pathToFileURL(path.join(folder, "codex-launch.ts")).href)) as { launchHash: typeof launchHash };
		return changed.launchHash({ env: {} });
	};
	const plain = launchHash({ env: {} });
	expect(await hashWith("same", "The only place Codex starts.", "The only place Codex starts.")).toBe(plain);
	for (const [name, from, to, file] of [
		["comment", "The only place Codex starts.", "The one place Codex starts.", "codex-launch.ts"],
		["reader", 'if (item.type === "reasoning") return { kind: "quiet" };', 'if (item.type === "reasoning" || item.type === "command_execution") return { kind: "quiet" };', "codex-launch.ts"],
		["runner cap", "const MAX_PROMPT = 200 * 1024;", "const MAX_PROMPT = 400 * 1024;", "codex.ts"],
		["runner prompt", 'const NO_FILES = "You have no tools: ', 'const NO_FILES = "', "codex.ts"],
	] as const) {
		expect(await hashWith(name, from, to, file), name).not.toBe(plain);
	}
	for (const [name, from, to] of [
		["feature", '\t"shell_tool",\n', ""],
		["catalog", 'shell_type: "disabled"', 'shell_type: "unified_exec"'],
		["instructions", "You have no tools: ", ""],
		["flag", '\t"--ephemeral",\n', ""],
		["profile", "(deny file-read* file-write*", "(deny file-write*"],
		["variable", '"LANG", "CODEX_HOME"] as const', '"LANG", "CODEX_HOME", "SHELL"] as const'],
	] as const) {
		expect(await hashWith(name, from, to), name).not.toBe(plain);
	}
});

describe("the installed Codex", () => {
	it("tells its version and models, in a folder that's gone after", async () => {
		const codex = await fake();
		expect(await codexVersion(codex.where, codex.spawn)).toBe(VERSION);
		const models = await codexModels(codex.where, codex.spawn);
		expect(models).toHaveLength(2);
		expect(models[0]).toMatchObject({ slug: MODEL, efforts: ["low", "high"] });
		expect(modelProblem(models, setting)).toBeNull();
		expect(modelProblem(models, { model: "made-up-2", effort: "high" })).toContain("no model 'made-up-2'");
		expect(modelProblem(models, { model: MODEL, effort: "max" })).toContain("no effort 'max'");
		expect(modelProblem([], setting)).toBe(`Codex has no model '${MODEL}'. It lists no models at all.`);
		expect(await readdir(codex.at("tmp"))).toEqual([]);
	});

	it("finds the real file a bare `codex` runs, on the PATH it gets", async () => {
		const codex = await fake();
		expect(codexBinary(codex.env)).toBe(codex.at("bin/codex"));
		// A link, as a version manager puts on the PATH, gives the file it points to.
		await mkdir(codex.at("tmp/shim"));
		await symlink(codex.at("bin/codex"), codex.at("tmp/shim/codex"));
		expect(codexBinary({ PATH: [codex.at("tmp/shim"), codex.at("bin")].join(path.delimiter) })).toBe(await realpath(codex.at("bin/codex")));
		// Not executable, or not there: the next folder, or an error.
		await writeFile(codex.at("tmp/codex"), "");
		await chmod(codex.at("tmp/codex"), 0o644);
		expect(codexBinary({ PATH: [codex.at("tmp"), codex.at("bin")].join(path.delimiter) })).toBe(codex.at("bin/codex"));
		expect(() => codexBinary({ PATH: codex.at("tmp") })).toThrow("Couldn't find `codex`");
	});

	it("leaves out a model without a name", async () => {
		const codex = await fake({ models: [{ supported_reasoning_levels: [{ effort: "high" }] }, { slug: MODEL, supported_reasoning_levels: [{ effort: "high" }] }] });
		expect((await codexModels(codex.where, codex.spawn)).map((m) => m.slug)).toEqual([MODEL]);
	});

	it("asks once a minute, and again after a failure", async () => {
		const codex = await fake({ version: "nonsense" });
		let now = 0;
		const check = createCodexCheck(codex.where, codex.spawn, () => now);
		await expect(check.version()).rejects.toThrow("doesn't know");
		await codex.behave({});
		expect(await Promise.all([check.version(), check.version()])).toEqual([VERSION, VERSION]);
		await codex.behave({ version: "codex-cli 10.0.0" });
		now = 59_000;
		expect(await check.version()).toBe(VERSION);
		now = 60_000;
		expect(await check.version()).toBe("codex-cli 10.0.0");
		expect(await codex.calls()).toHaveLength(3);
	});

	it("lays the overrides over the model's own entry, outside the jail", async () => {
		const codex = await fake();
		const [model] = await codexModels(codex.where, codex.spawn);
		const folder = await makeRunFolder(codex.where, model);
		expect(await readdir(folder.jail)).toEqual([]);
		const catalog = JSON.parse(await readFile(path.join(folder.dir, "catalog.json"), "utf8"));
		expect(catalog.models).toEqual([expect.objectContaining({ slug: MODEL, kept: "as it was", ...NO_TOOLS })]);
		await folder.remove();
	});
});

it("says that a command couldn't start, not that it was stopped", async () => {
	const codex = await fake();
	const folder = await makeRunFolder(codex.where);
	const nowhere = { ...folder, jail: codex.at("gone") };
	await expect(readWithCat("/x", false, { where: codex.where, folder: nowhere })).rejects.toMatchObject({ code: "ENOENT" });
	await folder.remove();
});

describe("the JSONL reader", () => {
	const read = (...lines: (object | string)[]) => {
		const events: CodexEvent[] = [];
		const reader = eventReader((e) => events.push(e));
		const text = lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n");
		// In pieces, as a pipe gives it, and with no line break at the end.
		for (const part of text.match(/[\s\S]{1,7}/g) ?? []) reader.push(part);
		reader.end();
		return events;
	};

	it("takes messages, and passes over reasoning and warnings", () => {
		expect(read({ type: "turn.started" }, item("reasoning"), item("agent_message", { text: "" }), say("Hi"), { type: "error", message: "Reconnecting… 1/5" }, { type: "item.completed", item: { type: "error", message: "Failed to read" } }, { type: "turn.completed" })).toEqual([
			{ kind: "quiet" },
			{ kind: "quiet" },
			{ kind: "quiet" },
			{ kind: "message", text: "Hi" },
			{ kind: "warning" },
			{ kind: "warning" },
			{ kind: "done" },
		]);
	});

	it("counts anything it doesn't know as a tool", () => {
		for (const type of ["tool_call", "command_execution", "mcp_tool_call", "file_change", "todo_list", "web_search", "brand_new"]) expect(read(item(type))).toEqual([{ kind: "tool", type }]);
		expect(read({ type: "new.event" }, "not json", "[]", { type: "item.completed" })).toEqual([{ kind: "tool", type: "new.event" }, ...Array(3).fill({ kind: "tool", type: "unknown" })]);
		// A type is printed, so a value can't travel in it.
		expect(read(item("0123456789abcdef0123456789abcdef"))).toEqual([{ kind: "tool", type: "unknown" }]);
	});

	it("sees a reroute in an item and in an event", () => {
		const message = "model rerouted: made-up-1 -> made-up-2 (policy)";
		expect(read({ type: "error", message }, { type: "item.completed", item: { type: "error", message } })).toEqual(Array(2).fill({ kind: "reroute", to: "made-up-2" }));
	});
});

describe("one launcher (REQ-98.2)", () => {
	const PLUGIN = path.resolve(import.meta.dirname, "../../..");
	/** Why a module could start Codex past the launcher, or null. */
	function starts(source: string): string | null {
		if (/\b(?:run|start|exec\w*|spawn\w*|fork)\s*\(\s*(?:["'`][^"'`]*\bcodex\b|\{[^}]*["'`]codex\b)/i.test(source)) return "starts codex";
		const processes = /["'](?:node:)?(?:child_process|cluster|worker_threads)["']|["'](?:execa|zx|cross-spawn|shelljs|node-pty|@lydell\/node-pty)(?:\/[^"']*)?["']/.test(source);
		// By a name of its own, through the runner for git and wrangler.
		if (/["'][./]*exec\.ts["']/.test(source) && /["'`](?:[^"'`\s]*\/)?(?:codex|sandbox-exec)["'`]/i.test(source)) return "names codex beside exec.ts";
		if (processes && /codex|sandbox-exec/i.test(source)) return "starts processes and names codex";
		return null;
	}

	it("no other server or proof module starts codex", async () => {
		const checked: string[] = [];
		const withProcesses: string[] = [];
		for (const folder of ["src", "proof"]) {
			for (const name of await readdir(path.join(PLUGIN, folder), { recursive: true })) {
				if (!/\.(?:ts|tsx|mjs|js)$/.test(name) || /\.test\.|fixtures\.ts$/.test(name)) continue;
				const source = await readFile(path.join(PLUGIN, folder, name), "utf8");
				checked.push(name);
				if (/child_process/.test(source)) withProcesses.push(name);
				if (!name.endsWith("codex-launch.ts")) expect(starts(source), name).toBeNull();
			}
		}
		expect(checked).toEqual(expect.arrayContaining(["harness.ts", "run.ts", path.join("server", "agents", "codex.ts")]));
		// A new module that starts processes has to be looked at here.
		expect(withProcesses.sort()).toEqual([path.join("server", "agents", "codex-launch.ts"), path.join("server", "exec.ts")]);
	});

	it("the check finds what it looks for", () => {
		for (const bad of ['import { execa } from "execa"; const bin = "codex";', 'import "zx/globals"; await $`codex exec`;', 'run("codex", ["exec"])', "spawn('codex')", 'execFile("/usr/local/bin/codex", [])', 'import { spawn } from "node:child_process"; const bin = "codex";', 'import { defaultRun } from "../exec.ts"; const bin = "codex"; run(bin);', 'import type { Runner } from "./exec.ts"; run("/usr/bin/sandbox-exec", args)']) expect(starts(bad)).not.toBeNull();
		expect(starts('run("git", ["status"]); const provider = "codex";')).toBeNull();
	});
});

// The real sandbox-exec with the real profile, on canaries in temp folders.
describe.runIf(process.platform === "darwin")("the profile under sandbox-exec", () => {
	it("denies every secret path, also through a link, and allows the rest", async () => {
		const codex = await fake();
		const secrets = ["worktree/plain.txt", "worktree/.dev.vars", "home/.config/adamslaker.dev/dev.vars", "tmp/other/.dev.vars.local", "tmp/other/.env", "tmp/other/.env.production", "tmp/other/.wrangler/state/x", "home/.codex/AGENTS.md", "tmp/linked-agents.md"];
		const allowed = ["tmp/other/plain.txt", "tmp/other/dev.vars.md", "home/.codex/auth.json"];
		for (const name of [...secrets, ...allowed]) {
			await mkdir(path.dirname(codex.at(name)), { recursive: true });
			await writeFile(codex.at(name), "canary");
		}
		await symlink(codex.at("worktree/.dev.vars"), codex.at("tmp/link"));
		await symlink(codex.at("tmp/linked-agents.md"), codex.at("home/.codex/AGENTS.override.md"));
		const folder = await makeRunFolder(codex.where);
		const read = (name: string, sandboxed: boolean) => readWithCat(codex.at(name), sandboxed, { where: codex.where, folder });
		for (const name of [...secrets, "tmp/link", "home/.codex/AGENTS.override.md"]) {
			expect(await read(name, false), name).toEqual({ code: 0, text: "canary" });
			expect(await read(name, true), name).toEqual({ code: 1, text: "" });
		}
		for (const name of allowed) expect(await read(name, true), name).toEqual({ code: 0, text: "canary" });
		// Neither a secret nor a folder above one can get a path the rules don't cover.
		const moveIt = "const fs = require('node:fs'); try { fs.renameSync(process.argv[1], process.argv[2]); } catch (err) { process.exit(err.code === 'EPERM' ? 7 : 1); }";
		const move = (name: string) => {
			const { file, args, env } = codexLaunch("version", folder.jail, codex.where);
			return spawnSync(file, [...args.slice(0, 2), process.execPath, "-e", moveIt, codex.at(name), codex.at("tmp/moved")], { env: env as NodeJS.ProcessEnv }).status;
		};
		for (const name of ["worktree/plain.txt", "worktree", "home/.config/adamslaker.dev", "home/.config", "home", "tmp/other/.dev.vars.local", "tmp/other/.wrangler"]) expect(move(name), name).toBe(7);
		expect(move("tmp/other/plain.txt")).toBe(0);
		await rename(codex.at("tmp/moved"), codex.at("tmp/other/plain.txt"));
		// The fake runs in it too, so a denied worktree doesn't keep Codex from starting.
		expect(await codexVersion(codex.where)).toBe(VERSION);
	});
});
