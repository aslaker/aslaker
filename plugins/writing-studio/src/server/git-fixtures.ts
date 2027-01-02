// Test helpers: a real git repo on blog/<slug> with a local bare remote, a
// `gh` stub that keeps its PRs in a file and records its arguments, and a
// wrangler that only answers. Nothing here reaches GitHub or Cloudflare.
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { defaultRun, type RunOptions, type RunResult, type Runner } from "./exec.ts";

const exec = promisify(execFile);

export interface StubPr {
	number: number;
	url: string;
	state: "OPEN" | "MERGED" | "CLOSED";
	isDraft: boolean;
	isCrossRepository: boolean;
	headRefOid: string;
	mergedAt?: string;
}

export interface GhState {
	loggedIn: boolean;
	/** Another account on github.com has a bad token, which fails `gh auth status` without `--active`. */
	badAccount?: boolean;
	/** `gh pr list` fails with this. */
	listError?: string;
	/** `gh pr ready` fails with this, with `--undo` too. */
	readyError?: string;
	/** `statusCheckRollup` of every PR. */
	checks?: object[];
	/** `mergeable` of every PR. */
	mergeable?: string;
	prs: StubPr[];
}

/** Reads and writes state.json beside itself, and adds its arguments to calls.jsonl. */
const GH_STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const file = path.join(__dirname, "state.json");
fs.appendFileSync(path.join(__dirname, "calls.jsonl"), JSON.stringify(args) + "\\n");
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const fail = (text, code) => { console.error(text); process.exit(code); };
const command = args.slice(0, 2).join(" ");
if (command === "auth status") {
	if (!state.loggedIn) fail("You are not logged into any GitHub hosts.", 1);
	if (state.badAccount && !args.includes("--active")) fail("The token in keyring is invalid.", 1);
}
else if (command === "pr list") {
	if (state.listError) fail(state.listError, 1);
	if (!state.loggedIn) fail("To get started with GitHub CLI, please run:  gh auth login", 4);
	console.log(JSON.stringify(state.prs));
} else if (command === "pr create") {
	if (state.prs.some((p) => p.state === "OPEN")) fail("a pull request already exists", 1);
	const number = Math.max(96, ...state.prs.map((p) => p.number)) + 1;
	const url = "https://github.com/aslaker/aslaker/pull/" + number;
	const headRefOid = require("node:child_process").execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
	state.prs.push({ number, url, state: "OPEN", isDraft: args.includes("--draft"), isCrossRepository: false, headRefOid });
	fs.writeFileSync(file, JSON.stringify(state));
	console.log(url);
} else if (command === "pr ready") {
	if (state.readyError) fail(state.readyError, 1);
	const pr = state.prs.find((p) => String(p.number) === args[2]);
	if (!pr) fail("no pull requests found", 1);
	pr.isDraft = args.includes("--undo");
	fs.writeFileSync(file, JSON.stringify(state));
} else if (command === "pr view") {
	const pr = state.prs.find((p) => String(p.number) === args[2]);
	if (!pr) fail("no pull requests found", 1);
	console.log(JSON.stringify({ state: pr.state, mergedAt: pr.state === "MERGED" ? "2026-12-30T10:00:00Z" : null, mergeable: state.mergeable || "MERGEABLE", statusCheckRollup: state.checks || [] }));
} else fail("the stub has no " + command, 1);
`;

export async function makeGhStub(dir: string) {
	await mkdir(dir, { recursive: true });
	const file = path.join(dir, "gh");
	const stateFile = path.join(dir, "state.json");
	await writeFile(file, GH_STUB);
	await chmod(file, 0o755);
	const set = (state: GhState) => writeFile(stateFile, JSON.stringify(state));
	const get = async () => JSON.parse(await readFile(stateFile, "utf8")) as GhState;
	await set({ loggedIn: true, prs: [] });
	return {
		file,
		get,
		update: async (change: Partial<GhState>) => set({ ...(await get()), ...change }),
		/** Every call's arguments, oldest first, or only those of one command. */
		calls: async (command?: string) => {
			const log = await readFile(path.join(dir, "calls.jsonl"), "utf8").catch(() => "");
			const calls = log.split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]);
			return command ? calls.filter((c) => c.slice(0, 2).join(" ") === command) : calls;
		},
	};
}

export const SEED = "---\nstage: seed\ntitle:\n---\n\n## Seed\n\nA thought.\n\n## Notes\n\nMore.\n";
export const draftPost = (stage = "draft", body = "The draft.") =>
	`---\ntitle: "A post"\nstage: ${stage}\n${stage === "published" ? "publishedAt: 2026-12-01\n" : ""}---\n\n${body}\n`;

/**
 * A clone of a bare remote, on `blog/<slug>`, whose main has `files` (by path
 * from the root). `run` sends gh to the stub and records every command.
 */
export async function makeStudioRepo({ slug = "a", files = { "posts/a/seed.md": SEED } as Record<string, string> } = {}) {
	const dir = await realpath(await mkdtemp(path.join(tmpdir(), "studio-git-")));
	const root = path.join(dir, "work");
	const remote = path.join(dir, "remote.git");
	const git = async (...args: string[]) => (await exec("git", ["-C", root, ...args])).stdout;
	const write = async (name: string, text: string) => {
		const file = path.join(root, name);
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, text);
	};
	await exec("git", ["init", "-q", "--bare", "-b", "main", remote]);
	await exec("git", ["init", "-q", "-b", "main", root]);
	await git("config", "user.name", "Test Author");
	await git("config", "user.email", "test@example.com");
	await git("config", "commit.gpgsign", "false");
	await git("remote", "add", "origin", remote);
	await write(".gitignore", ".studio/\n");
	await write("README.md", "Hello\n");
	for (const [name, text] of Object.entries(files)) await write(name, text);
	await git("add", "-A");
	await git("commit", "-q", "-m", "Start");
	await git("push", "-q", "origin", "main");
	// As `git worktree add` does: the branch tracks origin/main, not itself.
	await git("checkout", "-q", "-b", `blog/${slug}`, "--track", "origin/main");

	const gh = await makeGhStub(path.join(dir, "bin"));
	const commands: string[][] = [];
	/** What wrangler answers. Logged in, and every upload works, until a test says otherwise. */
	const wrangler = {
		answer: async (args: readonly string[], _options: RunOptions): Promise<RunResult> => ({
			code: 0,
			stdout: args[0] === "whoami" ? JSON.stringify({ loggedIn: true, email: "adam@example.com" }) : "Upload complete.",
			stderr: "",
		}),
	};
	const run: Runner = (file, args, options) => {
		if (file === "wrangler") {
			commands.push([file, ...args]);
			return wrangler.answer(args, options);
		}
		// Without the options the port puts before every git command.
		const at = file === "git" ? args.findIndex((a, i) => !a.startsWith("-") && args[i - 1] !== "-c") : 0;
		commands.push([file, ...args.slice(at)]);
		return defaultRun(file === "gh" ? gh.file : file, args, options);
	};
	return {
		root,
		remote,
		dir,
		gh,
		git,
		run,
		write,
		commands,
		wrangler,
		pushes: () => commands.filter(([file, command]) => file === "git" && command === "push").length,
		read: (name: string) => readFile(path.join(root, name), "utf8"),
		/** Makes every push fail, as a hook on the remote would, or lets them through again. */
		breakPush: (broken: boolean) => git("remote", "set-url", "origin", broken ? path.join(dir, "gone.git") : remote),
		/** Commits since main, newest first: subject, trailers and paths. */
		log: async () => {
			const out = await git("log", "--format=%x1e%s%x1f%(trailers:only,unfold)%x1f", "--name-only", "origin/main..HEAD");
			return out
				.split("\x1e")
				.slice(1)
				.map((record) => {
					const [subject = "", trailers = "", names = ""] = record.split("\x1f");
					return { subject, trailers: trailers.trim().split("\n"), paths: names.trim().split("\n").filter(Boolean) };
				});
		},
		cleanup: () => rm(dir, { recursive: true, force: true, maxRetries: 5 }),
	};
}

export type StudioRepo = Awaited<ReturnType<typeof makeStudioRepo>>;
