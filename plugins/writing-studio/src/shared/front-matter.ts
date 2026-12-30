// Front matter of a post's files, read and changed in place: a write moves only
// the lines of the field it's about. Pure, with no Node imports: the server
// writes files with it, and the page builds its unsaved edits with it.
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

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

/** Trims and collapses each run of whitespace, newlines included, to one space. */
export const cleanField = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * A one-line YAML scalar for `value`: plain when YAML reads it back as the
 * same string, else quoted (so `007`, `null` or `a: b` stay strings).
 * One line as long as `value` has no line breaks.
 */
const yamlScalar = (value: string) => stringifyYaml(value, { lineWidth: 0 }).trimEnd();

/** `text` with the lines of `key` replaced by `line`, or with `line` before the closing `---` when it has none. Null deletes them. */
function replaceLines(text: string, key: string, line: string | null): string {
	const open = /^\uFEFF?---(\r?\n)/.exec(text);
	if (!open) throw new Error("No front matter: the file has to start with a --- block");
	const eol = open[1]!;
	const next = line === null ? "" : line + eol;
	const keyLine = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*:`);

	let pos = open[0].length;
	let keyStart = -1;
	/** The end of the field's last line: its key line, or an indented line or list item under it. */
	let keyEnd = -1;
	/** Another field came after it: it has ended. */
	let ended = false;
	while (pos <= text.length) {
		const nl = text.indexOf("\n", pos);
		const end = nl === -1 ? text.length : nl + 1;
		const content = text.slice(pos, nl === -1 ? text.length : nl).replace(/\r$/, "");
		if (/^---[ \t]*$/.test(content)) {
			if (keyStart === -1) return text.slice(0, pos) + next + text.slice(pos);
			return text.slice(0, keyStart) + next + text.slice(keyEnd);
		}
		// A blank line or a comment belongs to the field only when more of it
		// follows, as inside a block scalar; those before the next key stay.
		if (keyStart !== -1 && !ended && content.trim() !== "") {
			// A list's items may start at the margin: "- item".
			if (/^(?:[ \t]|-(?:[ \t]|$))/.test(content)) keyEnd = end;
			else if (!content.startsWith("#")) ended = true;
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

/** The fields of a file, none for an empty block. */
function dataOf(text: string): Record<string, unknown> {
	const block = FRONT_MATTER.exec(text);
	return block && !block[1]?.trim() ? {} : parseFrontMatter(text).data;
}

/**
 * replaceLines, read back: throws, and gives no text, when `key` isn't
 * `value` afterwards or any other field changed. YAML can be written in ways
 * the line rules don't know, like an anchor another field points at.
 */
function change(text: string, key: string, line: string | null, value: unknown): string {
	const next = replaceLines(text, key, line);
	const { [key]: _old, ...before } = dataOf(text);
	const { [key]: now, ...after } = dataOf(next);
	if (JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(now) !== JSON.stringify(value)) {
		throw new Error(`Can't change ${key} without changing another field in the front matter`);
	}
	return next;
}

/**
 * Sets a top-level front matter field, leaving every other byte alone. An
 * existing `key:` line (and the lines under it that are its value) is
 * replaced; a missing one is added just before the closing `---`. An empty
 * value writes a bare `key:`, or `key: <empty>` when `empty` is given: `""`
 * in a post.md, whose schema refuses YAML's null.
 */
export const setFrontMatterField = (text: string, key: string, value: string, empty = ""): string =>
	value === "" ? change(text, key, `${key}:${empty && ` ${empty}`}`, empty ? parseYaml(empty) : null) : change(text, key, `${key}: ${yamlScalar(value)}`, value);

/** Sets a field to a list on one line, `tags: [ai, agents]`, as setFrontMatterField does. */
export const setFrontMatterList = (text: string, key: string, values: readonly string[]): string =>
	change(text, key, `${key}: ${stringifyYaml(values, { collectionStyle: "flow", flowCollectionPadding: false, lineWidth: 0 }).trimEnd()}`, values);

/** Deletes a field and the lines that are its value. A file without it stays as it is. */
export const deleteFrontMatterField = (text: string, key: string): string => change(text, key, null, undefined);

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
