// The studio's git port (AD-4): the only module that runs git and gh, and the
// guard that every command goes through, wrangler's too (upload.ts). Nothing
// here can rewrite history (INV-5), and every commit is limited to one post
// folder (INV-1).
import { access, lstat, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Blocked, GitFacts, Pr, PublishError } from "../shared/badge.ts";
import { BLOCKED_TEXT, NOT_A_WORKTREE } from "../shared/badge.ts";
import { BUCKET } from "../shared/image.ts";
import { POST_FILES, type Step } from "../shared/post.ts";
import { SLUG_RE, StudioError } from "./files.ts";
import type { RunOptions, RunResult, Runner } from "./exec.ts";
import type { AgentId } from "./types.ts";

/** The one post this worktree may write: `<slug>` on the branch `blog/<slug>` (AD-2), else null. */
export function worktreePostOf(branch: string | null): string | null {
	const slug = branch?.startsWith("blog/") ? branch.slice("blog/".length) : "";
	return SLUG_RE.test(slug) ? slug : null;
}

/** What one command may be called with. Anything else is refused. */
interface Rule {
	/** Options without a value. */
	flags: readonly string[];
	/** Options that take the next argument as their value. */
	values?: readonly string[];
	/** `--option=` with any value. */
	prefix?: string;
	/** What an option's value has to look like. Any, when it isn't here. */
	checks?: Readonly<Record<string, RegExp>>;
	/** Options that have to be there. */
	needs?: readonly string[];
	/** Checks what's left: the arguments before and after `--`. */
	operands: (before: readonly string[], paths: readonly string[] | null) => boolean;
}

const none = (before: readonly string[], paths: readonly string[] | null) => !before.length && !paths;
const onePost = (before: readonly string[], paths: readonly string[] | null) =>
	!before.length && paths?.length === 1 && paths[0]!.startsWith("posts/") && SLUG_RE.test(paths[0]!.slice("posts/".length));
/** Revisions and refs, none of which can be taken for an option. */
const revisions = (before: readonly string[], paths: readonly string[] | null) => !paths && before.every((a) => /^[\w./@{}-]+$/.test(a));

/** One PR, by its number. */
const onePr = (before: readonly string[], paths: readonly string[] | null) => !paths && before.length === 1 && /^[1-9]\d*$/.test(before[0]!);
/** One new image of one post in the media bucket. */
const oneImage = (before: readonly string[], paths: readonly string[] | null) =>
	!paths && before.length === 1 && before[0]!.startsWith(`${BUCKET}/`) && /^blog\/[a-z0-9][a-z0-9-]*\/[0-9a-f]{12}-[a-z0-9][a-z0-9-]*\.(?:jpg|png|webp)$/.test(before[0]!.slice(BUCKET.length + 1));

/** One of a post's files in one commit, and nothing else of the repo. */
const postInCommit = (before: readonly string[], paths: readonly string[] | null) =>
	!paths && before.length === 1 && /^[0-9a-f]{40,64}:posts\/[a-z0-9][a-z0-9-]*\/(?:post|seed|notes)\.md$/.test(before[0]!);

/**
 * The commands the studio may run, each with every option it may use. An
 * abbreviation (`--forc`) or a bundle (`-fu`) isn't on the list either. Later
 * stories add the commands they need; none may loosen `commit` or `push`.
 */
