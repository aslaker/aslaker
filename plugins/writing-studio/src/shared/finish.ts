// Finish's fields in post.md, beside Shape's: where they're read from, the file
// an edit to them makes, and what Clio suggests for them. Pure: the page
// builds its unsaved edits with it, and the server compares files with it.
import { FIELDS, type ShapingFields } from "../server/types.ts";
import type { AgentSetting } from "./agents.ts";
import { cleanField, deleteFrontMatterField, setFrontMatterField, setFrontMatterList, takeProposal } from "./front-matter.ts";
import type { PostFiles } from "./post.ts";
import { dataOf, fieldsOf, valueOf, withFields } from "./shape.ts";

export interface FinishFields {
	/** For search and the share card. */
	description: string;
	/** For the blog list, which shows the description without it. */
	excerpt: string;
	tags: string[];
	/** An R2 key or a URL. "" is no hero. */
	hero: string;
	/** "" is decorative. Null: nobody wrote it yet. */
	heroAlt: string | null;
}

/** Every front matter field the page edits. */
export type PostFields = ShapingFields & FinishFields;
export type PostField = keyof PostFields;

const FINISH_FIELDS = ["description", "excerpt", "tags", "hero", "heroAlt"] as const satisfies readonly (keyof FinishFields)[];
export const POST_FIELDS: readonly PostField[] = [...FIELDS, ...FINISH_FIELDS];

/** The fields a post has: post.md's once it exists, else the seed's. */
export function postFields(files: PostFiles): PostFields {
	const data = dataOf(files["post.md"] ?? files["seed.md"]);
	return {
		...fieldsOf(files),
		description: valueOf(data, "description"),
		excerpt: valueOf(data, "excerpt"),
		tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === "string") : [],
		hero: valueOf(data, "hero"),
		heroAlt: typeof data.heroAlt === "string" ? cleaned("heroAlt", data.heroAlt) : null,
	};
}

/** A value as the file holds it: one line, no blanks at its ends. Alt text of only blanks is none, never "decorative". */
function cleaned<F extends PostField>(field: F, value: PostFields[F]): PostFields[F] {
	if (Array.isArray(value)) return value.map(cleanField).filter(Boolean) as PostFields[F];
	if (value === null || value === "") return value;
	const text = cleanField(value as string);
	return (field === "heroAlt" && !text ? null : text) as PostFields[F];
}

/** One text for each value a field can have, to compare two of them. */
export const fieldText = <F extends PostField>(field: F, value: PostFields[F]): string => JSON.stringify(cleaned(field, value));

/** Every field's `fieldText`, to compare two files. */
export const fieldTexts = (files: PostFiles): Record<PostField, string> => {
	const fields = postFields(files);
	return Object.fromEntries(POST_FIELDS.map((f) => [f, fieldText(f, fields[f])])) as Record<PostField, string>;
};

/** post.md with one of Finish's fields set. An empty one loses its line: the schema refuses `hero: ""` and nulls. Only alt text can be "". */
function withFinishField<F extends keyof FinishFields>(file: string, field: F, value: PostFields[F]): string {
	const next = cleaned(field, value);
	if (Array.isArray(next)) return next.length ? setFrontMatterList(file, field, next) : deleteFrontMatterField(file, field);
	if (next === null || (next === "" && field !== "heroAlt")) return deleteFrontMatterField(file, field);
	return setFrontMatterField(file, field, next as string, '""');
}

/**
 * The files that change when `typed` is set, whole. Shape's fields go where
 * `withFields` puts them, Finish's only into post.md. `refused` gets the
 * fields whose lines can't be changed without changing another field.
 */
