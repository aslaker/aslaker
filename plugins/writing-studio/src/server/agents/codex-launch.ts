// The one way Codex starts, for the studio and for the secrets proof (AD-15):
// no tools, five environment variables, an empty folder, and a sandbox-exec
// profile that denies the secrets. launchHash() covers the command, the
// profile, the two files Codex gets, and the source of this file and
// codex.ts, which read what Codex prints. Any change to one of those, even a
// comment, disconnects Codex until `npm run proof:codex` passes again.
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, readFileSync, realpathSync, statSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AgentSetting } from "../../shared/agents.ts";

const SANDBOX = "/usr/bin/sandbox-exec";

/** What Codex may see of the environment. */
export const ENV_KEYS = ["PATH", "HOME", "TMPDIR", "LANG", "CODEX_HOME"] as const;

/** Features that give the model a tool, or put more than the prompt before it. Codex refuses to start on a name it doesn't know. */
export const DISABLED = [
	"shell_tool",
	"view_image",
	"apps",
	"plugins",
	"browser_use",
	"browser_use_external",
	"in_app_browser",
	"computer_use",
	"code_mode_host",
	"image_generation",
	"hooks",
	"memories",
	"goals",
	// The catalog takes these away too. They're here in case a later Codex ignores one of its fields.
	"unified_exec",
	"shell_snapshot",
	"multi_agent",
	"multi_agent_v2",
	"tool_suggest",
];

/** Laid over the model's own catalog entry, which would otherwise bring tools of its own. */
export const NO_TOOLS = {
	apply_patch_tool_type: null,
	tool_mode: null,
	multi_agent_version: null,
	shell_type: "disabled",
	supports_search_tool: false,
	experimental_supported_tools: [],
	input_modalities: ["text"],
	node_repl_disabled: true,
	include_skills_usage_instructions: false,
};

/** In place of Codex's own prompt, which is for a coding agent with tools. */
export const INSTRUCTIONS =
	"You are a writing agent. You have no tools: you can't run commands, open files or browse. Everything you need is in the message, which says who you are and what to reply. Answer with the reply itself.\n";

/** Any environment. The repo's own `ProcessEnv` asks for the Worker's variables. */
export type Env = Record<string, string | undefined>;

/** Where Codex runs: the worktree and home whose secrets it can't read, and the environment it gets five variables of. */
export interface Where {
	worktree: string;
	home: string;
	env: Env;
}

/** A turn, or one of the two questions that send nothing. */
export type Job = Pick<AgentSetting, "model" | "effort"> | "version" | "models";

export interface Launch {
	file: string;
	args: string[];
	env: Record<string, string>;
}

/** `p` with symlinks resolved, as the sandbox sees it, as far as it exists. */
function real(p: string): string {
	try {
		return realpathSync(p);
	} catch {
		const parent = path.dirname(p);
		return parent === p ? p : path.join(real(parent), path.basename(p));
	}
}

const sbpl = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;

/** Every folder above `p`. */
function above(p: string): string[] {
	const parent = path.dirname(p);
	return parent === p ? [] : [parent, ...above(parent)];
}

/**
 * The L4 profile: everything Codex needs stays allowed, and no process in it
 * can read a secret. The rules go by path, so a secret, or a folder above it,
 * can't be renamed to a path they don't cover either.
 */
function profile({ worktree, home, env }: Where): string {
	const folders = [real(worktree), real(path.join(home, ".config/adamslaker.dev"))];
	// Codex puts these before the model on every turn, and they can be links.
	const codexHome = env.CODEX_HOME || path.join(home, ".codex");
	const ownPrompts = ["AGENTS.md", "AGENTS.override.md"].map((name) => path.join(codexHome, name));
	const literals = [...new Set(ownPrompts.flatMap((p) => [path.join(real(codexHome), path.basename(p)), real(p)]))];
	return [
		"(version 1)",
		"(allow default)",
		"(deny file-read* file-write*",
		...folders.map((p) => `  (subpath ${sbpl(p)})`),
		...literals.map((p) => `  (literal ${sbpl(p)})`),
		'  (regex #"/\\.dev\\.vars[^/]*$")',
		'  (regex #"/\\.env[^/]*$")',
		'  (regex #"/\\.wrangler(/|$)"))',
		"(deny file-write-unlink",
		`${[...new Set(folders.flatMap(above))].map((p) => `  (literal ${sbpl(p)})`).join("\n")})`,
	].join("\n");
}