const RULES: Record<string, Record<string, Rule>> = {
	git: {
		"rev-parse": { flags: ["--verify", "--quiet", "--show-toplevel"], values: ["--git-path"], operands: revisions },
		// With two names, or with -d, symbolic-ref writes.
		"symbolic-ref": { flags: ["--quiet", "--short"], operands: (before, paths) => !paths && before.length === 1 },
		"rev-list": { flags: ["--count", "--not", "--remotes=origin"], operands: revisions },
		"ls-files": { flags: ["--unmerged"], operands: none },
		log: {
			flags: ["--no-merges", "--date-order", "-M", "--name-status", "--no-color", "--walk-reflogs", "--date=iso-strict", "--max-count=50"],
			prefix: "--format=",
			operands: revisions,
		},
		// A diff driver from Adam's own config must not run on the text.
		show: { flags: ["--no-textconv"], needs: ["--no-textconv"], operands: postInCommit },
		status: { flags: ["--porcelain", "--untracked-files=all"], operands: onePost },
		add: { flags: ["-A"], operands: onePost },
		commit: { flags: ["--only"], values: ["-m", "--trailer"], needs: ["--only", "-m", "--trailer"], operands: onePost },
		push: {
			flags: ["-u"],
			operands: (before, paths) => {
				const [remote, refspec = "", ...rest] = before;
				const [from, to] = refspec.split(":");
				return !paths && remote === "origin" && !rest.length && from === to && /^refs\/heads\/blog\/[a-z0-9][a-z0-9-]*$/.test(from!);
			},
		},
	},
	gh: {
		"auth status": { flags: ["--active"], values: ["--hostname"], operands: none },
		"pr list": { flags: [], values: ["--head", "--state", "--limit", "--json"], operands: none },
		"pr create": {
			flags: ["--draft"],
			values: ["--base", "--head", "--title", "--body"],
			needs: ["--draft"],
			operands: none,
		},
		// Never `pr merge`: auto-merge.yml is the only merger (AD-9). `--undo` puts a ready PR back to draft.
		"pr ready": { flags: ["--undo"], operands: onePr },
		"pr view": { flags: [], values: ["--json"], needs: ["--json"], operands: onePr },
	},
	wrangler: {
		whoami: { flags: ["--json"], needs: ["--json"], operands: none },
		"r2 object put": {
			flags: ["--remote"],
			values: ["--file", "--content-type"],
			checks: { "--content-type": /^image\/(?:jpeg|png|webp)$/ },
			needs: ["--file", "--content-type", "--remote"],
			operands: oneImage,
		},
	},
};

/** How many words name a command. */
const wordsOf = (file: string, args: readonly string[]) => (file === "gh" ? 2 : file === "wrangler" && args[0] !== "whoami" ? 3 : 1);

/** Never run, whatever RULES says: these rewrite history (INV-5). */
const REWRITES = /^(?:--amend|--force|--force-with-lease|--force-if-includes|-f|--mirror|--delete|--prune)(?:=|$)/;

/** Why the guard refuses a call, or null when it may run. */
export function refusal(file: string, args: readonly string[]): string | null {
	const words = wordsOf(file, args);
	const command = args.slice(0, words).join(" ");
	const rules = Object.hasOwn(RULES, file) ? RULES[file]! : {};
	const rule = Object.hasOwn(rules, command) ? rules[command] : undefined;
	if (!rule) return `The studio doesn't run ${file} ${command}`;

	const refused = (arg: string) => `The studio doesn't run ${file} ${command} with ${arg}`;
	const seen = new Set<string>();
	const before: string[] = [];
	let paths: string[] | null = null;
	for (let i = words; i < args.length; i++) {
		const arg = args[i]!;
		if (arg === "--") {
			paths = args.slice(i + 1);
			break;
		}
		if (REWRITES.test(arg)) return refused(arg);
		if (rule.values?.includes(arg)) {
			if (i + 1 >= args.length) return refused(`no value for ${arg}`);
			i++;
			if (rule.checks?.[arg]?.test(args[i]!) === false) return refused(`${arg} ${args[i]}`);
		} else if (arg.startsWith("-") && !rule.flags.includes(arg) && !(rule.prefix && arg.startsWith(rule.prefix))) {
			return refused(arg);
		} else if (!arg.startsWith("-")) {
			before.push(arg);
		}
		seen.add(arg);
	}
	const missing = rule.needs?.find((option) => !seen.has(option));
	if (missing) return `The studio doesn't run ${file} ${command} without ${missing}`;
	if (!rule.operands(before, paths)) return refused([...before, ...(paths ? ["--", ...paths] : [])].join(" ") || "no path");
	return null;
}

/** Removes URL credentials and GitHub tokens from a git or gh message (INV-7). */
export const redact = (text: string) =>
	text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, "$1").replace(/\b(?:gh[a-z]_|github_pat_)\w+/g, "[token removed]");

/** Runs one command the guard allows. A refused one throws and never starts. */
export async function guardedRun(root: string, run: Runner, file: "git" | "gh" | "wrangler", args: readonly string[], options: Omit<RunOptions, "cwd"> = {}): Promise<RunResult> {
	const why = refusal(file, args);
	if (why) throw new Error(why);
	// Set here, so Adam's own git config can't change what the parsers read. Reads take no lock.
	const own = file === "git" ? ["--no-optional-locks", "-c", "core.quotePath=false", "-c", "log.showSignature=false"] : [];
	try {
		const out = await run(file, [...own, ...args], { ...options, cwd: root });
		return { ...out, stderr: redact(out.stderr) };
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`${file} isn't installed or isn't on PATH`);
		// execFile puts the whole command line in its message.
		throw new Error(redact(err instanceof Error ? err.message : String(err)));
	}
}

