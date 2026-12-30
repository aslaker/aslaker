// Suggestion cards in Revise, as the page and its server both see them: the
// passage a card is about, where that passage is now, and what a reply says.
import type { AgentId } from "../server/types.ts";
import { startOfText, type AgentSetting } from "./agents.ts";

/** Who can be asked about a selection, in the toolbar's order. */
export const ASKABLE = ["editor", "skeptic", "drafter"] as const satisfies readonly AgentId[];
export type Askable = (typeof ASKABLE)[number];
export const isAskable = (id: unknown): id is Askable => (ASKABLE as readonly unknown[]).includes(id);

/** A passage of post.md's body: what it says, and enough around it to find it again. */
export interface Anchor {
	/** Where the passage started in the body. */
	from: number;
	/** The selection, without blanks at its ends. */
	text: string;
	/** Up to 32 characters on each side. Fewer: the body starts or ends there. */
	before: string;
	after: string;
	/** The body had the same words more than once: of the `of` places with a neighbor like this one's, it was number `nth`, from 0. */
	repeated?: { nth: number; of: number };
}

const AROUND = 32;
/** The fewest characters that aren't in a text twice by coincidence. */
const DISTINCT = 24;

/** Every place `text` starts at in `body`, overlapping ones too. */
function places(body: string, text: string): number[] {
	const found: number[] = [];
	if (!text) return found;
	for (let at = body.indexOf(text); at !== -1; at = body.indexOf(text, at + 1)) found.push(at);
	return found;
}

/** The passage from `from` to `to`, or null when it's only blanks. */
export function anchorOf(body: string, from: number, to: number): Anchor | null {
	const selected = body.slice(from, to);
	const text = selected.trim();
	if (!text) return null;
	const at = from + selected.length - selected.trimStart().length;
	const end = at + text.length;
	const anchor = { from: at, text, before: body.slice(Math.max(0, at - AROUND), at), after: body.slice(end, end + AROUND) };
	if (places(body, text).length === 1) return anchor;
	const { either } = fits(body, anchor);
	return { ...anchor, repeated: { nth: either.indexOf(at), of: either.length } };
}

/** Where the passage's words are: everywhere, with both its neighbors, and with at least one. */
function fits(body: string, { text, before, after }: Anchor) {
	const found = places(body, text);
	// A short neighbor reaches the body's edge, and has to do so still: else an empty one would fit anywhere.
	const follows = (at: number) => body.slice(0, at).endsWith(before) && (before.length === AROUND || at === before.length);
	const precedes = (at: number) => {
		const end = at + text.length;
		return body.startsWith(after, end) && (after.length === AROUND || end + after.length === body.length);
	};
	return { found, both: found.filter((at) => follows(at) && precedes(at)), either: found.filter((at) => follows(at) || precedes(at)) };
}

/** Where the passage is in `body` now, or null when its text changed (REQ-45). The same words elsewhere never count. */
export function locate(body: string, anchor: Anchor): number | null {
	const { from, text, repeated } = anchor;
	const { found, both, either } = fits(body, anchor);
	// The nearest one could be another copy. With one of them gone or new, nothing tells whether it's this one.
	if (repeated) return either.length === repeated.of ? either[repeated.nth]! : null;
	const nearest = (all: number[]) => all.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
	if (both.length) return nearest(both);
	if (either.length) return nearest(either);
	return found.length === 1 && text.length >= DISTINCT ? found[0]! : null;
}

/** `body` with `text` in place of the passage at `at`. */
export const replaceAt = (body: string, at: number, { text: old }: Anchor, text: string) => body.slice(0, at) + text + body.slice(at + old.length);

export type CardOutcome = "done" | "stopped" | "error";

/** A question about a passage, and its reply once it ended. */
export interface Card {
	id: string;
	agent: Askable;
	/** When it was asked, ISO. */
	at: string;
	anchor: Anchor;
	/** "running" is never stored. */
	outcome: "running" | CardOutcome;
	reason: string;
	/** The text the agent suggests, with the file's line endings. The passage itself: no change. Missing: the reply had none. */
	replacement?: string;
	error?: string;
	/** What it ran on (REQ-50.1). Missing when the setting was the error. */
	setting?: AgentSetting;
	/** The commit the human-first gate made for it. */
	gate?: string;
	costUsd?: number;
	/** The agent's text is in a commit, but Adam's own edit of it isn't: accepting again would apply it twice. */
	applied?: true;
}

/** True when a card's passage isn't in the text anymore, so it can only be dismissed. */
export const isStale = (card: Card, body: string) => card.applied === true || locate(body, card.anchor) === null;

const lf = (text: string) => text.replace(/\r\n?/g, "\n");

export const suggestsChange = ({ outcome, replacement, anchor }: Card) =>
	outcome === "done" && replacement !== undefined && lf(replacement) !== lf(anchor.text);

/** Whether Retry does anything for a card. */
export const canAskAgain = ({ outcome }: Card) => outcome === "error" || outcome === "stopped";

/** One line for screen readers when a card's reply ends (REQ-86). */
export function cardSentence(card: Card): string {
	const who = startOfText(card.agent);
	if (card.outcome === "error") return `${who} failed: ${card.error ?? "Unknown error"}`;
	if (card.outcome === "stopped") return `${who} was stopped`;
	return suggestsChange(card) ? `${who} suggested a change` : `${who} suggested no change`;
}

const OPEN = "<replacement>";
const CLOSE = "</replacement>";

/** The reason in a reply that's still streaming: the block never shows, not even its half-written tag. */
export function streamedReason(text: string): string {
	const open = text.indexOf(OPEN);
	if (open !== -1) return text.slice(0, open).trimEnd();
	const tag = text.lastIndexOf("<");
	return (tag !== -1 && OPEN.startsWith(text.slice(tag)) ? text.slice(0, tag) : text).trimEnd();
}

/** A finished reply's reason and its one replacement, in the file's line endings. Without exactly one block there is none. */
export function splitReplacement(text: string, eol: "\n" | "\r\n" = "\n"): { reason: string; replacement?: string } {
	const open = text.indexOf(OPEN);
	const close = text.indexOf(CLOSE);
	const once = open !== -1 && close > open && open === text.lastIndexOf(OPEN) && close === text.lastIndexOf(CLOSE);
	if (!once) return { reason: streamedReason(text).trim() };
	const reason = [text.slice(0, open), text.slice(close + CLOSE.length)].map((part) => part.trim()).filter(Boolean).join("\n\n");
	const replacement = lf(text.slice(open + OPEN.length, close))
		.replace(/^(?:[ \t]*\n)+/, "")
		.trimEnd()
		.replaceAll("\n", eol);
	return { reason, replacement };
}

/** What `POST /ask` asks for, beside the edits. `from` is an offset in post.md's body. */
export type AskRequest = { agent: Askable; from: number; text: string } | { retry: string };

/** `GET /cards`. `running`: one is being asked, in this tab or another. */
export interface CardsView {
	cards: Card[];
	running: boolean;
}

/** `POST /ask`'s server-sent events: the card as it's asked, the reply, the ended card, then `done` or `error`. */
export type CardEvent =
	| { type: "card"; data: { card: Card } }
	| { type: "start"; data: { setting: AgentSetting } }
	| { type: "delta"; data: { text: string } }
	/** The agent started a new message: what streamed so far isn't the reply. */
	| { type: "reset"; data: object }
	| { type: "done"; data: object }
	| { type: "error"; data: { message: string } };
