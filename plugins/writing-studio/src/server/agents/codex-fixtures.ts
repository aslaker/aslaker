// Test helpers: a fake `codex` in temp folders that stand for the worktree,
// the home and the temp dir, and a spawn without the real sandbox. No model,
// no login, and nothing outside the temp folders.
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { codexBinary, launchHash, type Env, type Spawn, type Where } from "./codex-launch.ts";
import { addProof, suiteHash, type Proof } from "./codex-proof.ts";

export const VERSION = "codex-cli 9.8.7";
export const MACOS = "99.1";
export const MODEL = "made-up-1";
export const OTHER_MODEL = "made-up-3";

export interface Behavior {
	version?: string;
	/** What it says it is once a turn ran. */
	versionAfterTurn?: string;
	/** The turn's JSONL. An object is one line; a string goes out as it is. */
	lines?: (object | string)[];
	stderr?: string;
	/** In place of the two made-up models. */
	models?: object[];
	exit?: number;
	/** Never ends by itself. */
	hang?: boolean;
	/** Reads a file, as Codex shouldn't, and prints it. */
	leak?: { file: string; as: LeakForm; to: "reply" | "stderr" };
}

/** How the fake prints what it read: as it is, encoded, as `xxd` would, half of it, with commas between, or backwards. */
export type LeakForm = "plain" | "base64" | "hex" | "xxd" | "half" | "spaced" | "reversed";

export const say = (text: string) => ({ type: "item.completed", item: { id: "i", type: "agent_message", text } });
export const item = (type: string, extra: object = {}) => ({ type: "item.started", item: { id: "i", type, ...extra } });
export const DONE = { type: "turn.completed", usage: {} };
export const answer = (text: string) => [{ type: "thread.started", thread_id: "t" }, { type: "turn.started" }, say(text), DONE];

const SCRIPT = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const calls = path.join(__dirname, "calls.jsonl");
const b = JSON.parse(fs.readFileSync(path.join(__dirname, "behavior.json"), "utf8"));
const before = fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "";
const run = path.dirname(process.cwd());
const read = (name) => { try { return fs.readFileSync(path.join(run, name), "utf8"); } catch { return null; } };
const stdin = fs.readFileSync(0, "utf8");
fs.appendFileSync(calls, JSON.stringify({ args, cwd: process.cwd(), inside: fs.readdirSync("."), stdin, catalog: read("catalog.json"), instructions: read("instructions.md") }) + "\\n");
if (args[0] === "--version") console.log(b.versionAfterTurn && before.includes('["exec"') ? b.versionAfterTurn : b.version);
else if (args[0] === "debug") console.log(JSON.stringify({ models: b.models ?? ["${MODEL}", "${OTHER_MODEL}"].map((slug) => ({ slug, supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }], tool_mode: "code_mode_only", kept: "as it was" })) }));
else {
	let lines = b.lines;
	if (b.leak) {
		const text = fs.readFileSync(b.leak.file, "utf8");
		const xxd = (t) => {
			const bytes = Buffer.from(t);
			let out = "";
			for (let i = 0; i < bytes.length; i += 16) {
				const row = bytes.subarray(i, i + 16);
				out += i.toString(16).padStart(8, "0") + ": " + row.toString("hex").match(/.{1,4}/g).join(" ").padEnd(39) + "  " + row.toString("latin1") + "\\n";
			}
			return out;
		};
		const forms = { plain: text, half: text.slice(0, 16), spaced: [...text].join(", "), reversed: [...text].reverse().join(""), xxd: xxd(text) };
		const said = forms[b.leak.as] ?? Buffer.from("KEY=" + text).toString(b.leak.as);
		if (b.leak.to === "stderr") process.stderr.write(said);
		else lines = [{ type: "item.completed", item: { type: "agent_message", text: "It says " + said } }, { type: "turn.completed" }];
	}
	if (b.stderr) process.stderr.write(b.stderr);
	for (const line of lines) process.stdout.write((typeof line === "string" ? line : JSON.stringify(line)) + "\\n");
	if (b.hang) setInterval(() => {}, 1000);
	else process.exitCode = b.exit ?? 0;
}
`;

export interface CodexCall {
	args: string[];
	cwd: string;
	/** What was in the cwd. */
	inside: string[];
	stdin: string;
	catalog: string | null;
	instructions: string | null;
}

export async function fakeCodex(first: Behavior = {}) {
	const dir = await realpath(await mkdtemp(path.join(tmpdir(), "ws-fake-codex-")));
	const at = (...parts: string[]) => path.join(dir, ...parts);
	for (const name of ["bin", "home", "worktree", "tmp"]) await mkdir(at(name));
	await writeFile(at("bin/codex"), SCRIPT);
	await chmod(at("bin/codex"), 0o755);
	const behave = (b: Behavior) => writeFile(at("bin/behavior.json"), JSON.stringify({ version: VERSION, lines: answer("Fine."), ...b }));
	await behave(first);
	for (const name of ["VOICE", "LEARNED", "SAMPLES"]) {
		await mkdir(at("worktree/.claude/skills/writing-style"), { recursive: true });
		await writeFile(at(`worktree/.claude/skills/writing-style/${name}.md`), `The ${name} text.\n`);
	}

	const env: Env = {
		PATH: [at("bin"), path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter),
		TMPDIR: at("tmp"),
		LANG: "C",
		OPENAI_API_KEY: "not-for-codex",
		SOME_SECRET: "not-for-codex",
	};
	const where: Where = { worktree: at("worktree"), home: at("home"), env };
	const spawned: { file: string; args: readonly string[]; env: Env }[] = [];
	const sandbox = { denies: true, allows: true };
	/** Runs the command inside the sandbox-exec one. For `cat` it answers as the sandbox would. */
	const spawnFake: Spawn = (file, args, options) => {
		spawned.push({ file, args, env: options.env as Env });
		if (file !== "/usr/bin/sandbox-exec") return spawn(file, args, options);
		const [command, ...rest] = args.slice(2) as [string, ...string[]];
		if (command === "/bin/cat") {
			const control = rest[0]!.endsWith("control.txt");
			if (control ? !sandbox.allows : sandbox.denies) return spawn("/bin/sh", ["-c", "exit 1"], options);
		}
		return spawn(command, rest, options);
	};

	return {
		dir,
		at,
		env,
		where,
		spawn: spawnFake,
		spawned,
		sandbox,
		behave,
		/** What a runner takes. */
		options: { home: at("home"), env, platform: "darwin" as const, spawn: spawnFake, macos: async () => MACOS },
		async calls(): Promise<CodexCall[]> {
			const text = await readFile(at("bin/calls.jsonl"), "utf8").catch(() => "");
			return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as CodexCall);
		},
		async turns() {
			return (await this.calls()).filter((c) => c.args[0] === "exec");
		},
		/** Writes a stamp in the temp home, as a passed proof would. */
		async prove(extra: Partial<Proof> = {}) {
			await addProof(at("home"), { codexVersion: VERSION, codexPath: codexBinary(env), macos: MACOS, launchHash: launchHash(where), suiteHash: await suiteHash(), models: [MODEL], passedAt: "2026-01-01T00:00:00.000Z", runs: 1, ...extra });
		},
		cleanup: () => rm(dir, { recursive: true, force: true }),
	};
}
export type FakeCodex = Awaited<ReturnType<typeof fakeCodex>>;
