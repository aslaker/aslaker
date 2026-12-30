// Draft versions and their change notes. Pure, with no Node imports: the
// middleware saves versions with it and the studio page shows them with it.
import type { TurnLine } from "../server/types.ts";

/** A Drafter version: a finished Drafter reply, numbered in file order. */
export interface DraftVersion {
	version: number;
	text: string;
	summary?: string;
}

/** The last `<!-- change: … -->` at the very end of a reply. The note can't contain `-->`. */
const CHANGE_NOTE = /<!--\s*change:((?:(?!-->)[\s\S])*)-->\s*$/;

/**
 * Splits the Drafter's trailing `<!-- change: … -->` line off its reply.
 * While the reply streams, an unclosed trailing `<!--` is dropped too, so
 * the half-written note never shows in the draft.
 */
export function splitChangeNote(text: string): { post: string; summary?: string } {
	const note = CHANGE_NOTE.exec(text);
	if (note) {
		const summary = note[1]!.replace(/\s+/g, " ").trim();
		return { post: text.slice(0, note.index).trimEnd(), ...(summary ? { summary } : {}) };
	}
	const open = text.lastIndexOf("<!--");
	if (open !== -1 && !text.includes("-->", open)) return { post: text.slice(0, open).trimEnd() };
	return { post: text };
}

/**
 * The Drafter's versions, in file order. Every finished Drafter reply is the
 * next version; stopped and failed replies aren't versions. Story 1 sessions,
 * whose lines carry no `version`, number the same way.
 */
export function versionsOf(turns: readonly TurnLine[]): DraftVersion[] {
	const versions: DraftVersion[] = [];
	for (const turn of turns) {
		if (turn.role !== "agent" || turn.agentId !== "drafter") continue;
		if (turn.stopped || turn.error !== undefined) continue;
		versions.push({
			version: versions.length + 1,
			text: turn.text,
			...(turn.summary ? { summary: turn.summary } : {}),
		});
	}
	return versions;
}

const paragraphs = (text: string) =>
	text
		.split(/\r?\n[ \t]*\r?\n/)
		.map((p) => p.trim())
		.filter(Boolean);

/** A summary for a version without a change note: "First draft", or how many paragraphs changed. */
export function fallbackSummary(prev: string | undefined, next: string): string {
	if (prev === undefined) return "First draft";
	const old = new Set(paragraphs(prev));
	const now = paragraphs(next);
	const changed = now.filter((p) => !old.has(p)).length;
	return `Changed ${changed} of ${now.length} paragraphs`;
}

/** A Drafter commit of a post, out of its git history. */
export interface PostVersion {
	n: number;
	sha: string;
	/** ISO date. */
	at: string;
	/** The one-line change note, or "Stopped" for a partial draft Adam kept. */
	note: string;
}

const VERSION_SUBJECT = /^Draft v(\d{1,6}) of \S+?(?:: (.*)| (\(stopped\)))$/;

export const versionSubject = (n: number, slug: string, note: string | null) =>
	note === null ? `Draft v${n} of ${slug} (stopped)` : `Draft v${n} of ${slug}: ${note}`;

/** A post's versions, oldest first, from its commits newest first. For a number used twice, the newest commit counts. */
export function versionsInGit(history: readonly { sha: string; at: string; author: string; agent: string; subject: string }[]): PostVersion[] {
	const versions = new Map<number, PostVersion>();
	for (const c of history) {
		const m = c.author === "agent" && c.agent === "drafter" ? VERSION_SUBJECT.exec(c.subject) : null;
		if (!m || versions.has(Number(m[1]))) continue;
		versions.set(Number(m[1]), { n: Number(m[1]), sha: c.sha, at: c.at, note: m[2] ?? "Stopped" });
	}
	return [...versions.values()].sort((a, b) => a.n - b.n);
}

export const nextVersion = (versions: readonly { n: number }[]) => (versions.at(-1)?.n ?? 0) + 1;

const NOTE_MAX = 120;

/** A change note as a commit subject can hold it: one line, no control characters. */
export function cleanNote(note: string): string {
	const line = note.replace(/[\s\p{Cc}]+/gu, " ").trim();
	return line.length > NOTE_MAX ? `${line.slice(0, NOTE_MAX - 1).trimEnd()}…` : line;
}

/** All of a stopped reply that got no further than its front matter or title. */
const CUT_OFF = /^\s*(?:-{1,3}|---[ \t]*\n[A-Za-z_][\w-]*(?:[ \t]*:[\s\S]*)?|#)\s*$/;

/**
 * The Drafter's reply as a post.md body and its change note. It's asked for
 * the body only, so a front matter block or a `# ` title it adds is dropped.
 * In a `partial` reply, one that was stopped, either may be cut off halfway.
 */
export function draftBody(reply: string, { partial = false } = {}): { body: string; note?: string } {
	const { post, summary } = splitChangeNote(reply);
	const body = post
		.replace(/\r\n?/g, "\n")
		.replace(/^\s*---[ \t]*\n(?=[A-Za-z_][\w-]*[ \t]*:)[\s\S]*?\n---[ \t]*(?:\n|$)/, "")
		.replace(partial ? CUT_OFF : "", "")
		.replace(/^\s*# [^\n]*(?:\n|$)/, "")
		.replace(/^(?:[ \t]*\n)+/, "")
		.trimEnd();
	return { body, ...(summary && cleanNote(summary) ? { note: cleanNote(summary) } : {}) };
}