export function withPostFields(files: PostFiles, typed: Partial<PostFields>, refused: string[] = []): PostFiles {
	const changed = withFields(files, typed, refused);
	const old = changed["post.md"] ?? files["post.md"];
	if (old === undefined) return changed;
	let file = old;
	const disk = postFields({ "post.md": old });
	const set = <F extends keyof FinishFields>(f: F) => {
		const value = typed[f] as PostFields[F] | undefined;
		if (value === undefined || fieldText(f, value) === fieldText(f, disk[f])) return;
		try {
			file = withFinishField(file, f, value);
		} catch {
			refused.push(f);
		}
	};
	for (const f of FINISH_FIELDS) set(f);
	return file === old ? changed : { ...changed, "post.md": file };
}

/** The most characters a description or an excerpt can have before it's cut off somewhere. */
export const MAX_CHARS = 160;
export const countChars = (text: string) => [...cleanField(text)].length;

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A tag as it goes on the post: lowercase, unless the list writes it another way. "" for only blanks. */
export function cleanTag(text: string, list: readonly string[] | null): string {
	const tag = cleanField(text);
	return list?.find((known) => sameTag(known, tag)) ?? tag.toLowerCase();
}

/** The tags with one more, unless it's there already or empty. */
export function addTag(tags: readonly string[], text: string, list: readonly string[] | null): string[] {
	const tag = cleanTag(text, list);
	return !tag || tags.some((t) => sameTag(t, tag)) ? [...tags] : [...tags, tag];
}

/** True for a tag that isn't on the list. Without a list, every tag is. */
export const isNewTag = (tag: string, list: readonly string[] | null) => !list?.some((known) => sameTag(known, tag));

export interface TagOption {
	tag: string;
	isNew: boolean;
}

/** What the tags field offers for a text: the list's tags that start with it, then those that have it, then the text itself as a new tag. */
export function tagOptions(text: string, tags: readonly string[], list: readonly string[] | null): TagOption[] {
	const query = cleanField(text).toLowerCase();
	const free = (list ?? []).filter((known) => !tags.some((t) => sameTag(t, known)));
	const starts = free.filter((t) => t.toLowerCase().startsWith(query));
	const has = free.filter((t) => !starts.includes(t) && t.toLowerCase().includes(query));
	const tag = cleanTag(text, list);
	const isNew = tag !== "" && isNewTag(tag, list) && !tags.some((t) => sameTag(t, tag));
	return [...[...starts, ...has].map((t) => ({ tag: t, isNew: false })), ...(isNew ? [{ tag, isNew }] : [])];
}

// --- Clio's suggestions -------------------------------------------------------

export const SUGGESTABLE = ["title", "description", "excerpt"] as const satisfies readonly PostField[];
export type Suggestable = (typeof SUGGESTABLE)[number];
export const isSuggestable = (field: unknown): field is Suggestable => (SUGGESTABLE as readonly unknown[]).includes(field);

const MAX_TITLES = 3;

/** A finished reply's reason, and the texts it suggests for `field`: none when its block has no usable one. */
export function takeSuggestion(field: Suggestable, text: string): { reason: string; texts: string[] } {
	const { reply, data } = takeProposal(text);
	const given = field === "title" ? (data?.titles ?? data?.title) : data?.[field];
	const texts = (Array.isArray(given) ? given : [given]).flatMap((v) => (typeof v === "string" && cleanField(v) ? [cleanField(v)] : []));
	return { reason: reply.trim(), texts: [...new Set(texts)].slice(0, field === "title" ? MAX_TITLES : 1) };
}

/** What a suggestion ended as. It lives in the page only. */
export interface Suggestion {
	field: Suggestable;
	outcome: "done" | "stopped" | "error";
	reason: string;
	/** What Adam can accept. Empty unless `outcome` is "done". */
	texts: string[];
	error?: string;
	/** What it ran on. Missing when the setting was the error. */
	setting?: AgentSetting;
}

/** `POST /suggest`'s server-sent events, in order. `gate` is the commit made of Adam's edits first. */
export type SuggestEvent =
	| { type: "asked"; data: { gate?: string } }
	| { type: "start"; data: { setting: AgentSetting } }
	| { type: "suggestion"; data: Suggestion }
	| { type: "done"; data: object }
	| { type: "error"; data: { message: string } };