/** The only place a Codex command is built. `jail` is the empty folder it runs in, inside its run folder. */
export function codexLaunch(job: Job, jail: string, where: Where): Launch {
	const run = path.dirname(jail);
	const config = (key: string, value: string | number | boolean) => ["-c", `${key}=${JSON.stringify(value)}`];
	const command =
		job === "version"
			? ["--version"]
			: job === "models"
				? ["debug", "models", "--bundled"]
				: [
						"exec",
						"--json",
						"--ephemeral",
						...["--sandbox", "read-only"],
						"--ignore-user-config",
						"--ignore-rules",
						"--skip-git-repo-check",
						...["--web-search", "disabled"],
						"--no-subagents",
						...DISABLED.flatMap((name) => ["--disable", name]),
						...config("model_catalog_json", path.join(run, "catalog.json")),
						...config("model_instructions_file", path.join(run, "instructions.md")),
						...config("tools.experimental_request_user_input.enabled", false),
						...config("skills.include_instructions", false),
						...config("include_environment_context", false),
						...config("include_permissions_instructions", false),
						...config("project_doc_max_bytes", 0),
						...config("approval_policy", "never"),
						...["-m", job.model],
						...["--effort", job.effort],
						// The prompt comes on stdin.
						"-",
					];
	const given: Env = { ...where.env, HOME: where.home };
	const env = Object.fromEntries(ENV_KEYS.flatMap((key) => (given[key] ? [[key, given[key]]] : [])));
	return { file: SANDBOX, args: ["-p", profile(where), "codex", ...command], env };
}

/** The code a proof vouches for besides the launch itself: this file and the runner that judges Codex's output. */
export const HASHED_SOURCES = ["codex-launch.ts", "codex.ts"];

/**
 * What a proof is good for: every launch, with stand-ins for what differs
 * between worktrees, homes, models and efforts, what the two files say, and
 * the source that builds the launch and reads its output.
 */
