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
