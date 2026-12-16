// Reads and writes the repo files behind the Writing Studio: digital-garden/,
// blog-drafts/ and .studio/sessions/. Every call reads the disk fresh.
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import { versionsOf } from "../shared/draft.ts";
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

/**
 * The status the studio shows. Published stays published; a handed-off
 * session is "in EmDash"; any other session, readable or not, is drafting.
 */
export function deriveStatus(stage: Stage, session: Pick<SessionFile, "handoff"> | null | undefined): Status {
	if (stage === "published") return "published";
	if (!session) return stage;
	return session.handoff ? "in EmDash" : "drafting";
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

/**
 * Every session folder's session.json, by slug. A folder whose session.json
 * won't read still counts as a session (with no hand-off), so its idea
 * shows as drafting.
 */
async function sessionFiles(root: string): Promise<Map<string, Partial<SessionFile>>> {
	let entries;
	try {
		entries = await readdir(sessionsDir(root), { withFileTypes: true });
	} catch (err) {
		if (isNotFound(err)) return new Map();
		throw err;
	}
	const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
	const files = await Promise.all(
		dirs.map(async (slug): Promise<[string, Partial<SessionFile>]> => {
			try {
				const data: unknown = JSON.parse(await readFile(path.join(sessionDir(root, slug), "session.json"), "utf8"));
				return [slug, data && typeof data === "object" ? (data as Partial<SessionFile>) : {}];
			} catch {
				return [slug, {}];
			}
		}),
	);
	return new Map(files);
}

async function readGardenEntry(
	root: string,
	name: string,
	sessions: Map<string, Partial<SessionFile>>,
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
			status: deriveStatus(stage as Stage, sessions.get(slug)),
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
		sessionFiles(root),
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

/** The garden idea's title from its front matter, read fresh. 404 when the idea is missing. */
export async function gardenTitle(root: string, slug: string): Promise<string | undefined> {
	let text: string;
	try {
		text = await readFile(gardenFile(root, slug), "utf8");
	} catch (err) {
		if (isNotFound(err)) throw new StudioError(404, `No garden idea named "${slug}"`);
		throw err;
	}
	return field(parseFrontMatter(text).data, "title");
}

/** Writes a file through a temporary one, so a crash never leaves half a file. */
async function writeAtomic(file: string, text: string) {
	const tmp = `${file}.${process.pid}.tmp`;
	await writeFile(tmp, text);
	await rename(tmp, file);
}

const writeJson = (file: string, value: unknown) => writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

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
		agents: {},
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

/** Appends one line. O_APPEND keeps lines whole when several agents end at once. */
export async function appendTurn(root: string, slug: string, turn: TurnLine) {
	await appendFile(path.join(sessionDir(root, slug), "turns.jsonl"), `${JSON.stringify(turn)}\n`);
}

/** The tail of each session's chain of session.json updates, by file. */
const updates = new Map<string, Promise<unknown>>();

/**
 * Reads session.json, applies `fn` and writes the result. Calls for the same
 * session run one after another, so concurrent updates (a pin while the
 * panel saves its SDK session ids, say) never lose each other's changes.
 * 404 when the idea has no session.
 */
export function updateSession(
	root: string,
	slug: string,
	fn: (session: SessionFile) => SessionFile | Promise<SessionFile>,
): Promise<SessionFile> {
	const file = path.join(sessionDir(root, slug), "session.json");
	const run = async () => {
		let raw: string;
		try {
			raw = await readFile(file, "utf8");
		} catch (err) {
			if (isNotFound(err)) throw new StudioError(404, `"${slug}" has no session`);
			throw err;
		}
		const next = await fn(JSON.parse(raw) as SessionFile);
		await writeJson(file, next);
		return next;
	};
	const result = (updates.get(file) ?? Promise.resolve()).then(run, run);
	const tail = result.catch(() => {});
	updates.set(file, tail);
	void tail.then(() => {
		if (updates.get(file) === tail) updates.delete(file);
	});
	return result;
}

/**
 * Pins a Drafter version: writes its text to current.md and records it in
 * session.json. 404 for no session or an unknown version, 409 once handed off.
 */
export async function pinVersion(root: string, slug: string, version: number): Promise<SessionView> {
	const view = await readSession(root, slug);
	if (!view) throw new StudioError(404, `"${slug}" has no session`);
	if (view.session.handoff) throw new StudioError(409, "This idea is in EmDash. The session is a read-only record.");
	const pinned = versionsOf(view.turns).find((v) => v.version === version);
	if (!pinned) throw new StudioError(404, `There's no v${version} to pin`);

	const session = await updateSession(root, slug, async (s) => {
		// Checked again inside the chain: a hand-off may have locked it since.
		if (s.handoff) throw new StudioError(409, "This idea is in EmDash. The session is a read-only record.");
		await writeAtomic(path.join(sessionDir(root, slug), "current.md"), `${pinned.text.trim()}\n`);
		return { ...s, pinned: version };
	});
	return { session, turns: view.turns };
}

/**
 * The blog-drafts/ file name for a title, the slug the post will publish
 * under: "The patterns didn't change." → "the-patterns-didnt-change".
 * Empty when the title has no letters or digits.
 */
export function firstDraftSlug(title: string): string {
	return title
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** Today in local time as YYYY-MM-DD. */
const localDate = (d: Date) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Writes blog-drafts/<slug>.md, the untouched first draft the learning loop
 * compares the published post with. Exclusive create: a file that's already
 * there is never rewritten ("kept").
 */
export async function writeFirstDraft(
	root: string,
	draft: { slug: string; title: string; garden: string; text: string; now?: Date },
): Promise<"written" | "kept"> {
	const front = stringifyYaml({
		title: draft.title,
		created: localDate(draft.now ?? new Date()),
		source: "writing-studio",
		garden: draft.garden,
	});
	const dir = path.join(root, "blog-drafts");
	await mkdir(dir, { recursive: true });
	try {
		await writeFile(path.join(dir, `${draft.slug}.md`), `---\n${front}---\n\n${draft.text.trim()}\n`, { flag: "wx" });
		return "written";
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "EEXIST") return "kept";
		throw err;
	}
}

/**
 * A YAML scalar for `value`: plain when YAML reads it back as the same
 * string, else double-quoted (so `007`, `null` or `1e3` stay strings).
 */
const yamlScalar = (value: string) =>
	/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) && parseYaml(value) === value ? value : JSON.stringify(value);

/**
 * Sets a top-level front matter field, leaving every other byte alone. An
 * existing `key:` line (and any indented lines under it) is replaced; a
 * missing one is added just before the closing `---`.
 */
export function setFrontMatterField(text: string, key: string, value: string): string {
	const open = /^\uFEFF?---(\r?\n)/.exec(text);
	if (!open) throw new Error("No front matter: the file has to start with a --- block");
	const eol = open[1]!;
	const line = `${key}: ${yamlScalar(value)}${eol}`;
	const keyLine = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*:`);

	let pos = open[0].length;
	let keyStart = -1;
	let keyEnd = -1;
	while (pos <= text.length) {
		const nl = text.indexOf("\n", pos);
		const end = nl === -1 ? text.length : nl + 1;
		const content = text.slice(pos, nl === -1 ? text.length : nl).replace(/\r$/, "");
		if (/^---[ \t]*$/.test(content)) {
			if (keyStart === -1) return text.slice(0, pos) + line + text.slice(pos);
			return text.slice(0, keyStart) + line + text.slice(keyEnd === -1 ? pos : keyEnd);
		}
		if (keyStart !== -1 && keyEnd === -1 && !/^[ \t]/.test(content)) keyEnd = pos;
		if (keyStart === -1 && keyLine.test(content)) keyStart = pos;
		if (nl === -1) break;
		pos = end;
	}
	throw new Error("The front matter has no closing ---");
}

/**
 * Records the EmDash post's slug in the garden file's `post` field. The
 * stage and every other byte stay as they are.
 */
export async function linkGardenPost(root: string, gardenSlug: string, postSlug: string) {
	const file = gardenFile(root, gardenSlug);
	const next = setFrontMatterField(await readFile(file, "utf8"), "post", postSlug);
	if (field(parseFrontMatter(next).data, "post") !== postSlug) {
		throw new Error(`Couldn't set post in digital-garden/${gardenSlug}.md`);
	}
	await writeAtomic(file, next);
}

/**
 * A variable from the repo's .dev.vars, read fresh, or undefined when the
 * file or the variable is missing or empty. Never log what this returns.
 */
export async function readDevVar(root: string, name: string): Promise<string | undefined> {
	let text: string;
	try {
		text = await readFile(path.join(root, ".dev.vars"), "utf8");
	} catch (err) {
		if (isNotFound(err)) return undefined;
		throw err;
	}
	let value: string | undefined;
	for (const raw of text.split(/\r?\n/)) {
		const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
		if (!m || m[1] !== name) continue;
		let v = m[2]!;
		// A quoted value, with or without a trailing comment.
		const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(v);
		if (quoted) v = quoted[2]!;
		else v = v.replace(/\s+#.*$/, "");
		value = v.trim() || undefined;
	}
	return value;
}
