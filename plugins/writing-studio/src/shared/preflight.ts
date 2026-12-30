// The preflight in Finish (REQ-72): what each row says about a post. Pure: the
// page runs it on the fields as typed, and the server before a step and a
// publish. Only the links need the server.
import { countChars, isNewTag, MAX_CHARS, type PostFields } from "./finish.ts";
import { cleanField } from "./front-matter.ts";

export type RowResult = "pass" | "warn" | "fail";
export type RowId = "title" | "description" | "excerpt" | "tags" | "tag-list" | "hero" | "todos" | "links";

export interface PreflightRow {
	id: RowId;
	name: string;
	result: RowResult;
	why: string;
}

/** `GET /preflight`: every row for the post as it is on disk. */
export interface Preflight {
	contentHash: string;
	rows: PreflightRow[];
}

const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function textRow(id: "description" | "excerpt", name: string, text: string, empty: Pick<PreflightRow, "result" | "why">): PreflightRow {
	const n = countChars(text);
	return { id, name, ...(n ? { result: n > MAX_CHARS ? ("warn" as const) : ("pass" as const), why: `${n} of ${MAX_CHARS} characters` } : empty) };
}

function tagListRow(tags: readonly string[], list: readonly string[] | null): PreflightRow {
	const n = tags.filter((tag) => isNewTag(tag, list)).length;
	const row = { id: "tag-list", name: "Every tag on the list" } as const;
	if (!n) return { ...row, result: "pass", why: tags.length ? "All on the list" : "No tags to check" };
	const [are, them] = n === 1 ? ["isn't", "it"] : ["aren't", "them"];
	return { ...row, result: "warn", why: `${counted(n, "tag")} ${are} on the tag list yet. Add ${them} in a normal commit (\`finish-writing\`) before you publish.` };
}

function heroRow({ hero, heroAlt }: Pick<PostFields, "hero" | "heroAlt">): PreflightRow {
	const row = { id: "hero", name: "Hero alt text" } as const;
	if (!hero) return { ...row, result: "warn", why: "No hero image" };
	if (heroAlt === "") return { ...row, result: "pass", why: "Marked decorative" };
	return heroAlt?.trim() ? { ...row, result: "pass", why: "Set" } : { ...row, result: "fail", why: "Write it, or mark it decorative" };
}

/** Every row but the links. `post` is the whole post.md. */
export function preflightRows({ fields, post, tagList }: { fields: PostFields; post: string; tagList: readonly string[] | null }): PreflightRow[] {
	const title = cleanField(fields.title);
	const tags = fields.tags.length;
	const todos = post.match(/TODO|\[ \]/g)?.length ?? 0;
	return [
		{ id: "title", name: "Title", result: title ? "pass" : "fail", why: title || "Empty" },
		textRow("description", "Description length", fields.description, { result: "fail", why: "Empty" }),
		textRow("excerpt", "Excerpt", fields.excerpt, { result: "warn", why: "Empty, uses the description" }),
		{ id: "tags", name: "Tags", result: tags ? "pass" : "fail", why: tags ? counted(tags, "tag") : "Add at least one" },
		tagListRow(fields.tags, tagList),
		heroRow(fields),
		{ id: "todos", name: "No TODOs", result: todos ? "fail" : "pass", why: todos ? `Found ${todos} in post.md` : "None in post.md" },
	];
}

/** What checking one link gave. */
export interface CheckedLink {
	/** As the post has it. */
	link: string;
	result: RowResult;
	/** "404", "timed out". */
	why: string;
}

export function linksRow(links: readonly CheckedLink[]): PreflightRow {
	const row = { id: "links", name: "Links" } as const;
	const bad = links.filter((l) => l.result !== "pass").sort((a, b) => Number(a.result === "warn") - Number(b.result === "warn"));
	if (!bad.length) return { ...row, result: "pass", why: links.length ? `${counted(links.length, "link")} checked` : "No links in post.md" };
	return { ...row, result: bad[0]!.result === "fail" ? "fail" : "warn", why: bad.map(({ link, why }) => `${link}: ${why}`).join("\n") };
}

export const failed = (rows: readonly PreflightRow[]) => rows.filter((row) => row.result === "fail");

/** "Preflight has 2 fails: Tags, Links", or null when nothing fails. */
export function failedText(rows: readonly PreflightRow[]): string | null {
	const fails = failed(rows);
	return fails.length ? `Preflight has ${counted(fails.length, "fail")}: ${fails.map((row) => row.name).join(", ")}` : null;
}

/** "1 fail · 2 warnings", or "All pass". */
export function summary(rows: readonly PreflightRow[]): string {
	const fails = failed(rows).length;
	const warns = rows.filter((row) => row.result === "warn").length;
	return [fails && counted(fails, "fail"), warns && counted(warns, "warning")].filter(Boolean).join(" · ") || "All pass";
}
