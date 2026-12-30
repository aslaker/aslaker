// Shape's three fields in the post's files: where they're read from, and the
// files an edit to them changes. Pure: the page builds its unsaved edits with
// it, and the server makes a seed's post.md with it.
import { FIELDS, type Field, type ShapingFields } from "../server/types.ts";
import { cleanField, field, parseFrontMatter, setFrontMatterField } from "./front-matter.ts";
import type { PostFiles } from "./post.ts";

/** Front matter as fields. Empty when it doesn't parse. */
export function dataOf(file: string | undefined): Record<string, unknown> {
	try {
		return parseFrontMatter(file ?? "").data;
	} catch {
		return {};
	}
}

export function valueOf(data: Record<string, unknown>, key: string): string {
	try {
		return field(data, key) ?? "";
	} catch {
		return "";
	}
}

/** The title, point and audience a post has: post.md's once it exists, else the seed's. */
export function fieldsOf(files: PostFiles): ShapingFields {
	const data = dataOf(files["post.md"] ?? files["seed.md"]);
	return Object.fromEntries(FIELDS.map((f) => [f, valueOf(data, f)])) as ShapingFields;
}

/**
 * A new post.md, with no body, for a post that only has a seed: its fields and
 * the seed's stage. Null without a title, which every post.md needs (REQ-36.5).
 */
export function newPost(files: PostFiles, fields = fieldsOf(files)): string | null {
	const title = cleanField(fields.title);
	if (!title) return null;
	let file = setFrontMatterField("---\n---\n", "title", title);
	file = setFrontMatterField(file, "stage", valueOf(dataOf(files["seed.md"]), "stage") || "growing");
	for (const f of ["point", "audience"] as const) {
		if (cleanField(fields[f])) file = setFrontMatterField(file, f, cleanField(fields[f]));
	}
	return file;
}

/**
 * The files that change when `typed` is set, whole. The fields go to post.md;
 * without one, a title makes it, and until there's a title they wait in
 * seed.md. An emptied title leaves post.md's title alone: the file is invalid
 * without one, and the Shape gate already asks for it. A field the front
 * matter can't take stays out, and goes into `refused`.
 */
export function withFields(files: PostFiles, typed: Partial<ShapingFields>, refused: string[] = []): PostFiles {
	const old = fieldsOf(files);
	const next = { ...old };
	for (const f of FIELDS) if (typed[f] !== undefined) next[f] = cleanField(typed[f]);
	const changed = FIELDS.filter((f: Field) => next[f] !== cleanField(old[f]));
	if (!changed.length) return {};
	if (files["post.md"] === undefined && next.title) return { "post.md": newPost(files, next)! };

	const name = files["post.md"] === undefined ? "seed.md" : "post.md";
	let file = files[name];
	if (file === undefined) return {};
	for (const f of changed) {
		if (name === "post.md" && f === "title" && !next.title) continue;
		try {
			file = setFrontMatterField(file, f, next[f], name === "post.md" ? '""' : "");
		} catch {
			// Also front matter that broke on disk: the page then shows the raw file and its error.
			refused.push(f);
		}
	}
	return file === files[name] ? {} : { [name]: file };
}
