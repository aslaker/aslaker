// Garden file front matter and shaping. Pure, with no Node imports: the
// middleware writes the garden file with it, and the studio page previews
// that same write with it, byte for byte.
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import {
	FIELDS,
	SHAPER_FIELDS,
	SHAPER_IDS,
	type AgentId,
	type Field,
	type Proposal,
	type ShaperId,
	type ShapingFields,
	type Stage,
	type TurnLine,
} from "../server/types.ts";

const STAGES: readonly Stage[] = ["seed", "growing", "ready", "published"];

/** The front matter block: `---`, the YAML, `---` and its line ending. */
const FRONT_MATTER = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/**
 * Splits a Markdown file into its YAML front matter and body. Throws when
 * the file doesn't start with a `---` block or the block isn't a YAML map.
 */
export function parseFrontMatter(text: string): { data: Record<string, unknown>; body: string } {
	const m = FRONT_MATTER.exec(text);
	if (!m) throw new Error("No front matter: the file has to start with a --- block");
	const data: unknown = parseYaml(m[1] ?? "");
	if (data === null || typeof data !== "object" || Array.isArray(data)) {
		throw new Error("The front matter isn't a set of fields");
	}
	return { data: data as Record<string, unknown>, body: text.slice(m[0].length) };
}

/** A file's front part and the text the editor shows. Joined, they are the file, byte for byte. */
export interface FileParts {
	/** The front matter block and the blank lines below it. Only a byte order mark in a file without front matter. */
	front: string;
	text: string;
}

/**
 * Splits a file into its front part and its editable text (REQ-35). Without
 * a `---` block there is no front matter: the whole file is text.
 */
export function splitFile(file: string): FileParts {
	const block = FRONT_MATTER.exec(file)?.[0] ?? /^\uFEFF?/.exec(file)![0];
	const blank = block.length > 1 ? /^(?:[ \t]*\r?\n)*/.exec(file.slice(block.length))![0] : "";
	const front = block + blank;
	return { front, text: file.slice(front.length) };
}

/**
 * The file with `text` in place of its editable text. An unchanged text gives
 * the same bytes. Text added below front matter that had none starts after a
 * blank line.
 */
export function joinFile({ front, text: old }: FileParts, text: string): string {
	if (old !== "" || text === "" || front.length <= 1) return front + text;
	const eol = front.includes("\r\n") ? "\r\n" : "\n";
	const gap = /\n[ \t]*\r?\n$/.test(front) ? "" : front.endsWith("\n") ? eol : eol + eol;
	return front + gap + text;
}

/** The line ending an editor uses for a file. Only when every ending is CRLF; else `\n`, which keeps mixed endings exact. */
export function lineEnding({ front, text }: FileParts): "\r\n" | "\n" {
	const file = front + text;
	return file.includes("\n") && !/(?:^|[^\r])\n/.test(file) ? "\r\n" : "\n";
}

/** A front matter field as text. Empty fields (YAML null) are undefined. */
export function field(data: Record<string, unknown>, key: string): string | undefined {
	const v = data[key];
	if (v === null || v === undefined) return undefined;
	if (typeof v === "string") return v.trim() || undefined;
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	throw new Error(`${key} has to be plain text`);
}

/** `d` (default: now) in local time as YYYY-MM-DD. */
export const localDate = (d = new Date()) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Trims and collapses each run of whitespace, newlines included, to one space. */
export const cleanField = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * A one-line YAML scalar for `value`: plain when YAML reads it back as the
 * same string, else quoted (so `007`, `null` or `a: b` stay strings).
 * One line as long as `value` has no line breaks.
 */
const yamlScalar = (value: string) => stringifyYaml(value, { lineWidth: 0 }).trimEnd();

/**
 * Sets a top-level front matter field, leaving every other byte alone. An
 * existing `key:` line (and any indented lines under it) is replaced; a
 * missing one is added just before the closing `---`. An empty value writes
 * a bare `key:`, or `key: <empty>` when `empty` is given: `""` in a post.md,
 * whose schema refuses YAML's null.
 */
