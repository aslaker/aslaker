// Suggestion cards in Revise: a question about selected text, the reply as a
// card, and accepting or dismissing it. Only an accepted card reaches the
// post, through the saver.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { AGENT_NAMES, settingText, startOfText } from "../../shared/agents.ts";
import {
	anchorOf,
	ASKABLE,
	canAskAgain,
	isAskable,
	locate,
	splitReplacement,
	streamedReason,
	suggestsChange,
	type Anchor,
	type Askable,
	type AskRequest,
	type Card,
	type CardEvent,
	type CardsView,
} from "../../shared/cards.ts";
import { lineEnding, splitFile } from "../../shared/front-matter.ts";
import { STEP_NAMES, type PendingEdits, type PostFiles, type PostView } from "../../shared/post.ts";
import { fieldsOf } from "../../shared/shape.ts";
import { SLUG_RE, StudioError } from "../files.ts";
import { assertCanWrite, type GitPort } from "../git.ts";
import { writeLocal } from "../local-files.ts";
import { assertWritable, readPost } from "../post-files.ts";
import { HALF_SAVED, TEXT_CHANGED, type SaveResult, type Saver } from "../saver.ts";
import { reviseRole, selectionMessage } from "./roles.ts";
import type { RunAgent } from "./run.ts";
import type { Slots } from "./slots.ts";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const cardsFile = (slug: string) => `.studio/cards/${slug}.json`;

const isCard = (card: Card | null) =>
	typeof card?.id === "string" && isAskable(card.agent) && typeof card.reason === "string" && typeof card.anchor?.text === "string" && typeof card.anchor.from === "number" && typeof card.anchor.before === "string" && typeof card.anchor.after === "string";

/** The post's cards; none when there's no file. One that doesn't read is an error: a write would replace what it holds. */
async function readCards(root: string, slug: string): Promise<Card[]> {
	if (!SLUG_RE.test(slug)) return [];
	const file = cardsFile(slug);
	let text: string;
	try {
		text = await readFile(path.join(root, file), "utf8");
	} catch (err) {
		const { code } = err as NodeJS.ErrnoException;
		if (code === "ENOENT") return [];
		throw new StudioError(500, `Can't read ${file} (${code ?? "unknown error"})`);
	}
	try {
		const { cards } = JSON.parse(text) as { cards: Card[] };
		if (Array.isArray(cards) && cards.every(isCard)) return cards;
	} catch {
		// Said below.
	}
	throw new StudioError(500, `${file} isn't a list of cards the studio can read. Fix it, or move it away to start a new one.`);
}

export type SendCard = (event: CardEvent) => void;

export interface Cards {
	view(slug: string): Promise<CardsView>;
	/**
	 * Asks one agent about a passage, to the end. Until `open` is called nothing
	 * was sent to it, and an error is thrown as any other route's. `closed` is
	 * the connection going away, which counts as Stop.
	 */
	ask(slug: string, edits: PendingEdits, request: AskRequest, connection: { open(): SendCard; closed: AbortSignal }): Promise<void>;
	accept(slug: string, id: string, edits: PendingEdits, edited?: string): Promise<SaveResult>;
	dismiss(slug: string, id: string): Promise<void>;
	/** Restores a version with no agent beside it (REQ-59). */
	restore(slug: string, edits: PendingEdits, sha: string): Promise<SaveResult>;
}