export interface Commit {
	sha: string;
	gitAuthor: string;
	/** The author date, ISO. */
	at: string;
	subject: string;
	/** Trailer values, "" when missing. The last one wins, as in git. */
	author: string;
	agent: string;
	step: string;
	post: string;
	/** The commit before it. Null for the first one. */
	parent: string | null;
	/** Paths the commit touches, from the repo root. `from` is a rename's old path. */
	files: { path: string; from?: string }[];
}

/** Whose text a commit holds. An agent's also names the setting it ran on: "claude/opus · high". */
export type CommitAuthor = { kind: "human" } | { kind: "agent"; agent: AgentId; setting: string };

export interface PostCommit {
	/** Has to be this worktree's post (INV-4). */
	slug: string;
	/** New text by file name, inside `posts/<slug>/`. Files that aren't here stay as they are. */
	files: Record<string, string>;
	author: CommitAuthor;
	step: Step;
	subject: string;
}

export type CommitResult = { sha: string } | { noop: true };
export type PushResult = { ok: true } | { error: PublishError };
export type PrResult = { pr: Pr } | { error: PublishError };
/** The branch's PR as GitHub has it. `closed` is the newest one that was closed without a merge. */
export type PrLookup = { pr: Pr | null; closed: Pick<Pr, "number" | "head"> | null } | { error: PublishError };

/** What GitHub says about a PR's checks: one that failed counts only once none is still running. */
export interface PrChecks {
	merged: boolean;
	running: number;
	total: number;
	/** The failed ones' names. */
	failed: string[];
	/** The PR conflicts with main, so GitHub starts no checks. */
	conflicting: boolean;
}

/** What a reader of posts needs from git. */
export interface GitReader {
	/** Why this folder isn't the top of a git worktree, or null when it is. */
	unavailable(): Promise<string | null>;
	/** The checked-out branch, or null on a detached HEAD. During a rebase, the branch being rebased. */
	currentBranch(): Promise<string | null>;
	/** The commit HEAD is at, or null before the first one. */
	head(): Promise<string | null>;
	/** Every non-merge commit on HEAD, newest first. Empty before the first commit. */
	commits(): Promise<Commit[]>;
	/** The commits on HEAD that no ref of origin has. */
	unpushed(): Promise<Set<string>>;
	/** A post's file, by its path from the root, as a commit has it. Null when it isn't there. */
	show(sha: string, path: string): Promise<string | null>;
}

export interface GitPort extends GitReader {
	/** Read fresh, except `pr`: that's the last lookup's. */
	state(): Promise<GitFacts>;
	/**
	 * Runs `job` when every write before it has ended, and holds the queue
	 * until it ends. Only `commit` from its argument works inside: the port's
	 * own writes wait for the queue.
	 */
	exclusive<T>(job: (commit: (c: PostCommit) => Promise<CommitResult>) => Promise<T>): Promise<T>;
	/** Writes the files and commits the post folder. Never an empty commit. On failure, the files go back to their old text. */
	commit(c: PostCommit): Promise<CommitResult>;
	/** Pushes the blog branch. Never forces. */
	push(): Promise<PushResult>;
	/** Looks up the branch's PR on GitHub. On failure, `state().pr` stays as it was. */
	lookupPr(): Promise<PrLookup>;
	/** True when HEAD has commits that aren't on main or in `pr`, which has merged. */
	hasNewCommits(pr: Pr | null): Promise<boolean>;
	/** True when `tip` has the commit `sha`. Null when this repo doesn't know one of them. */
	contains(tip: string, sha: string): Promise<boolean | null>;
	/** Finds the branch's open PR, or opens a draft one. */
	ensureDraftPr(text: { title: string; body: string }): Promise<PrResult>;
	/** Marks the branch's draft PR ready, which turns auto-merge on. */
	markReady(pr: Pr): Promise<PrResult>;
	/** Puts the branch's ready PR back to draft, so auto-merge can't ship a commit Publish didn't check. */
	markDraft(pr: Pr): Promise<PrResult>;
	/** The commit `origin/main` is at here, or null when this repo has no such ref. Never fetches. */
	mainHead(): Promise<string | null>;
	/** Reads a PR's checks, and whether it merged. */
	prChecks(number: number): Promise<{ checks: PrChecks } | { error: PublishError }>;
}

