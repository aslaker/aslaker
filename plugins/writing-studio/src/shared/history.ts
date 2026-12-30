// A post's History as the page and its server both see it: the rows, the
// "your edit" marker, the filters, and the diffs of two versions.
import { diffArrays, diffWordsWithSpace, structuredPatch } from "diff";

import { parseFrontMatter, splitFile } from "./front-matter.ts";
import { agentName, POST_FILES, type PostFile, type PostFiles, type Provenance, type Step } from "./post.ts";

export interface HistoryRow {
	sha: string;
	/** ISO date. */
	at: string;
	/** `author` is the `Studio-Agent` for an agent, else the git author. */
	by: Pick<Provenance, "kind" | "author">;
	/** Null without a `Studio-Step`. */
	step: Step | null;
	subject: string;
	/** On GitHub: a ref of origin has it. */
	pushed: boolean;
	/** Adam's edit right after an agent's commit (REQ-56). */
	yourEdit: boolean;
}

/** "Skeptic", "You" or "Outside studio · Jane". */
export function authorText({ kind, author }: HistoryRow["by"]): string {
	if (kind === "agent") return agentName(author);
	return kind === "human" ? "You" : `Outside studio · ${author}`;
}

/** Marks each human commit whose next older one is an agent's, as `npm run trailer-report` counts them. Takes the whole list, newest first. */
export const markYourEdits = (rows: readonly Omit<HistoryRow, "yourEdit">[]): HistoryRow[] =>
	rows.map((row, i) => ({ ...row, yourEdit: row.by.kind === "human" && rows[i + 1]?.by.kind === "agent" }));

export const HISTORY_FILTERS = ["All", "Agent", "Human"] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

/** Human: Adam's in the studio, and everyone's outside it. */
export const filterRows = (rows: readonly HistoryRow[], filter: HistoryFilter) =>
	rows.filter(({ by }) => filter === "All" || (by.kind === "agent") === (filter === "Agent"));

/** A version: the post's files as one commit has them. */
export interface Version {
	/** Null: the parent of the first commit. */
	sha: string | null;
	files: PostFiles;
}
/** `GET /diff`: `a` is the older side. */
export interface VersionPair {
	a: Version;
	b: Version;
}

// --- Diffs -------------------------------------------------------------------

export type Op = "same" | "del" | "ins";
export interface Part {
	op: Op;
	text: string;
}

const lf = (text: string) => text.replace(/\r\n?/g, "\n");

/** The words that changed from `a` to `b`. Changes with only blanks between them are one: a rewritten line reads as the old one, then the new one. */
export function wordDiff(a: string, b: string): Part[] {
	const parts: Part[] = [];
	let [del, ins, blank] = ["", "", ""];
	const flush = () => {
		if (del) parts.push({ op: "del", text: del });
		if (ins) parts.push({ op: "ins", text: ins });
		if (blank) parts.push({ op: "same", text: blank });
		del = ins = blank = "";
	};
	for (const { added, removed, value } of diffWordsWithSpace(a, b)) {
		if (added || removed) {
			del += blank + (removed ? value : "");
			ins += blank + (added ? value : "");
			blank = "";
		} else if ((del || ins) && !value.trim()) blank += value;
		else {
			flush();
			parts.push({ op: "same", text: value });
		}
	}
	flush();
	return parts;
}

/** A changed paragraph, or a run of unchanged ones. */
export type ProseBlock = { unchanged: number } | { parts: Part[] };

const paragraphs = (text: string) => lf(text).split(/\n(?:[ \t]*\n)+/).map((p) => p.replace(/^\n+|\s+$/g, "")).filter(Boolean);

/** How much of the words two paragraphs share, from 0 to 1. */
function likeness(a: string, b: string): number {
	const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const [one, two] = [words(a), words(b)];
	const left = new Map<string, number>();
	for (const w of one) left.set(w, (left.get(w) ?? 0) + 1);
	let shared = 0;
	for (const w of two) {
		const n = left.get(w) ?? 0;
		if (n <= 0) continue;
		shared++;
		left.set(w, n - 1);
	}
	return one.length + two.length ? (2 * shared) / (one.length + two.length) : 0;
}

const ALIKE = 0.3;

/** Pairs the paragraphs that were rewritten, in order, so that the pairs are as alike as can be. The rest was removed or added. */
function pairUp(removed: string[], added: string[]): [string | null, string | null][] {
	// One for one is a rewrite, however much of it changed.
	if (removed.length === 1 && added.length === 1) return [[removed[0]!, added[0]!]];
	const like = removed.map((a) => added.map((b) => likeness(a, b)));
	const best = Array.from({ length: removed.length + 1 }, () => new Array<number>(added.length + 1).fill(0));
	const paired = (i: number, j: number) => (like[i]![j]! >= ALIKE ? like[i]![j]! + best[i + 1]![j + 1]! : -1);
	for (let i = removed.length - 1; i >= 0; i--) {
		for (let j = added.length - 1; j >= 0; j--) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, paired(i, j));
	}
	const pairs: [string | null, string | null][] = [];
	let [i, j] = [0, 0];
	while (i < removed.length || j < added.length) {
		if (i < removed.length && j < added.length && paired(i, j) === best[i]![j]) pairs.push([removed[i++]!, added[j++]!]);
		else if (i < removed.length && (j === added.length || best[i + 1]![j] === best[i]![j])) pairs.push([removed[i++]!, null]);
		else pairs.push([null, added[j++]!]);
	}
	return pairs;
}