export function createCards({ root, git, saver, slots, runAgent }: { root: string; git: GitPort; saver: Saver; slots: Slots; runAgent: RunAgent }): Cards {
	/** One change of a cards file at a time: an ask can end while Adam dismisses another card. */
	let tail: Promise<unknown> = Promise.resolve();
	const update = (slug: string, change: (cards: Card[]) => Card[]): Promise<void> => {
		const result = tail.then(async () => {
			const before = await readCards(root, slug);
			const after = change(before);
			if (after.length || before.length) await writeLocal(path.join(root, cardsFile(slug)), { cards: after });
		});
		tail = result.catch(() => {});
		return result;
	};
	const without = (id: string) => (cards: Card[]) => cards.filter((card) => card.id !== id);

	/** Refuses another post and blocked git, before anything is written or sent. */
	async function writable(slug: string) {
		const facts = await git.state();
		assertCanWrite(facts);
		assertWritable(slug, facts.branch);
	}

	async function check(slug: string): Promise<PostView> {
		await writable(slug);
		const view = await readPost(root, slug, git);
		if (view.frontMatterError) {
			throw new StudioError(409, `Fix the post first: ${view.frontMatterError.field}: ${view.frontMatterError.message}`);
		}
		if (view.step !== "revise") throw new StudioError(409, `Suggestions are for Revise, and this post is in ${STEP_NAMES[view.step ?? "seed"]}`);
		return view;
	}

	async function find(slug: string, id: string): Promise<Card> {
		const card = (await readCards(root, slug)).find((c) => c.id === id);
		if (!card) throw new StudioError(404, "That suggestion is gone");
		return card;
	}

	const bodyOf = (files: PostFiles) => splitFile(files["post.md"] ?? "").text;

	/** Who is asked, and where the passage is in a body. */
	async function resolve(slug: string, request: AskRequest): Promise<{ agent: Askable; id: string; place(body: string): Anchor }> {
		const placed = (anchor: Anchor | null) => {
			if (!anchor) throw new StudioError(409, "The selected text changed, so nothing was sent. Select it again.");
			return anchor;
		};
		if ("retry" in request) {
			const card = await find(slug, request.retry);
			if (!canAskAgain(card)) throw new StudioError(409, `${startOfText(card.agent)} has already replied`);
			return {
				agent: card.agent,
				id: card.id,
				place(body) {
					const at = locate(body, card.anchor);
					return placed(at === null ? null : anchorOf(body, at, at + card.anchor.text.length));
				},
			};
		}
		const { agent, from, text } = request;
		return {
			agent,
			id: randomUUID(),
			place: (body) => placed(body.startsWith(text, from) ? anchorOf(body, from, from + text.length) : null),
		};
	}

	return {
		async view(slug) {
			return { cards: await readCards(root, slug), running: slots.of(slug)?.kind === "ask" };
		},

		async ask(slug, edits, request, { open, closed }) {
			let send: SendCard | null = null;
			await slots
				.hold(slug, "ask", async (slot) => {
					const before = await check(slug);
					// A file that doesn't read couldn't take the reply: refused before anything is committed or sent.
					await readCards(root, slug);
					const { agent, id, place } = await resolve(slug, request);
					// Another version on disk is the gate's to refuse: it tells the page to look.
					if (edits.base === before.contentHash) place(bodyOf({ ...before.files, ...edits.files }));
					const controller = new AbortController();
					slot.agents.set(agent, controller);

					const gate = await saver.gate(slug, edits, agent);
					try {
						const { view } = gate;
						const body = bodyOf(view.files);
						const anchor = place(body);
						const asked: Card = { id, agent, at: new Date().toISOString(), anchor, outcome: "running", reason: "", ...(gate.sha ? { gate: gate.sha } : {}) };
						send = open();
						const stop = () => controller.abort();
						if (closed.aborted) stop();
						else closed.addEventListener("abort", stop, { once: true });
						send({ type: "card", data: { card: asked } });

						const version = view.versions.at(-1)?.n;
						const ran = await runAgent({
							agent,
							controller,
							start(setting) {
								send!({ type: "start", data: { setting } });
								return {
									role: reviseRole(agent),
									context: {
										step: "revise",
										fields: fieldsOf(view.files),
										body,
										...(version === undefined ? {} : { version }),
										seed: splitFile(view.files["seed.md"] ?? "").text,
										notes: view.files["notes.md"] ?? "",
										alongside: [],
										comments: [],
									},
									message: selectionMessage(body, anchor),
								};
							},
							onDelta: (text) => send!({ type: "delta", data: { text } }),
							onReset: () => send!({ type: "reset", data: {} }),
						});
						const card: Card = {
							...asked,
							...(ran.setting ? { setting: ran.setting } : {}),
							...(ran.costUsd === undefined ? {} : { costUsd: ran.costUsd }),
							...ended(agent, ran, lineEnding(splitFile(view.files["post.md"]!))),
						};
						await update(slug, (cards) => [...without(id)(cards), card]);
						send({ type: "card", data: { card } });
					} finally {
						if (gate.sha) await saver.pushAfter();
					}
				})
				.catch((err: unknown) => {
					if (!send) throw err;
					if (!(err instanceof StudioError)) console.error("[writing-studio] asking about a selection failed:", err);
					send({ type: "error", data: { message: messageOf(err) } });
					send = null;
				});
			// After the slot is free, so the page can move on at once.
			(send as SendCard | null)?.({ type: "done", data: {} });
		},

		accept: (slug, id, edits, edited) =>
			slots.hold(slug, "accept", async () => {
				await check(slug);
				const card = await find(slug, id);
				if (card.applied) throw new StudioError(409, TEXT_CHANGED);
				if (!suggestsChange(card) || !card.setting) throw new StudioError(409, "This card has no change to accept");
				let sha: string;
				try {
					({ sha } = await saver.accept(slug, edits, {
						agent: card.agent,
						setting: settingText(card.setting),
						anchor: card.anchor,
						replacement: card.replacement!,
						...(edited === undefined ? {} : { edited }),
					}));
				} catch (err) {
					if (err instanceof StudioError && err.code === HALF_SAVED) {
						await update(slug, (cards) => cards.map((c) => (c.id === id ? { ...c, applied: true } : c))).catch((e: unknown) => console.error("[writing-studio] couldn't mark the card:", e));
						await saver.pushAfter();
					}
					throw err;
				}
				// The commits are made: a card that stays behind must not look like a failed save.
				await update(slug, without(id)).catch((err: unknown) => console.error("[writing-studio] couldn't remove the card:", err));
				await saver.pushAfter();
				return { sha, view: await readPost(root, slug, git), state: await saver.state() };
			}),

		async dismiss(slug, id) {
			assertWritable(slug, await git.currentBranch());
			await update(slug, without(id));
		},

		restore: (slug, edits, sha) =>
			slots.hold(slug, "restore", async () => {
				await writable(slug);
				const restored = await saver.restore(slug, edits, sha);
				await saver.pushAfter();
				return { ...restored, view: await readPost(root, slug, git), state: await saver.state() };
			}),
	};
}

