// The studio's git port (AD-4): the only /studio module that runs git. This
// is its read side; commits, pushes and PRs join it with saving (ST-3).
import type { RunResult, Runner } from "./pr.ts";

/** The git subcommands the port may run. Only ones that read. */
export const READ_COMMANDS = ["symbolic-ref", "rev-parse", "log"] as const;
type ReadCommand = (typeof READ_COMMANDS)[number];

export interface Commit {
	sha: string;
	gitAuthor: string;
	/** The author date, ISO. */
	at: string;
	/** Trailer values, "" when missing. The last one wins, as in git. */
	author: string;
	agent: string;
	step: string;
	post: string;
	/** Paths the commit touches, from the repo root. `from` is a rename's old path. */
	files: { path: string; from?: string }[];
}

export interface GitReader {
	/** The checked-out branch, or null on a detached HEAD. */
	currentBranch(): Promise<string | null>;
	/** Every non-merge commit on HEAD, newest first. Empty before the first commit. */
	commits(): Promise<Commit[]>;
}

const RECORD = "\x1e";
const FIELD = "\x1f";
const VALUE = "\x1d";

const trailer = (key: string) => `%(trailers:key=${key},valueonly,unfold,separator=%x1D)`;
const FORMAT = `%x1E${[
	"%H",
	"%an",
	"%aI",
	...["Studio-Author", "Studio-Agent", "Studio-Step", "Studio-Post"].map(trailer),
].join("%x1F")}%x1F`;

/** Runs `git <command>` when it's on the read allowlist. Exported for its test. */
export async function gitRead(root: string, run: Runner, command: ReadCommand, args: readonly string[]): Promise<RunResult> {
	if (!READ_COMMANDS.includes(command)) throw new Error(`The studio doesn't run git ${command}`);
	try {
		// Set here, so Adam's own git config can't change what the parser reads.
		return await run("git", ["-c", "core.quotePath=false", "-c", "log.showSignature=false", command, ...args], { cwd: root });
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new Error("git isn't installed or isn't on PATH");
		throw err;
	}
}

const failed = (command: string, out: RunResult) =>
	new Error(`git ${command} exited with code ${out.code}${out.stderr.trim() ? `: ${out.stderr.trim().split("\n")[0]}` : ""}`);

function parseCommit(record: string): Commit {
	const [sha = "", gitAuthor = "", at = "", author = "", agent = "", step = "", post = "", names = ""] = record.split(FIELD);
	const last = (values: string) => values.split(VALUE).map((v) => v.trim()).filter(Boolean).at(-1) ?? "";
	const files = names.split("\n").flatMap((line) => {
		// "M<tab>path", or "R100<tab>old<tab>new".
		const [status, first, second] = line.split("\t");
		if (!status || !first) return [];
		return [second === undefined ? { path: first } : { path: second, from: first }];
	});
	return { sha, gitAuthor, at, author: last(author).toLowerCase(), agent: last(agent), step: last(step), post: last(post), files };
}

export function createGitReader(root: string, run: Runner): GitReader {
	return {
		async currentBranch() {
			const out = await gitRead(root, run, "symbolic-ref", ["--quiet", "--short", "HEAD"]);
			// --quiet exits 1 with no message when HEAD is detached.
			if (out.code === 1) return null;
			if (out.code !== 0) throw failed("symbolic-ref", out);
			return out.stdout.trim();
		},
		async commits() {
			const head = await gitRead(root, run, "rev-parse", ["--verify", "--quiet", "HEAD"]);
			if (head.code === 1) return [];
			if (head.code !== 0) throw failed("rev-parse", head);
			// --date-order keeps children before parents, and otherwise goes by commit
			// date, so the sides of a merge interleave and the first commit is the newest.
			const out = await gitRead(root, run, "log", ["--no-merges", "--date-order", "-M", "--name-status", "--no-color", `--format=${FORMAT}`]);
			if (out.code !== 0) throw failed("log", out);
			return out.stdout.split(RECORD).slice(1).map(parseCommit);
		},
	};
}

const folderOf = (path: string) => /^posts\/([^/]+)\//.exec(path)?.[1];

/**
 * The commits of one post, newest first, out of every commit (AD-5): those
 * that touch its folder or carry `Studio-Post` with its slug. A commit that
 * renamed the folder (/start-writing does, once) continues the walk under the
 * old name, unless that name is still a post of its own.
 */
export function postHistory(slug: string, commits: readonly Commit[], folders: readonly string[]): Commit[] {
	let name = slug;
	const history: Commit[] = [];
	for (const c of commits) {
		if (c.post !== name && !c.files.some((f) => folderOf(f.path) === name || (f.from && folderOf(f.from) === name))) continue;
		history.push(c);
		const old = c.files
			.filter((f) => f.from && folderOf(f.path) === name)
			.map((f) => folderOf(f.from!))
			.find((o) => o && o !== name && !folders.includes(o));
		if (old) name = old;
	}
	return history;
}