/** Two texts by paragraph, with the changed words marked. */
export function proseDiff(a: string, b: string): ProseBlock[] {
	const blocks: ProseBlock[] = [];
	let removed: string[] = [];
	let added: string[] = [];
	const flush = () => {
		for (const [old, now] of pairUp(removed, added)) {
			blocks.push({ parts: old === null ? [{ op: "ins", text: now! }] : now === null ? [{ op: "del", text: old }] : wordDiff(old, now) });
		}
		removed = [];
		added = [];
	};
	for (const run of diffArrays(paragraphs(a), paragraphs(b))) {
		if (run.removed) removed.push(...run.value);
		else if (run.added) added.push(...run.value);
		else {
			flush();
			blocks.push({ unchanged: run.value.length });
		}
	}
	flush();
	return blocks;
}

/** A front matter value as a row shows it. */
function valueText(value: unknown): string {
	if (value === undefined || value === null) return "none";
	if (value === "") return '""';
	if (Array.isArray(value)) return `[${value.map(valueText).join(", ")}]`;
	return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export interface FieldChange {
	field: string;
	from: string;
	to: string;
}

/** What changed in the front matter: fields, or raw lines when a side doesn't parse. */
export type FrontDiff = { rows: FieldChange[] } | { lines: Part[] };

const NO_BLOCK = /^\uFEFF?$/;

function frontDiff(a: string, b: string): FrontDiff {
	const read = (front: string) => (NO_BLOCK.test(front) ? {} : parseFrontMatter(front).data);
	try {
		const [old, now] = [read(a), read(b)];
		const fields = [...new Set([...Object.keys(old), ...Object.keys(now)])];
		return {
			rows: fields.map((field) => ({ field, from: valueText(old[field]), to: valueText(now[field]) })).filter(({ from, to }) => from !== to),
		};
	} catch {
		const lines = (front: string) => lf(front).trimEnd().split("\n");
		return {
			lines: diffArrays(NO_BLOCK.test(a) ? [] : lines(a), NO_BLOCK.test(b) ? [] : lines(b)).flatMap(({ added, removed, value }) =>
				value.map((text): Part => ({ op: added ? "ins" : removed ? "del" : "same", text })),
			),
		};
	}
}

export interface FileDiff {
	name: PostFile;
	/** The file is only on one side. */
	only?: "added" | "removed";
	front: FrontDiff;
	prose: ProseBlock[];
	/** What changed that neither the fields nor the prose show, or "". */
	note: string;
}

/** The files that differ, as fields and prose. */
export function filesDiff(a: PostFiles, b: PostFiles): FileDiff[] {
	return POST_FILES.filter((name) => a[name] !== b[name]).map((name) => {
		const [old, now] = [splitFile(a[name] ?? ""), splitFile(b[name] ?? "")];
		// Without the blank lines under it.
		const sameBlock = old.front.trimEnd() === now.front.trimEnd();
		const front = sameBlock ? { rows: [] } : frontDiff(old.front, now.front);
		const all = proseDiff(old.text, now.text);
		const prose = all.some((block) => "parts" in block) ? all : [];
		const quiet = [
			!sameBlock && "rows" in front && !front.rows.length && "in the front matter",
			!prose.length && (sameBlock || old.text !== now.text) && "in the text",
		].filter(Boolean);
		const only = a[name] === undefined ? "added" : b[name] === undefined ? "removed" : undefined;
		return {
			name,
			...(only ? { only } : {}),
			front,
			prose,
			note: quiet.length && !only ? `Only formatting changed ${quiet.join(" and ")}. Markdown shows it.` : "",
		};
	});
}

export interface RawLine extends Part {
	/** Git's "No newline at end of file", which isn't a line of the file. */
	note?: true;
}

/** One file's changed lines with some lines around them, in hunks. */
export function rawDiff(name: string, a = "", b = ""): RawLine[][] {
	const returns = (text: string) => text.split("\r\n").length;
	// Only when they changed: then two lines would look the same.
	const show = returns(a) === returns(b) ? (line: string) => line.replace(/\r$/, "") : (line: string) => line.replace(/\r$/, "␍");
	return structuredPatch(name, name, a, b, undefined, undefined, { context: 3 }).hunks.map(({ lines }) =>
		lines.map((line): RawLine => {
			if (line.startsWith("\\")) return { op: "same", text: line.slice(2), note: true };
			return { op: line[0] === "+" ? "ins" : line[0] === "-" ? "del" : "same", text: show(line.slice(1)) };
		}),
	);
}