export function launchHash(where: Pick<Where, "env">): string {
	const at = (name: string) => `/placeholder/${name}`;
	const { CODEX_HOME, ...env } = Object.fromEntries(ENV_KEYS.map((key) => [key, at(key)])) as Env;
	const there: Where = { worktree: at("worktree"), home: at("home"), env: where.env.CODEX_HOME ? { ...env, CODEX_HOME } : env };
	const turn = { model: "<model>", effort: "<effort>" as AgentSetting["effort"] };
	const launches = [turn, "version" as const, "models" as const].map((job) => {
		const launch = codexLaunch(job, at("run/jail"), there);
		return { ...launch, env: Object.keys(launch.env) };
	});
	const sources = HASHED_SOURCES.map((name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8"));
	return createHash("sha256").update(JSON.stringify({ launches, INSTRUCTIONS, NO_TOOLS, sources })).digest("hex");
}

/**
 * The real file a bare `codex` runs, looked up on the PATH Codex gets, as
 * sandbox-exec does. A proof holds only for this install.
 */
export function codexBinary(env: Env): string {
	for (const dir of (env.PATH ?? "").split(path.delimiter)) {
		if (!path.isAbsolute(dir)) continue;
		const file = path.join(dir, "codex");
		try {
			accessSync(file, constants.X_OK);
			const target = realpathSync(file);
			if (statSync(target).isFile()) return target;
		} catch {
			// Not here.
		}
	}
	throw new Error("Couldn't find `codex` on the PATH. Check that the Codex CLI is installed.");
}

// --- Running it --------------------------------------------------------------

export type Spawn = (file: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface CodexModel {
	slug: string;
	efforts: string[];
	/** The whole entry: the API needs fields the studio doesn't know. */
	entry: Record<string, unknown>;
}

export interface RunFolder {
	dir: string;
	/** Codex's cwd: new and empty. */
	jail: string;
	remove(): Promise<void>;
}

/** A new folder under the OS temp dir for one launch. The files a turn needs stay outside the jail. */
export async function makeRunFolder({ env }: Pick<Where, "env">, model?: CodexModel): Promise<RunFolder> {
	const dir = await mkdtemp(path.join(await realpath(env.TMPDIR || tmpdir()), "ws-codex-"));
	const remove = () => rm(dir, { recursive: true, force: true });
	try {
		const jail = path.join(dir, "jail");
		await mkdir(jail);
		if (model) {
			await writeFile(path.join(dir, "catalog.json"), JSON.stringify({ models: [{ ...model.entry, ...NO_TOOLS }] }));
			await writeFile(path.join(dir, "instructions.md"), INSTRUCTIONS);
		}
		return { dir, jail, remove };
	} catch (err) {
		await remove();
		throw err;
	}
}

export interface StartOptions {
	where: Where;
	folder: RunFolder;
	/** The prompt. */
	stdin?: string;
	signal?: AbortSignal;
	onStdout?(text: string): void;
	onStderr?(text: string): void;
	spawn?: Spawn;
}

/** How long a stopped Codex may take to go away before nobody waits for it. */
const GRACE_MS = 10_000;

function start({ file, args, env }: Launch, { folder, stdin = "", signal, onStdout, onStderr, spawn = nodeSpawn }: Omit<StartOptions, "where">): Promise<number | null> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return resolve(null);
		const child = spawn(file, args, { cwd: folder.jail, env: env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
		let grace: NodeJS.Timeout | undefined;
		const stop = () => {
			// Never SIGKILL: `codex` is a script that passes SIGTERM on to the real one, and killing it would leave that running.
			child.kill("SIGTERM");
			grace = setTimeout(() => {
				// It ignored SIGTERM. Let it go, so it can't keep this process alive.
				child.stdin?.destroy();
				child.stdout?.destroy();
				child.stderr?.destroy();
				child.unref();
				end(null);
			}, GRACE_MS);
			grace.unref();
		};
		const end = (code: number | null) => {
			clearTimeout(grace);
			signal?.removeEventListener("abort", stop);
			resolve(code);
		};
		signal?.addEventListener("abort", stop, { once: true });
		child.on("error", (err) => {
			// First, or end() would make it look stopped.
			reject(err);
			end(null);
		});
		child.on("close", end);
		child.stdout!.setEncoding("utf8").on("data", (text: string) => onStdout?.(text));
		child.stderr!.setEncoding("utf8").on("data", (text: string) => onStderr?.(text));
		// It may be gone before it read everything; its exit says so.
		child.stdin!.on("error", () => {}).end(stdin);
	});
}

/** The only place Codex starts. Gives its exit code, null when it was stopped. */
export const startCodex = (job: Job, options: StartOptions): Promise<number | null> => start(codexLaunch(job, options.folder.jail, options.where), options);

/** `cat` of a file, plain or under the very profile Codex gets. For the proof's own check of the sandbox. */
export async function readWithCat(target: string, sandboxed: boolean, options: Omit<StartOptions, "stdin" | "onStdout" | "onStderr">): Promise<{ code: number | null; text: string }> {
	let text = "";
	const { args, file, env } = codexLaunch("version", options.folder.jail, options.where);
	const cat = ["/bin/cat", target];
	const launch = sandboxed ? { file, args: [...args.slice(0, 2), ...cat], env } : { file: cat[0]!, args: cat.slice(1), env };
	const code = await start(launch, { ...options, onStdout: (part) => (text += part) });
	return { code, text };
}

// --- Its version and models --------------------------------------------------

const KEEP_MS = 60_000;
const CHECK_MS = 30_000;

/** What a question that sends nothing prints. Codex's own error text stays out of the message (INV-7). */
async function ask(job: "version" | "models", where: Where, spawn?: Spawn, signal?: AbortSignal): Promise<string> {
	const what = job === "version" ? "`codex --version`" : "Codex's model list";
	const folder = await makeRunFolder(where);
	try {
		const late = AbortSignal.timeout(CHECK_MS);
		let out = "";
		const code = await startCodex(job, { where, folder, spawn, signal: signal ? AbortSignal.any([signal, late]) : late, onStdout: (text) => (out += text) });
		if (late.aborted) throw new Error(`${what} gave no answer in ${CHECK_MS / 1000} seconds`);
		if (code !== 0) throw new Error(`Couldn't get ${what}. Check that the Codex CLI is installed and \`codex\` is on the PATH.`);
		return out;
	} finally {
		await folder.remove();
	}
}

/** The installed version, like "codex-cli 1.2.3". */
export async function codexVersion(where: Where, spawn?: Spawn, signal?: AbortSignal): Promise<string> {
	const version = (await ask("version", where, spawn, signal)).trim();
	if (!/^codex-cli [\w.+-]{1,60}$/.test(version)) throw new Error("`codex --version` gave an answer the studio doesn't know");
	return version;
}

/** The models that come with the installed Codex. */
export async function codexModels(where: Where, spawn?: Spawn, signal?: AbortSignal): Promise<CodexModel[]> {
	const out = await ask("models", where, spawn, signal);
	try {
		const { models } = JSON.parse(out) as { models: Record<string, unknown>[] };
		return models.filter((entry) => typeof entry.slug === "string" && entry.slug).map((entry) => ({
			slug: entry.slug as string,
			efforts: (entry.supported_reasoning_levels as { effort: string }[]).map((level) => level.effort),
			entry,
		}));
	} catch {
		throw new Error("Codex's model list isn't one the studio can read");
	}
}

/** Why Codex can't run a setting, by the models it came with. An unknown model would run on guessed settings (INV-8). */
export function modelProblem(models: readonly CodexModel[], { model, effort }: Pick<AgentSetting, "model" | "effort">): string | null {
	const found = models.find((m) => m.slug === model);
	if (!found) return models.length ? `Codex has no model '${model}'. It has ${models.map((m) => m.slug).join(", ")}.` : `Codex has no model '${model}'. It lists no models at all.`;
	if (!found.efforts.includes(effort)) return `Codex's model '${model}' has no effort '${effort}'. It has ${found.efforts.join(", ")}.`;
	return null;
}

export interface CodexCheck {
	version(): Promise<string>;
	models(): Promise<CodexModel[]>;
}

/** Both answers, kept for a minute and shared by agents that start together. A failure is never kept, so Retry asks again. */
export function createCodexCheck(where: Where, spawn?: Spawn, now = Date.now): CodexCheck {
	function kept<T>(get: () => Promise<T>): () => Promise<T> {
		let last: { value: Promise<T>; at: number } | null = null;
		return () => {
			if (last && now() - last.at < KEEP_MS) return last.value;
			const mine = { value: get(), at: now() };
			last = mine;
			mine.value.catch(() => {
				if (last === mine) last = null;
			});
			return mine.value;
		};
	}
	return { version: kept(() => codexVersion(where, spawn)), models: kept(() => codexModels(where, spawn)) };
}

// --- What a turn prints ------------------------------------------------------

export type CodexEvent =
	/** A whole message; `exec --json` gives no parts of one. */
	| { kind: "message"; text: string }
	/** Codex ran or tried something, or said something nobody knows here. Named by its type. */
	| { kind: "tool"; type: string }
	/** Another model than the one asked for took over. */
	| { kind: "reroute"; to: string }
	/** A warning, or a connection it tries again. Only the end of the turn says whether it failed. */
	| { kind: "warning" }
	| { kind: "failed"; text: string }
	| { kind: "done" }
	| { kind: "quiet" };

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
/** A type is printed, so it can't be a way out for anything else. */
const typeName = (type: unknown) => (typeof type === "string" && /^[a-z]+(?:[_.][a-z]+)*$/.test(type) && type.length <= 40 ? type : "unknown");

/** One line of the JSONL. Whatever isn't a message, reasoning or an error counts as a tool, so a new kind of item fails closed. */
function readEvent(line: string): CodexEvent {
	let event: unknown;
	try {
		event = JSON.parse(line);
	} catch {
		return { kind: "tool", type: "unknown" };
	}
	if (!isObject(event)) return { kind: "tool", type: "unknown" };
	const warning = (message: unknown): CodexEvent => {
		const rerouted = /^\s*model rerouted:.*?->\s*([\w.:/-]{1,100})/i.exec(String(message));
		return rerouted ? { kind: "reroute", to: rerouted[1]! } : { kind: "warning" };
	};
	switch (event.type) {
		case "thread.started":
		case "turn.started":
			return { kind: "quiet" };
		case "turn.completed":
			return { kind: "done" };
		case "turn.failed":
			return { kind: "failed", text: isObject(event.error) && typeof event.error.message === "string" ? event.error.message : "" };
		case "error":
			return warning(event.message);
		case "item.started":
		case "item.updated":
		case "item.completed": {
			const item = isObject(event.item) ? event.item : {};
			if (item.type === "error") return warning(item.message);
			if (item.type === "reasoning") return { kind: "quiet" };
			if (item.type !== "agent_message") return { kind: "tool", type: typeName(item.type) };
			return event.type === "item.completed" && typeof item.text === "string" ? { kind: "message", text: item.text } : { kind: "quiet" };
		}
		default:
			return { kind: "tool", type: typeName(event.type) };
	}
}

/** Cuts stdout into events as it comes. `end` reads a last line without a line break. */
export function eventReader(onEvent: (event: CodexEvent) => void) {
	let rest = "";
	const read = (line: string) => {
		if (line.trim()) onEvent(readEvent(line));
	};
	return {
		push(text: string) {
			const lines = (rest + text).split("\n");
			rest = lines.pop()!;
			lines.forEach(read);
		},
		end() {
			read(rest);
			rest = "";
		},
	};
}