const RECORD = "\x1e";
const FIELD = "\x1f";
const VALUE = "\x1d";

const trailer = (key: string) => `%(trailers:key=${key},valueonly,unfold,separator=%x1D)`;
const FORMAT = `%x1E${[
	"%H",
	"%an",
	"%aI",
	"%s",
	...["Studio-Author", "Studio-Agent", "Studio-Step", "Studio-Post"].map(trailer),
	"%P",
].join("%x1F")}%x1F`;

const failed = (command: string, out: RunResult) =>
	new Error(`git ${command} exited with code ${out.code}${out.stderr.trim() ? `: ${out.stderr.trim().split("\n")[0]}` : ""}`);

function parseCommit(record: string): Commit {
	const [sha = "", gitAuthor = "", at = "", subject = "", author = "", agent = "", step = "", post = "", parents = "", names = ""] = record.split(FIELD);
	const last = (values: string) => values.split(VALUE).map((v) => v.trim()).filter(Boolean).at(-1) ?? "";
	const files = names.split("\n").flatMap((line) => {
		// "M<tab>path", or "R100<tab>old<tab>new".
		const [status, first, second] = line.split("\t");
		if (!status || !first) return [];
		return [second === undefined ? { path: first } : { path: second, from: first }];
	});
	return { sha, gitAuthor, at, subject, author: last(author).toLowerCase(), agent: last(agent), step: last(step), post: last(post), parent: parents.split(" ")[0] || null, files };
}

