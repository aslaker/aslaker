// Reads the post folders behind /studio: posts/<slug>/ with post.md, seed.md
// and notes.md. Every call reads the disk fresh; nothing here writes.
import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { POST_STAGES, postSchema, type PostStage } from "../../../../src/lib/posts.ts";
import { cleanField, field, parseFrontMatter } from "../shared/garden.ts";
import {
	POST_FILES,
	readOnlyText,
	stepFromCommits,
	stepFromStage,
	type PostFile,
	type PostFrontMatter,
	type PostRow,
	type PostView,
	type Provenance,
	type ReadOnly,
} from "../shared/post.ts";
import { section, SLUG_RE, StudioError } from "./files.ts";
import { postHistory, type Commit, type GitReader } from "./git.ts";

type FieldError = { field: string; message: string };

const errorCode = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code;

/** The one post this worktree may write: `<slug>` on the branch `blog/<slug>` (AD-2), else null. */
export function worktreePostOf(branch: string | null): string | null {
	const slug = branch?.startsWith("blog/") ? branch.slice("blog/".length) : "";
	return SLUG_RE.test(slug) ? slug : null;
}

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
	files: Partial<Record<PostFile, string>>;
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

function provenanceOf(first: Commit | undefined): Provenance | null {
	if (!first) return null;
	if (first.author === "agent") return { kind: "agent", author: first.agent, at: first.at };
	return { kind: first.author === "human" ? "human" : "outside", author: first.gitAuthor, at: first.at };
}

interface GitFacts {
	branch: string | null;
	commits: Commit[];
	folders: string[];
}

async function readView(root: string, slug: string, { branch, commits, folders }: GitFacts): Promise<PostView> {
	const folder = await readFolder(root, slug);
	const { frontMatterError: parseError, ...content } = parseFolder(slug, folder);
	// With nothing else wrong, a file beside the main one that doesn't read is the row's error.
	const unreadable = POST_FILES.find((name) => folder.unreadable[name] !== undefined);
	const frontMatterError = parseError ?? (unreadable && { field: unreadable, message: folder.unreadable[unreadable]! });
	const history = postHistory(slug, commits, folders);
	const updatedAt = history[0]?.at ?? (folder.modified === null ? null : new Date(folder.modified).toISOString());
	return {
		slug,
		...content,
		step: stepFromCommits(history) ?? stepFromStage(content.stage),
		provenance: provenanceOf(history.at(-1)),
		updatedAt,
		readOnly: readOnlyOf(slug, branch),
		...(frontMatterError ? { frontMatterError } : {}),
		files: folder.files,
		contentHash: createHash("sha256")
			.update(JSON.stringify(POST_FILES.map((name) => folder.files[name] ?? null)))
			.digest("hex"),
	};
}

async function gitFacts(folders: string[], git: GitReader): Promise<GitFacts> {
	const [branch, commits] = await Promise.all([git.currentBranch(), git.commits()]);
	return { branch, commits, folders };
}

/** Every folder in posts/: this worktree's post first, then the newest. */
export async function listPosts(root: string, git: GitReader): Promise<PostRow[]> {
	const folders = await postFolders(root);
	const facts = await gitFacts(folders, git);
	const rows = await Promise.all(
		folders.map(async (slug): Promise<PostRow> => {
			const { files: _files, file: _file, frontMatter: _data, body: _body, contentHash: _hash, ...row } = await readView(root, slug, facts);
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
	return readView(root, slug, await gitFacts(folders, git));
}
