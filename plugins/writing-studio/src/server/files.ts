// Reads and writes the repo files behind the Writing Studio: digital-garden/,
// blog-drafts/ and .studio/sessions/. Every call reads the disk fresh.
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml } from "yaml";

import type {
	DraftFile,
	GardenEntry,
	SessionFile,
	SessionView,
	Stage,
	Status,
	TurnLine,
} from "./types.ts";

/** Garden slugs, which double as session ids. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const STAGES: readonly Stage[] = ["seed", "growing", "ready", "published"];

/** An error the middleware answers with `status`. */
export class StudioError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export const gardenFile = (root: string, slug: string) =>
	path.join(root, "digital-garden", `${slug}.md`);
const sessionsDir = (root: string) => path.join(root, ".studio", "sessions");
const sessionDir = (root: string, slug: string) => path.join(sessionsDir(root), slug);

const isNotFound = (err: unknown) =>
	(err as NodeJS.ErrnoException | null)?.code === "ENOENT";

/** The status the studio shows. Published stays published. */
export function deriveStatus(stage: Stage, hasSession: boolean): Status {
	if (stage === "published") return "published";
	return hasSession ? "drafting" : stage;
}

/**
 * Splits a Markdown file into its YAML front matter and body. Throws when
 * the file doesn't start with a `---` block or the block isn't a YAML map.
 */
export function parseFrontMatter(text: string): { data: Record<string, unknown>; body: string } {
	const m = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);
	if (!m) throw new Error("No front matter: the file has to start with a --- block");
	const data: unknown = parseYaml(m[1] ?? "");
	if (data === null || typeof data !== "object" || Array.isArray(data)) {
		throw new Error("The front matter isn't a set of fields");
	}
	return { data: data as Record<string, unknown>, body: text.slice(m[0].length) };
}

/** A front matter field as text. Empty fields (YAML null) are undefined. */
function field(data: Record<string, unknown>, key: string): string | undefined {
	const v = data[key];
	if (v === null || v === undefined) return undefined;
	if (typeof v === "string") return v.trim() || undefined;
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	throw new Error(`${key} has to be plain text`);
}