/** What the card says once the agent ended. */
function ended(agent: Askable, { outcome, text, error, timedOut }: Awaited<ReturnType<RunAgent>>, eol: "\n" | "\r\n"): Pick<Card, "outcome" | "reason" | "replacement" | "error"> {
	const reason = streamedReason(text).trim();
	if (timedOut !== undefined) return { outcome: "error", reason, error: timedOut };
	if (outcome !== "done") return { outcome, reason, ...(error === undefined ? {} : { error }) };
	const reply = splitReplacement(text, eol);
	if (reply.replacement === undefined) return { outcome: "error", reason, error: `${startOfText(agent)}'s reply didn't have exactly one replacement, so there's nothing to accept` };
	return { outcome, ...reply };
}

/** `POST /ask`'s request, from an unchecked body. */
export function askFrom({ retry, agent, from, text }: Record<string, unknown>): AskRequest {
	if (retry !== undefined) {
		if (typeof retry !== "string") throw new StudioError(400, "retry has to be a card's id");
		return { retry };
	}
	if (!isAskable(agent)) throw new StudioError(400, `Ask one of ${ASKABLE.map((id) => AGENT_NAMES[id]).join(", ")}, not ${JSON.stringify(agent)}`);
	if (typeof from !== "number" || !Number.isInteger(from) || from < 0 || typeof text !== "string" || !text.trim()) {
		throw new StudioError(400, "Send the selected text, and from, where it starts in the body");
	}
	return { agent, from, text };
}