const OFFLINE =
	/could(?: not|n't) resolve|network is (?:unreachable|down)|no route to host|failed to connect|could not connect|connection (?:timed out|refused)|operation timed out|error connecting to|no such host/i;

/** The line of a failed command that says why. */
function why(out: RunResult): string {
	const lines = `${out.stderr}\n${redact(out.stdout)}`
		.split(/\r?\n/)
		.map((l) => l.trim().replace(/\s+/g, " "))
		.filter((l) => l && !l.startsWith("hint:"));
	const line = lines.find((l) => l.startsWith("! [")) ?? lines.find((l) => /^(?:fatal|error):/.test(l)) ?? lines[0];
	return line?.replace(/^(?:fatal|error): /, "") ?? `exit code ${out.code}`;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const exists = (file: string) =>
	access(file).then(
		() => true,
		() => false,
	);

async function kindOf(file: string): Promise<"file" | "folder" | "other" | "none"> {
	try {
		const info = await lstat(file);
		return info.isFile() ? "file" : info.isDirectory() ? "folder" : "other";
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") return "none";
		throw err;
	}
}

const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Throws unless every write stays inside `posts/<slug>/` (INV-1). Nothing is written before it. */
async function assertInside(root: string, slug: string, names: readonly string[]) {
	const outside = names.find((name) => !FILE_NAME.test(name));
	if (outside !== undefined) throw new StudioError(400, `The studio only writes files in posts/${slug}/, not "${outside}"`);
	for (const folder of ["posts", `posts/${slug}`]) {
		const kind = await kindOf(path.join(root, folder));
		if (kind === "none") throw new StudioError(404, `No post folder named "${slug}"`);
		if (kind !== "folder") throw new StudioError(409, `${folder} isn't a regular folder, so the studio won't write there`);
	}
	for (const name of new Set([...POST_FILES, ...names])) {
		const kind = await kindOf(path.join(root, "posts", slug, name));
		if (kind !== "file" && kind !== "none") {
			throw new StudioError(409, `posts/${slug}/${name} isn't a regular file, so the studio won't commit it`);
		}
	}
}

/** Why nothing can be committed or pushed here: 409 for git's state, checked before 403 for another branch or post. */
export function assertCanWrite(at: Pick<GitFacts, "unavailable" | "blocked">) {
	if (at.unavailable !== null) throw new StudioError(409, `Can't save · ${NOT_A_WORKTREE}: ${at.unavailable}`, "blocked");
	if (at.blocked) throw new StudioError(409, `Can't save · ${BLOCKED_TEXT[at.blocked]}`, "blocked");
}

/** gh's PR list as one PR: an open one wins, else the newest merged one. */
function pickPr(json: string): { pr: Pr | null; closed: Pick<Pr, "number" | "head"> | null } {
	const rows = JSON.parse(json) as {
		number: number;
		url: string;
		state: string;
		isDraft: boolean;
		isCrossRepository: boolean;
		headRefOid: string;
		mergedAt?: string | null;
	}[];
	// Anyone can open a PR from a fork's branch of the same name: the repo is public.
	const own = rows.filter((r) => !r.isCrossRepository).sort((a, b) => b.number - a.number);
	const row = own.find((r) => r.state === "OPEN") ?? own.find((r) => r.state === "MERGED");
	const gone = own.find((r) => r.state === "CLOSED");
	const closed = gone ? { number: gone.number, head: gone.headRefOid } : null;
	if (!row) return { pr: null, closed };
	const state = row.state === "MERGED" ? "merged" : row.isDraft ? "draft" : "ready";
	return { pr: { number: row.number, url: row.url, state, head: row.headRefOid, ...(state === "merged" && row.mergedAt ? { mergedAt: row.mergedAt } : {}) }, closed };
}

/** gh's own words for a failed command, or that it needs a login: it exits with 4 then. */
function ghError(out: RunResult): PublishError {
	const login = out.code === 4 || /gh auth login/.test(out.stderr);
	return { reason: login ? "gh isn't logged in" : why(out), ...(login ? { login } : {}) };
}

const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"];

/** `gh pr view --json state,mergedAt,mergeable,statusCheckRollup`. A check that ran again counts as its last run. */
export function readChecks(json: string): PrChecks {
	const { state, mergedAt, mergeable, statusCheckRollup } = JSON.parse(json) as {
		state: string;
		mergedAt: string | null;
		mergeable?: string;
		/** Check runs have a name, a status and a conclusion; commit statuses a context and a state. */
		statusCheckRollup: { name?: string; workflowName?: string; status?: string; conclusion?: string; startedAt?: string; context?: string; state?: string }[] | null;
	};
	const latest = new Map<string, { name: string; startedAt: string; result: "running" | "passed" | "failed" }>();
	for (const c of statusCheckRollup ?? []) {
		const name = c.name ?? c.context ?? "a check";
		const key = `${c.workflowName ?? ""}/${name}`;
		const startedAt = c.startedAt ?? "";
		if ((latest.get(key)?.startedAt ?? "") > startedAt) continue;
		const running = c.state === undefined ? c.status !== "COMPLETED" : c.state === "PENDING" || c.state === "EXPECTED";
		latest.set(key, { name, startedAt, result: running ? "running" : PASSED.includes((c.state ?? c.conclusion ?? "").toUpperCase()) ? "passed" : "failed" });
	}
	const all = [...latest.values()];
	return {
		merged: state === "MERGED" || Boolean(mergedAt),
		running: all.filter((c) => c.result === "running").length,
		total: all.length,
		failed: all.filter((c) => c.result === "failed").map((c) => c.name),
		conflicting: mergeable === "CONFLICTING",
	};
}

export function createGitPort(root: string, run: Runner): GitPort {
	const git = (...args: string[]) => guardedRun(root, run, "git", args);
	const gh = (...args: string[]) => guardedRun(root, run, "gh", args);
	/** Paths inside this worktree's own git folder. */
	async function gitPaths<const T extends string>(...names: T[]): Promise<Record<T, string>> {
		const out = await git("rev-parse", ...names.flatMap((name) => ["--git-path", name]));
		if (out.code !== 0) throw failed("rev-parse", out);
		const lines = out.stdout.split("\n");
		return Object.fromEntries(names.map((name, i) => [name, path.resolve(root, lines[i]!)])) as Record<T, string>;
	}

	let tail: Promise<unknown> = Promise.resolve();
	function queue<T>(job: () => Promise<T>): Promise<T> {
		const result = tail.then(job);
		tail = result.catch(() => {});
		return result;
	}

	async function unavailable(): Promise<string | null> {
		let out: RunResult;
		try {
			out = await git("rev-parse", "--show-toplevel");
		} catch (err) {
			return messageOf(err);
		}
		if (out.code !== 0) return why(out);
		const top = out.stdout.replace(/\r?\n$/, "");
		const [here, there] = await Promise.all([realpath(root), realpath(top).catch(() => top)]);
		return here === there ? null : `this folder is inside the worktree ${top}, not at its top`;
	}

	async function currentBranch(): Promise<string | null> {
		const out = await git("symbolic-ref", "--quiet", "--short", "HEAD");
		if (out.code === 0) return out.stdout.trim();
		// --quiet exits 1 with no message when HEAD is detached.
		if (out.code !== 1) throw failed("symbolic-ref", out);
		for (const file of Object.values(await gitPaths("rebase-merge/head-name", "rebase-apply/head-name"))) {
			const name = await readFile(file, "utf8").catch(() => "");
			if (name.startsWith("refs/heads/")) return name.slice("refs/heads/".length).trim();
		}
		return null;
	}

	async function head(): Promise<string | null> {
		const out = await git("rev-parse", "--verify", "--quiet", "HEAD");
		if (out.code === 1) return null;
		if (out.code !== 0) throw failed("rev-parse", out);
		return out.stdout.trim();
	}

	async function mainHead(): Promise<string | null> {
		const out = await git("rev-parse", "--verify", "--quiet", "origin/main");
		if (out.code === 1) return null;
		if (out.code !== 0) throw failed("rev-parse", out);
		return out.stdout.trim();
	}

	async function blockedBy(branch: string | null): Promise<Blocked | null> {
		const at = await gitPaths("rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD");
		if ((await exists(at["rebase-merge"])) || (await exists(at["rebase-apply"]))) return "rebase";
		const unmerged = await git("ls-files", "--unmerged");
		if (unmerged.code !== 0) throw failed("ls-files", unmerged);
		if (unmerged.stdout) return "merge-conflict";
		if (await exists(at.MERGE_HEAD)) return "merge";
		if (await exists(at.CHERRY_PICK_HEAD)) return "cherry-pick";
		if (await exists(at.REVERT_HEAD)) return "revert";
		return branch === null ? "detached" : null;
	}

	/** How many commits `range` has, or null when git doesn't know one of its ends. */
	async function count(range: string): Promise<number | null> {
		const out = await git("rev-list", "--count", range);
		return out.code === 0 ? Number(out.stdout.trim()) : null;
	}
	const sinceMain = async () => (await count("origin/main..HEAD")) ?? (await count("HEAD")) ?? 0;

	async function isDirty(slug: string): Promise<boolean> {
		const out = await git("status", "--porcelain", "--untracked-files=all", "--", `posts/${slug}`);
		if (out.code !== 0) throw failed("status", out);
		return out.stdout.trim() !== "";
	}

	/** When this repo last pushed `branch`, from the reflog of its remote ref. */
	async function lastPush(branch: string): Promise<string | null> {
		const ref = `refs/remotes/origin/${branch}`;
		const out = await git("log", "--walk-reflogs", "--date=iso-strict", "--max-count=50", "--format=%gs%x1f%gd", ref);
		if (out.code !== 0) return null;
		const line = out.stdout.split("\n").find((l) => l.startsWith("update by push"));
		return line ? (/@\{(.+)\}$/.exec(line)?.[1] ?? null) : null;
	}

	/** The branch's PR as last known, and a count of its changes: a slow lookup never replaces a newer answer. */
	let known: { branch: string; pr: Pr | null } | null = null;
	let changes = 0;
	let looking: { branch: string; result: ReturnType<GitPort["lookupPr"]> } | null = null;
	const remember = (branch: string, pr: Pr | null) => {
		known = { branch, pr };
		changes++;
	};

	async function where() {
		const no = await unavailable();
		if (no !== null) return { unavailable: no, blocked: null, branch: null, worktreePost: null };
		const branch = await currentBranch();
		return { unavailable: null, blocked: await blockedBy(branch), branch, worktreePost: worktreePostOf(branch) };
	}

	/** The blog branch, when git and the branch allow a push or a PR. */
	async function blogBranch(): Promise<string> {
		const at = await where();
		assertCanWrite(at);
		if (!at.worktreePost) throw new StudioError(403, `Read-only · on ${at.branch}, not blog/<slug>`);
		return at.branch!;
	}

	async function commitNow(c: PostCommit): Promise<CommitResult> {
		const at = await where();
		assertCanWrite(at);
		if (c.slug !== at.worktreePost) throw new StudioError(403, `This worktree can't write ${c.slug}`);
		const names = Object.keys(c.files);
		await assertInside(root, c.slug, names);
		const folder = `posts/${c.slug}`;
		const fileOf = (name: string) => path.join(root, folder, name);
		const old = new Map<string, string | null>();
		for (const name of names) {
			const file = fileOf(name);
			old.set(name, (await kindOf(file)) === "none" ? null : await readFile(file, "utf8"));
		}

		const step = async (command: string, args: string[]) => {
			const out = await git(command, ...args);
			if (out.code !== 0) throw new Error(why(out));
		};
		try {
			for (const name of names) if (old.get(name) !== c.files[name]) await writeFile(fileOf(name), c.files[name]!);
			await step("add", ["-A", "--", folder]);
			if (!(await isDirty(c.slug))) return { noop: true };
			const trailers = [
				`Studio-Author: ${c.author.kind}`,
				...(c.author.kind === "agent" ? [`Studio-Agent: ${c.author.agent}`, `Studio-Setting: ${c.author.setting}`] : []),
				`Studio-Step: ${c.step}`,
				`Studio-Post: ${c.slug}`,
			];
			// --only keeps what Adam staged elsewhere out of the commit, and staged.
			await step("commit", ["--only", ...trailers.flatMap((t) => ["--trailer", t]), "-m", c.subject, "--", folder]);
		} catch (err) {
			for (const [name, text] of old) {
				await (text === null ? rm(fileOf(name), { force: true }) : writeFile(fileOf(name), text));
			}
			await git("add", "-A", "--", folder).catch(() => {});
			throw new StudioError(500, `Couldn't commit: ${messageOf(err)}`);
		}
		return { sha: (await head())! };
	}

	async function lookup(branch: string): Promise<PrLookup> {
		const before = changes;
		try {
			const fields = "number,url,state,isDraft,isCrossRepository,headRefOid,mergedAt";
			const out = await gh("pr", "list", "--head", branch, "--state", "all", "--limit", "100", "--json", fields);
			if (out.code !== 0) return { error: ghError(out) };
			const { pr, closed } = pickPr(out.stdout.trim() || "[]");
			if (changes === before) remember(branch, pr);
			return { pr: known!.pr, closed };
		} catch (err) {
			return { error: { reason: messageOf(err) } };
		}
	}

	async function lookupPr(): ReturnType<GitPort["lookupPr"]> {
		let branch: string | null;
		try {
			branch = await currentBranch();
		} catch (err) {
			return { error: { reason: messageOf(err) } };
		}
		if (!worktreePostOf(branch)) return { pr: null, closed: null };
		if (looking?.branch !== branch) {
			const mine = { branch: branch!, result: lookup(branch!) };
			looking = mine;
			void mine.result.finally(() => {
				if (looking === mine) looking = null;
			});
		}
		return looking!.result;
	}

	return {
		unavailable,
		currentBranch,
		head,
		async commits() {
			if ((await head()) === null) return [];
			// --date-order keeps children before parents, and otherwise goes by commit
			// date, so the sides of a merge interleave and the first commit is the newest.
			const out = await git("log", "--no-merges", "--date-order", "-M", "--name-status", "--no-color", `--format=${FORMAT}`);
			if (out.code !== 0) throw failed("log", out);
			return out.stdout.split(RECORD).slice(1).map(parseCommit);
		},
		async unpushed() {
			if ((await head()) === null) return new Set();
			const out = await git("rev-list", "HEAD", "--not", "--remotes=origin");
			if (out.code !== 0) throw failed("rev-list", out);
			return new Set(out.stdout.split("\n").filter(Boolean));
		},
		async show(sha, file) {
			const out = await git("show", "--no-textconv", `${sha}:${file}`);
			return out.code === 0 ? out.stdout : null;
		},
		async state() {
			const at = await where();
			const facts: GitFacts = { ...at, head: null, unpushed: 0, dirty: false, lastPush: null, pr: null };
			if (at.unavailable !== null) return facts;
			if (!at.worktreePost || !at.branch) return { ...facts, head: await head() };
			const [now, unpushed, dirty, pushedAt] = await Promise.all([
				head(),
				// Not @{upstream}: `git worktree add` can leave that at origin/main.
				count(`refs/remotes/origin/${at.branch}..refs/heads/${at.branch}`).then((n) => n ?? sinceMain()),
				isDirty(at.worktreePost),
				lastPush(at.branch),
			]);
			return { ...facts, head: now, unpushed, dirty, lastPush: pushedAt, pr: known?.branch === at.branch ? known.pr : null };
		},
		exclusive: (job) => queue(() => job(commitNow)),
		commit: (c) => queue(() => commitNow(c)),
		push: () =>
			queue(async () => {
				try {
					const branch = await blogBranch();
					const out = await git("push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`);
					if (out.code === 0) return { ok: true };
					return { error: { reason: why(out), ...(OFFLINE.test(out.stderr) ? { offline: true } : {}) } };
				} catch (err) {
					return { error: { reason: messageOf(err) } };
				}
			}),
		lookupPr,
		async hasNewCommits(pr) {
			const since = pr?.state === "merged" && pr.head ? await count(`${pr.head}..HEAD`) : null;
			return (since ?? (await sinceMain())) > 0;
		},
		async contains(tip, sha) {
			const missing = await count(`${tip}..${sha}`);
			return missing === null ? null : missing === 0;
		},
		ensureDraftPr: ({ title, body }) =>
			queue(async () => {
				try {
					const branch = await blogBranch();
					// --active: another account's bad token doesn't matter, and would fail this too.
					const auth = await gh("auth", "status", "--active", "--hostname", "github.com");
					if (auth.code !== 0) return { error: { reason: "gh isn't logged in", login: true } };
					const found = await lookup(branch);
					if ("pr" in found && found.pr && found.pr.state !== "merged") return { pr: found.pr };
					const out = await gh("pr", "create", "--draft", "--base", "main", "--head", branch, "--title", title, "--body", body);
					if (out.code !== 0) return { error: { reason: why(out) } };
					const url = /https?:\/\/\S+\/pull\/(\d+)/.exec(out.stdout);
					if (!url) return { error: { reason: "gh pr create printed no PR URL" } };
					const pr: Pr = { number: Number(url[1]), url: url[0], state: "draft", head: (await head()) ?? "" };
					remember(branch, pr);
					return { pr };
				} catch (err) {
					return { error: { reason: messageOf(err) } };
				}
			}),
		markReady: (pr) =>
			queue(async () => {
				try {
					const branch = await blogBranch();
					const out = await gh("pr", "ready", String(pr.number));
					if (out.code !== 0) return { error: ghError(out) };
					const ready: Pr = { ...pr, state: "ready" };
					remember(branch, ready);
					return { pr: ready };
				} catch (err) {
					return { error: { reason: messageOf(err) } };
				}
			}),
		markDraft: (pr) =>
			queue(async () => {
				try {
					const branch = await blogBranch();
					const out = await gh("pr", "ready", String(pr.number), "--undo");
					if (out.code !== 0) return { error: ghError(out) };
					const draft: Pr = { ...pr, state: "draft" };
					remember(branch, draft);
					return { pr: draft };
				} catch (err) {
					return { error: { reason: messageOf(err) } };
				}
			}),
		mainHead,
		async prChecks(number) {
			try {
				const out = await gh("pr", "view", String(number), "--json", "state,mergedAt,mergeable,statusCheckRollup");
				return out.code === 0 ? { checks: readChecks(out.stdout) } : { error: ghError(out) };
			} catch (err) {
				return { error: { reason: messageOf(err) } };
			}
		},
	};
}

const folderOf = (path: string) => /^posts\/([^/]+)\//.exec(path)?.[1];

/** A commit of a post, and what the post's folder was called after it and before it. */
export interface TrailStep {
	commit: Commit;
	folder: string;
	before: string;
}

/**
 * The commits of one post, newest first, out of every commit (AD-5): those
 * that touch its folder or carry `Studio-Post` with its slug. A commit that
 * renamed the folder (/start-writing does, once) continues the walk under the
 * old name, unless that name is still a post of its own.
 */
export function postTrail(slug: string, commits: readonly Commit[], folders: readonly string[]): TrailStep[] {
	let name = slug;
	const trail: TrailStep[] = [];
	for (const c of commits) {
		if (c.post !== name && !c.files.some((f) => folderOf(f.path) === name || (f.from && folderOf(f.from) === name))) continue;
		const old = c.files
			.filter((f) => f.from && folderOf(f.path) === name)
			.map((f) => folderOf(f.from!))
			.find((o) => o && o !== name && !folders.includes(o));
		trail.push({ commit: c, folder: name, before: old ?? name });
		if (old) name = old;
	}
	return trail;
}

export const postHistory = (slug: string, commits: readonly Commit[], folders: readonly string[]) => postTrail(slug, commits, folders).map(({ commit }) => commit);

/** True when the commit changed a file in the post's folder, and doesn't only name the post in a trailer. */
export const touchesPost = ({ commit, folder }: TrailStep) => commit.files.some((f) => folderOf(f.path) === folder || (f.from !== undefined && folderOf(f.from) === folder));