/** The text under a `## <heading>` line, up to the next `#` or `##` heading. */
function section(body: string, heading: string): string | undefined {
	const lines = body.split(/\r?\n/);
	const want = `## ${heading}`.toLowerCase();
	const start = lines.findIndex((l) => l.trim().toLowerCase() === want);
	if (start === -1) return undefined;
	const after = lines.slice(start + 1);
	const end = after.findIndex((l) => /^#{1,2}\s/.test(l));
	return (end === -1 ? after : after.slice(0, end)).join("\n").trim() || undefined;
}

/** Words in Markdown, not counting bare syntax like `##` or `-`. */
const countWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** The .md files in `dir` that are content: not README.md or `_` files. */
async function markdownFiles(dir: string): Promise<string[]> {
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch (err) {
		if (isNotFound(err)) return [];
		throw err;
	}
	return entries
		.filter((e) => e.isFile() && e.name.endsWith(".md"))
		.map((e) => e.name)
		.filter((n) => n !== "README.md" && !n.startsWith("_"))
		.sort();
}

async function sessionSlugs(root: string): Promise<Set<string>> {
	try {
		const entries = await readdir(sessionsDir(root), { withFileTypes: true });
		return new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
	} catch (err) {
		if (isNotFound(err)) return new Set();
		throw err;
	}
}

async function readGardenEntry(
	root: string,
	name: string,
	sessions: Set<string>,
): Promise<GardenEntry> {
	const slug = name.slice(0, -".md".length);
	try {
		if (!SLUG_RE.test(slug)) {
			throw new Error("The file name has to be lowercase letters, numbers and hyphens");
		}
		const { data, body } = parseFrontMatter(await readFile(gardenFile(root, slug), "utf8"));
		const stage = data.stage;
		if (!STAGES.includes(stage as Stage)) {
			throw new Error(
				`stage has to be seed, growing, ready or published, not ${JSON.stringify(stage ?? null)}`,
			);
		}
		return {
			slug,
			stage: stage as Stage,
			status: deriveStatus(stage as Stage, sessions.has(slug)),
			title: field(data, "title"),
			seed: section(body, "Seed") ?? "",
			point: field(data, "point"),
			audience: field(data, "audience"),
			tended: field(data, "tended"),
			words: countWords(body),
		};
	} catch (err) {
		return { slug, error: err instanceof Error ? err.message : String(err) };
	}
}

/** Every idea in digital-garden/. A file that can't be read comes back as `{ slug, error }`. */
export async function listGarden(root: string): Promise<GardenEntry[]> {
	const [names, sessions] = await Promise.all([
		markdownFiles(path.join(root, "digital-garden")),
		sessionSlugs(root),
	]);
	return Promise.all(names.map((n) => readGardenEntry(root, n, sessions)));
}

/** The first drafts in blog-drafts/, newest first. */
export async function listBlogDrafts(root: string): Promise<DraftFile[]> {
	const dir = path.join(root, "blog-drafts");
	const drafts = await Promise.all(
		(await markdownFiles(dir)).map(async (name): Promise<DraftFile> => {
			const slug = name.slice(0, -".md".length);
			const raw = await readFile(path.join(dir, name), "utf8");
			try {
				const { data, body } = parseFrontMatter(raw);
				return {
					slug,
					title: field(data, "title") ?? slug,
					created: field(data, "created"),
					words: countWords(body),
				};
			} catch {
				// A draft without readable front matter still lists, under its file name.
				return { slug, title: slug, words: countWords(raw) };
			}
		}),
	);
	return drafts.sort(
		(a, b) => (b.created ?? "").localeCompare(a.created ?? "") || a.slug.localeCompare(b.slug),
	);
}

/** Writes JSON through a temporary file, so a crash never leaves half a file. */
async function writeJson(file: string, value: unknown) {
	const tmp = `${file}.${process.pid}.tmp`;
	await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
	await rename(tmp, file);
}

/**
 * Starts the session for a garden idea: `.studio/sessions/<slug>/` with
 * session.json, an empty turns.jsonl and an empty current.md.
 * 404 for an unknown idea, 409 if the session exists.
 */
export async function createSession(root: string, slug: string): Promise<SessionView> {
	const names = SLUG_RE.test(slug) ? await markdownFiles(path.join(root, "digital-garden")) : [];
	if (!names.includes(`${slug}.md`)) throw new StudioError(404, `No garden idea named "${slug}"`);

	await mkdir(sessionsDir(root), { recursive: true });
	const dir = sessionDir(root, slug);
	try {
		await mkdir(dir);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "EEXIST") {
			throw new StudioError(409, `A session for "${slug}" already exists`);
		}
		throw err;
	}
	const session: SessionFile = {
		slug,
		source: { garden: slug },
		agents: { drafter: {} },
		createdAt: new Date().toISOString(),
	};
	await Promise.all([
		writeJson(path.join(dir, "session.json"), session),
		writeFile(path.join(dir, "turns.jsonl"), ""),
		writeFile(path.join(dir, "current.md"), ""),
	]);
	return { session, turns: [] };
}

/** The session and every turn so far, or null when the idea has no session. */
export async function readSession(root: string, slug: string): Promise<SessionView | null> {
	if (!SLUG_RE.test(slug)) return null;
	const dir = sessionDir(root, slug);
	let raw: string;
	try {
		raw = await readFile(path.join(dir, "session.json"), "utf8");
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
	const session = JSON.parse(raw) as SessionFile;
	let lines: string;
	try {
		lines = await readFile(path.join(dir, "turns.jsonl"), "utf8");
	} catch (err) {
		if (!isNotFound(err)) throw err;
		lines = "";
	}
	const turns: TurnLine[] = [];
	for (const line of lines.split("\n")) {
		if (!line.trim()) continue;
		try {
			turns.push(JSON.parse(line) as TurnLine);
		} catch {
			// A line cut short by a crash; the turns around it still count.
		}
	}
	return { session, turns };
}

export async function appendTurn(root: string, slug: string, turn: TurnLine) {
	await appendFile(path.join(sessionDir(root, slug), "turns.jsonl"), `${JSON.stringify(turn)}\n`);
}

/**
 * Records the Drafter's Agent SDK session id, so the next turn resumes it.
 * `undefined` clears it, so the next turn starts a fresh SDK session.
 */
export async function saveSdkSessionId(root: string, slug: string, sdkSessionId: string | undefined) {
	const file = path.join(sessionDir(root, slug), "session.json");
	const session = JSON.parse(await readFile(file, "utf8")) as SessionFile;
	const { sdkSessionId: _old, ...drafter } = session.agents?.drafter ?? {};
	session.agents = { ...session.agents, drafter: sdkSessionId ? { ...drafter, sdkSessionId } : drafter };
	await writeJson(file, session);
}
