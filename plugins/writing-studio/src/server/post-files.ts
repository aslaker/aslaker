// Reads the post folders behind /studio: posts/<slug>/ with post.md, seed.md
// and notes.md, and the local state about them in .studio/ (AD-11). Every call
// reads the disk fresh; nothing here writes.
import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { POST_STAGES, postSchema, type PostStage } from "../../../../src/lib/posts.ts";
import { versionsInGit, type PostVersion } from "../shared/draft.ts";
import { markYourEdits, type HistoryRow, type Version, type VersionPair } from "../shared/history.ts";
import { cleanField, field, parseFrontMatter, splitFile } from "../shared/front-matter.ts";
import {
	isStep,
	POST_FILES,
	readOnlyText,
	stepFromCommits,
	stepFromStage,
	type BufferFile,
	type PostFile,
	type PostFiles,
	type PostFrontMatter,
	type PostRow,
	type PostView,
	type Provenance,
	type ReadOnly,
	type Step,
} from "../shared/post.ts";
import { section, SLUG_RE, StudioError } from "./files.ts";
import { postHistory, postTrail, touchesPost, worktreePostOf, type Commit, type GitReader, type TrailStep } from "./git.ts";

export { worktreePostOf };

type FieldError = { field: string; message: string };

const errorCode = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code;

export function readOnlyOf(slug: string, branch: string | null): false | ReadOnly {
	const worktreePost = worktreePostOf(branch);
	if (branch === null || worktreePost === null) return { reason: "not-blog-branch", branch };
	return worktreePost === slug ? false : { reason: "wrong-post", worktreePost, branch };
}

/** The slug guard (INV-4) for every route that writes: throws 403 unless `slug` is this worktree's post. */
export function assertWritable(slug: string, branch: string | null) {
	const readOnly = readOnlyOf(slug, branch);
	if (readOnly) throw new StudioError(403, readOnlyText(readOnly));
}

export const bufferPath = (root: string, slug: string) => path.join(root, ".studio", "buffer", `${slug}.json`);
export const stepPath = (root: string, slug: string) => path.join(root, ".studio", "step", `${slug}.json`);

/** `.studio/step/<slug>.json`: a step change that had nothing to commit (AD-5). */
export interface StepFile {
	step: Step;
	at: string;
	/** HEAD when the step changed. The file counts only while HEAD is still there. */
	headSha: string | null;
}