export function setFrontMatterField(text: string, key: string, value: string, empty = ""): string {
	const open = /^\uFEFF?---(\r?\n)/.exec(text);
	if (!open) throw new Error("No front matter: the file has to start with a --- block");
	const eol = open[1]!;
	const line = value === "" ? `${key}:${empty && ` ${empty}`}${eol}` : `${key}: ${yamlScalar(value)}${eol}`;
	const keyLine = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*:`);

	let pos = open[0].length;
	let keyStart = -1;
	/** The end of the field's last line: its key line or an indented line under it. */
	let keyEnd = -1;
	/** A non-blank, non-indented line came after the field: it has ended. */
	let ended = false;
	while (pos <= text.length) {
		const nl = text.indexOf("\n", pos);
		const end = nl === -1 ? text.length : nl + 1;
		const content = text.slice(pos, nl === -1 ? text.length : nl).replace(/\r$/, "");
		if (/^---[ \t]*$/.test(content)) {
			if (keyStart === -1) return text.slice(0, pos) + line + text.slice(pos);
			return text.slice(0, keyStart) + line + text.slice(keyEnd);
		}
		// A blank line belongs to the field only when an indented line follows it,
		// as inside a block scalar; blank lines before the next key stay.
		if (keyStart !== -1 && !ended && content.trim() !== "") {
			if (/^[ \t]/.test(content)) keyEnd = end;
			else ended = true;
		}
		if (keyStart === -1 && keyLine.test(content)) {
			keyStart = pos;
			keyEnd = end;
		}
		if (nl === -1) break;
		pos = end;
	}
	throw new Error("The front matter has no closing ---");
}

const OPEN = "<proposal>";

/**
 * Splits a trailing `<proposal>{…}</proposal>` block off a reply. The block
 * must end the text (trailing whitespace is fine); a ```json fence inside it
 * is allowed. `data` is its JSON when that's an object, and the reply is then
 * the text before the block; else the reply is the whole text. While the
 * reply streams, an unclosed trailing `<proposal` is dropped, so the
 * half-written block never shows.
 */
export function takeProposal(text: string): { reply: string; data?: Record<string, unknown> } {
	const close = /<\/proposal>\s*$/.exec(text);
	if (!close) {
		const open = text.lastIndexOf("<proposal");
		if (open !== -1 && !text.includes("</proposal>", open)) return { reply: text.slice(0, open).trimEnd() };
		return { reply: text };
	}
	const open = text.lastIndexOf(OPEN, close.index);
	if (open === -1) return { reply: text };
	let json = text.slice(open + OPEN.length, close.index).trim();
	const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(json);
	if (fence) json = fence[1]!;
	let data: unknown;
	try {
		data = JSON.parse(json);
	} catch {
		return { reply: text };
	}
	if (data === null || typeof data !== "object" || Array.isArray(data)) return { reply: text };
	return { reply: text.slice(0, open).trimEnd(), data: data as Record<string, unknown> };
}

/**
 * Splits a shaper's proposal block off its reply (see takeProposal). The
 * agent's own fields (SHAPER_FIELDS) with non-empty string values, cleaned,
 * become the proposal; no such field, no proposal.
 */
export function splitProposal(agentId: AgentId, text: string): { reply: string; proposal?: Proposal } {
	const { reply, data } = takeProposal(text);
	if (!data) return { reply };
	const own = (SHAPER_FIELDS as Partial<Record<AgentId, readonly Field[]>>)[agentId] ?? [];
	const proposal: Proposal = {};
	for (const f of own) {
		const v = data[f];
		if (typeof v === "string" && cleanField(v)) proposal[f] = cleanField(v);
	}
	return Object.keys(proposal).length ? { reply, proposal } : { reply };
}

const SHAPER_NAMES: Record<ShaperId, string> = { clio: "Clio", skeptic: "The Skeptic" };
const NOTE_MAX = 160;

/**
 * The shaping notes for the garden file, from the shaping lines at index
 * `through` and after: each message of Adam's (cut to 160 characters) and
 * each finished proposal. Other lines are skipped. Within a round the
 * proposals follow SHAPER_IDS (Clio, then the Skeptic), as the thread shows
 * them, not the order the parallel replies happened to finish in.
 */
export function shapingNotes(turns: readonly TurnLine[], through: number): string[] {
	const notes: string[] = [];
	/** The current round's proposal notes, by shaper. */
	let round: { order: number; note: string }[] = [];
	const flush = () => {
		notes.push(...round.sort((a, b) => a.order - b.order).map((r) => r.note));
		round = [];
	};
	turns.forEach((t, i) => {
		if (i < through || !t.shaping) return;
		if (t.role === "user") {
			flush();
			const text = cleanField(t.text);
			if (text) notes.push(`You: ${text.length > NOTE_MAX ? `${text.slice(0, NOTE_MAX - 1).trimEnd()}…` : text}`);
			return;
		}
		const name = SHAPER_NAMES[t.agentId as ShaperId];
		if (!name || !t.proposal || t.stopped || t.error !== undefined) return;
		const given = FIELDS.flatMap((f) => {
			const v = cleanField(t.proposal?.[f] ?? "");
			return v ? [`the ${f} "${v}"`] : [];
		});
		if (given.length) {
			round.push({ order: SHAPER_IDS.indexOf(t.agentId as ShaperId), note: `${name} proposed ${given.join(" and ")}.` });
		}
	});
	flush();
	return notes;
}

/** The garden file a shaping write produces, and the parts the page previews. */
export interface ShapedFile {
	/** The whole file as written. */
	text: string;
	/** The new front matter block. */
	front: string;
	/** The shaping notes added to the end, or "". */
	appended: string;
	stage: Stage;
	/** The card has a title, point and audience. */
	complete: boolean;
}

/**
 * The garden file after a shaping write of `card`. Only the title, point,
 * audience, stage and tended lines change, each only when its value does
 * (an empty value writes a bare `key:`); `tended` becomes `today`. A complete
 * card moves a seed or growing idea to ready; any other stage stays. With
 * notes, a `## Shaping notes (<today>)` list is appended. Every other byte
 * stays. Throws when the front matter doesn't read.
 */
export function shapeGardenFile(
	text: string,
	card: ShapingFields,
	{ notes, today }: { notes: readonly string[]; today: string },
): ShapedFile {
	const { data } = parseFrontMatter(text);
	const current = data.stage as Stage;
	if (!STAGES.includes(current)) {
		throw new Error(`stage has to be seed, growing, ready or published, not ${JSON.stringify(data.stage ?? null)}`);
	}
	const values = Object.fromEntries(FIELDS.map((f) => [f, cleanField(card[f] ?? "")])) as ShapingFields;
	const complete = FIELDS.every((f) => values[f] !== "");

	let out = text;
	for (const f of FIELDS) {
		if (values[f] !== (field(data, f) ?? "")) out = setFrontMatterField(out, f, values[f]);
	}
	const stage: Stage = complete && (current === "seed" || current === "growing") ? "ready" : current;
	if (stage !== current) out = setFrontMatterField(out, "stage", stage);
	if (field(data, "tended") !== today) out = setFrontMatterField(out, "tended", today);

	let appended = "";
	if (notes.length) {
		const eol = /^\uFEFF?---(\r?\n)/.exec(out)![1]!;
		appended = `${out.endsWith("\n") ? "" : eol}${eol}## Shaping notes (${today})${eol}${eol}${notes
			.map((n) => `- ${n}${eol}`)
			.join("")}`;
		out += appended;
	}
	return { text: out, front: FRONT_MATTER.exec(out)![0], appended, stage, complete };
}