/** A JSON object from .studio/. Null when it's missing or doesn't read: local state never breaks a post. */
export async function readLocal(file: string): Promise<Record<string, unknown> | null> {
	try {
		const data: unknown = JSON.parse(await readFile(file, "utf8"));
		return data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** The unsaved edits in .studio/buffer/, or null. An unreadable buffer counts as none, and stays on disk. */
export async function readBuffer(root: string, slug: string): Promise<BufferFile | null> {
	if (!SLUG_RE.test(slug)) return null;
	const data = await readLocal(bufferPath(root, slug));
	if (!data || typeof data.base !== "string" || typeof data.savedAt !== "string") return null;
	const files = data.files;
	if (files === null || typeof files !== "object" || Array.isArray(files)) return null;
	const valid = Object.entries(files).every(([name, text]) => (POST_FILES as readonly string[]).includes(name) && typeof text === "string");
	return valid ? { base: data.base, files: files as PostFiles, savedAt: data.savedAt } : null;
}

/** The step a change without a commit left behind, unless HEAD has moved since (REQ-09.2). */
async function waitingStep(root: string, slug: string, head: string | null): Promise<Step | null> {
	if (!SLUG_RE.test(slug)) return null;
	const data = await readLocal(stepPath(root, slug));
	return data && typeof data.step === "string" && isStep(data.step) && data.headSha === head ? data.step : null;
}

/** sha256 of a post's three files. */
export const hashOf = (files: PostFiles) =>
	createHash("sha256")
		.update(JSON.stringify(POST_FILES.map((name) => files[name] ?? null)))
		.digest("hex");

/** Every folder name in posts/. */
async function postFolders(root: string): Promise<string[]> {
	try {
		const entries = await readdir(path.join(root, "posts"), { withFileTypes: true });
		return entries.filter((e) => e.isDirectory()).map((e) => e.name);
	} catch (err) {
		const code = errorCode(err);
		throw new StudioError(500, code === "ENOENT" ? "posts/ doesn't exist" : `Can't read posts/ (${code ?? "unknown error"})`);
	}
}

interface Folder {
	files: PostFiles;
	/** Files that exist but don't read. */
	unreadable: Partial<Record<PostFile, string>>;
	/** The newest file's modified time, in ms. */
	modified: number | null;
}

async function readFolder(root: string, slug: string): Promise<Folder> {
	const folder: Folder = { files: {}, unreadable: {}, modified: null };
	await Promise.all(
		POST_FILES.map(async (name) => {
			const file = path.join(root, "posts", slug, name);
			try {
				const info = await lstat(file);
				// A symlink could point at .dev.vars, and this text goes to the browser (INV-7).
				if (!info.isFile()) {
					folder.unreadable[name] = "isn't a regular file";
					return;
				}
				folder.files[name] = await readFile(file, "utf8");
				folder.modified = Math.max(folder.modified ?? 0, info.mtimeMs);
			} catch (err) {
				if (errorCode(err) !== "ENOENT") folder.unreadable[name] = `can't be read (${errorCode(err) ?? "unknown error"})`;
			}
		}),
	);
	return folder;
}

const isStage = (value: unknown): value is PostStage => (POST_STAGES as readonly unknown[]).includes(value);

const REQUIRED = ["title", "stage", "publishedAt"];

/** What's wrong with one front matter value, short enough to follow "<field>: ". */
function problem(name: string, value: unknown, fallback: string): FieldError {
	if (value === undefined || value === null || value === "") {
		return { field: name, message: REQUIRED.includes(name) ? "missing" : "empty. Fill it in or delete the line" };
	}
	if (name === "stage") return { field: name, message: `${typeof value === "string" ? `'${value}'` : JSON.stringify(value)} isn't a stage` };
	return { field: name, message: fallback };
}

/** A text field, or null when it's empty or isn't text. */
function textField(data: Record<string, unknown>, key: string): string | null {
	try {
		return field(data, key) ?? null;
	} catch {
		return null;
	}
}

type Content = Pick<PostView, "file" | "title" | "seed" | "stage" | "frontMatter" | "body" | "frontMatterError">;

function parseFolder(slug: string, { files, unreadable }: Folder): Content {
	const content: Content = { file: null, title: null, seed: null, stage: null, frontMatter: null, body: "" };
	const fail = (error: FieldError) => {
		content.frontMatterError ??= error;
	};
	if (!SLUG_RE.test(slug)) fail({ field: "folder name", message: "use lowercase letters, digits and hyphens" });

	if (files["seed.md"] !== undefined) {
		try {
			// The first paragraph under "## Seed".
			const seed = section(parseFrontMatter(files["seed.md"]).body, "Seed")?.split(/\r?\n[ \t]*\r?\n/)[0];
			content.seed = seed ? cleanField(seed) : null;
		} catch {
			// Reported below when seed.md is the file that counts.
		}
	}

	const has = (name: PostFile) => files[name] !== undefined || unreadable[name] !== undefined;
	const file = has("post.md") ? "post.md" : has("seed.md") ? "seed.md" : null;
	content.file = file;
	if (!file) {
		fail({ field: "folder", message: "no post.md or seed.md" });
		return content;
	}
	const text = files[file];
	if (text === undefined) {
		fail({ field: file, message: unreadable[file]! });
		return content;
	}

	let data: Record<string, unknown>;
	try {
		const parsed = parseFrontMatter(text);
		data = parsed.data;
		content.body = parsed.body;
	} catch (err) {
		// yaml's message goes on to quote the line; its first line says what and where.
		const message = (err instanceof Error ? err.message : String(err)).split("\n")[0]!;
		fail({ field: "front matter", message: message.replace(/^No front matter: /, "").replace(/:$/, "") });
		return content;
	}
	content.title = textField(data, "title");
	content.stage = isStage(data.stage) ? data.stage : null;

	if (file === "seed.md") {
		if (!content.stage) fail(problem("stage", data.stage, ""));
		return content;
	}
	const result = postSchema.safeParse(data);
	if (result.success) {
		// Sent as JSON, which turns its dates into text.
		content.frontMatter = result.data as unknown as PostFrontMatter;
	} else {
		const issue = result.error.issues[0]!;
		const name = String(issue.path[0] ?? "front matter");
		fail(problem(name, data[name], issue.message));
	}
	return content;
}

/** The stage a version's own files give the post, or null. */
export const stageOf = (slug: string, files: PostFiles): PostStage | null => parseFolder(slug, { files, unreadable: {}, modified: null }).stage;

function provenanceOf(first: Commit | undefined): Provenance | null {
	if (!first) return null;
	if (first.author === "agent") return { kind: "agent", author: first.agent, at: first.at };
	return { kind: first.author === "human" ? "human" : "outside", author: first.gitAuthor, at: first.at };
}

interface Repo {
	/** False outside a git worktree: posts still read, with no branch and no history (REQ-25). */
	git: boolean;
	branch: string | null;
	head: string | null;
	commits: Commit[];
	folders: string[];
}

/** The hash of one post on disk now. */
export const diskHash = async (root: string, slug: string) => hashOf((await readFolder(root, slug)).files);

async function readView(root: string, slug: string, { git, branch, head, commits, folders }: Repo): Promise<PostView> {
	const [folder, saved] = await Promise.all([readFolder(root, slug), readBuffer(root, slug)]);
	const buffer = saved && Object.entries(saved.files).some(([name, text]) => folder.files[name as PostFile] !== text) ? saved : null;
	const { frontMatterError: parseError, ...content } = parseFolder(slug, folder);
	// With nothing else wrong, a file beside the main one that doesn't read is the row's error.
	const unreadable = POST_FILES.find((name) => folder.unreadable[name] !== undefined);
	const frontMatterError = parseError ?? (unreadable && { field: unreadable, message: folder.unreadable[unreadable]! });
	const history = postHistory(slug, commits, folders);
	const updatedAt = history[0]?.at ?? (folder.modified === null ? null : new Date(folder.modified).toISOString());
	return {
		slug,
		...content,
		step: (await waitingStep(root, slug, head)) ?? stepFromCommits(history) ?? stepFromStage(content.stage),
		provenance: provenanceOf(history.at(-1)),
		updatedAt,
		readOnly: git ? readOnlyOf(slug, branch) : { reason: "no-git", branch: null },
		...(frontMatterError ? { frontMatterError } : {}),
		files: folder.files,
		contentHash: hashOf(folder.files),
		versions: versionsInGit(history),
		...(buffer ? { buffer } : {}),
	};
}

async function readRepo(folders: string[], git: GitReader): Promise<Repo> {
	if ((await git.unavailable()) !== null) return { git: false, branch: null, head: null, commits: [], folders };
	const [branch, head, commits] = await Promise.all([git.currentBranch(), git.head(), git.commits()]);
	return { git: true, branch, head, commits, folders };
}

/** Every folder in posts/: this worktree's post first, then the newest. */
export async function listPosts(root: string, git: GitReader): Promise<PostRow[]> {
	const folders = await postFolders(root);
	const repo = await readRepo(folders, git);
	const rows = await Promise.all(
		folders.map(async (slug): Promise<PostRow> => {
			const { files: _files, file: _file, frontMatter: _data, body: _body, contentHash: _hash, versions: _versions, buffer: _buffer, ...row } = await readView(root, slug, repo);
			return row;
		}),
	);
	const time = (row: PostRow) => (row.updatedAt ? Date.parse(row.updatedAt) : 0);
	return rows.sort(
		(a, b) => Number(Boolean(a.readOnly)) - Number(Boolean(b.readOnly)) || time(b) - time(a) || a.slug.localeCompare(b.slug),
	);
}

/** One post. 404 unless `slug` is a folder in posts/, which also stops path traversal. */
export async function readPost(root: string, slug: string, git: GitReader): Promise<PostView> {
	const folders = await postFolders(root);
	if (!folders.includes(slug)) throw new StudioError(404, `No post folder named "${slug}"`);
	return readView(root, slug, await readRepo(folders, git));
}

/** The body of one Drafter version (REQ-42). Its commit may have it under the folder's old name. */
export async function readVersion(root: string, slug: string, n: number, git: GitReader): Promise<{ version: PostVersion; text: string }> {
	const folders = await postFolders(root);
	if (!folders.includes(slug)) throw new StudioError(404, `No post folder named "${slug}"`);
	const { commits } = await readRepo(folders, git);
	const history = postHistory(slug, commits, folders);
	const version = versionsInGit(history).find((v) => v.n === n);
	const file = history.find((c) => c.sha === version?.sha)?.files.find((f) => /^posts\/[^/]+\/post\.md$/.test(f.path));
	const text = version && file ? await git.show(version.sha, file.path) : null;
	if (!version || text === null) throw new StudioError(404, `${slug} has no draft v${n}`);
	return { version, text: splitFile(text).text };
}

/** The post's newest commit, or null. */
export async function newestCommit(root: string, slug: string, git: GitReader): Promise<Commit | null> {
	const folders = await postFolders(root);
	return postHistory(slug, (await readRepo(folders, git)).commits, folders)[0] ?? null;
}

/** The posts the site would show from this worktree. */
export async function publishedSlugs(root: string): Promise<Set<string>> {
	const folders = await postFolders(root);
	const published = await Promise.all(folders.map(async (slug) => parseFolder(slug, await readFolder(root, slug)).frontMatter?.stage === "published"));
	return new Set(folders.filter((_, i) => published[i]));
}

/** The commits that touch the post, newest first, each with the folder's name at that time. */
async function readTrail(root: string, slug: string, git: GitReader): Promise<TrailStep[]> {
	const folders = await postFolders(root);
	if (!folders.includes(slug)) throw new StudioError(404, `No post folder named "${slug}"`);
	const { commits } = await readRepo(folders, git);
	return postTrail(slug, commits, folders).filter(touchesPost);
}

/** The post's History (REQ-55). */
export async function readHistory(root: string, slug: string, git: GitReader): Promise<HistoryRow[]> {
	const trail = await readTrail(root, slug, git);
	if (!trail.length) return [];
	const unpushed = await git.unpushed();
	return markYourEdits(
		trail.map(({ commit: c }) => ({
			sha: c.sha,
			at: c.at,
			by: c.author === "agent" ? { kind: "agent", author: c.agent } : { kind: c.author === "human" ? "human" : "outside", author: c.gitAuthor },
			step: stepFromCommits([c]),
			subject: c.subject,
			pushed: !unpushed.has(c.sha),
		})),
	);
}

async function filesAt(sha: string | null, folder: string, git: GitReader): Promise<Version> {
	const texts = await Promise.all(POST_FILES.map(async (name) => [name, sha === null ? null : await git.show(sha, `posts/${folder}/${name}`)] as const));
	return { sha, files: Object.fromEntries(texts.filter(([, text]) => text !== null)) as PostFiles };
}

const stepOf = (trail: readonly TrailStep[], slug: string, sha: string): number => {
	const at = trail.findIndex(({ commit }) => commit.sha === sha);
	if (at === -1) throw new StudioError(404, `${sha.slice(0, 7)} isn't a commit of ${slug}`);
	return at;
};

/** Two versions of a post, the older one first whichever was asked for first (REQ-58). Without `a`: what commit `b` changed (REQ-57). */
export async function readVersions(root: string, slug: string, { a, b }: { a?: string; b: string }, git: GitReader): Promise<VersionPair> {
	const trail = await readTrail(root, slug, git);
	const picked = stepOf(trail, slug, b);
	if (a === undefined) {
		const { commit, folder, before } = trail[picked]!;
		return { a: await filesAt(commit.parent, before, git), b: await filesAt(commit.sha, folder, git) };
	}
	const [newer, older] = [picked, stepOf(trail, slug, a)].sort((x, y) => x - y).map((i) => trail[i]!);
	return { a: await filesAt(older!.commit.sha, older!.folder, git), b: await filesAt(newer!.commit.sha, newer!.folder, git) };
}

/** The post's files as one of its commits has them. */
export async function readCommit(root: string, slug: string, sha: string, git: GitReader): Promise<PostFiles> {
	const trail = await readTrail(root, slug, git);
	const { commit, folder } = trail[stepOf(trail, slug, sha)]!;
	return (await filesAt(commit.sha, folder, git)).files;
}
