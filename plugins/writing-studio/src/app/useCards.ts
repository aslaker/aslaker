// The suggestion cards of one post, as the page sees them: asking about a
// selection, the reply that's streaming, and accepting or dismissing a card.
import { useCallback, useEffect, useRef, useState } from "react";

import { startOfText, type AgentSetting } from "../shared/agents.ts";
import { cardSentence, locate, type Anchor, type Askable, type AskRequest, type Card, type CardEvent } from "../shared/cards.ts";
import { splitFile } from "../shared/front-matter.ts";
import type { PendingEdits } from "../shared/post.ts";
import { acceptCard, ApiError, dismissCard, getCards, startAsk, stopTurn } from "./api.ts";
import { useGit } from "./git.tsx";
import type { PostEditing } from "./useEditing.ts";

/** The card whose reply is on its way. */
export interface LiveCard {
	card: Card;
	text: string;
	setting?: AgentSetting;
	stopping?: true;
}

export interface Cards {
	/** The ended ones. A card that's being asked again isn't among them. */
	cards: Card[];
	live: LiveCard | null;
	/** An agent is replying, or about to, here or in another tab: no step may change (REQ-13). */
	asking: boolean;
	/** The card that's being saved. The post's text is locked meanwhile. */
	saving: string | null;
	/** Why the last question didn't go through, or the cards don't load. */
	error: string | null;
	/** What went wrong with a card, by its id. */
	problems: Record<string, string>;
	/** Adam's own text for a card he is editing, by its id. */
	drafts: Record<string, string>;
	/** A draft has text that's nowhere else, also while another step shows. */
	typed: boolean;
	/** One line for each ended reply, for screen readers (REQ-86). */
	said: { id: number; text: string }[];
	/** Goes up when a card is gone, and the focus belongs in the editor. */
	left: number;
	ask(agent: Askable, anchor: Anchor): void;
	retry(id: string): void;
	stop(): void;
	edit(id: string, text: string): void;
	accept(id: string, edited?: string): void;
	dismiss(id: string): void;
}

const NOT_SENT = "The post changed or was being saved, so nothing was sent. Check it, then try again.";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const without = <T,>(all: Record<string, T>, id: string) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));

/** `active`: the post is this worktree's, and in Revise. */
export function useCards(slug: string, active: boolean, post: PostEditing): Cards {
	const { take, refresh, listen } = useGit();
	const [cards, setCards] = useState<Card[]>([]);
	const [live, setLive] = useState<LiveCard | null>(null);
	/** A question of this page is running. */
	const [busy, setBusy] = useState(false);
	const [elsewhere, setElsewhere] = useState(false);
	const [saving, setSaving] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [problems, setProblems] = useState<Cards["problems"]>({});
	const [drafts, setDrafts] = useState<Cards["drafts"]>({});
	const [said, setSaid] = useState<Cards["said"]>([]);
	const [left, setLeft] = useState(0);
	/** Set at once, so a double click sends one request. */
	const mine = useRef(false);
	/** Goes up with each change made here, so a read that started before it isn't taken. */
	const changes = useRef(0);
	const latest = useRef(post);
	latest.current = post;

	const change = useCallback((next: (cards: Card[]) => Card[]) => {
		changes.current++;
		setCards(next);
	}, []);

	const load = useCallback(async (): Promise<void> => {
		const before = changes.current;
		try {
			const view = await getCards(slug);
			if (before !== changes.current) return load();
			setCards(view.cards);
			setElsewhere(view.running && !mine.current);
			setLoadError(null);
		} catch (err) {
			setLoadError(messageOf(err));
		}
	}, [slug]);
	useEffect(() => {
		if (!active) return;
		void load();
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		// Another tab may have accepted one.
		const stopListening = listen("committed", (data) => data.slug === slug && void load());
		return () => {
			window.removeEventListener("focus", onFocus);
			stopListening();
		};
	}, [active, load, listen, slug]);
	useEffect(() => {
		if (!active || !elsewhere) return;
		const timer = setInterval(() => void load(), 1000);
		return () => clearInterval(timer);
	}, [active, elsewhere, load]);

	function onEvent({ type, data }: CardEvent) {
		if (type === "card" && data.card.outcome === "running") setLive({ card: data.card, text: "" });
		else if (type === "card") {
			const { card } = data;
			change((all) => [...all.filter((c) => c.id !== card.id), card]);
			setLive(null);
			setSaid((all) => [...all, { id: all.length, text: cardSentence(card) }]);
		} else if (type === "start") setLive((l) => l && { ...l, setting: data.setting });
		else if (type === "delta") setLive((l) => l && { ...l, text: l.text + data.text });
		else if (type === "reset") setLive((l) => l && { ...l, text: "" });
		else if (type === "error") setError(data.message);
	}

	async function read(events: AsyncGenerator<CardEvent>) {
		let ended = false;
		try {
			for await (const event of events) {
				onEvent(event);
				ended ||= event.type === "done" || event.type === "error";
			}
		} catch {
			// Said below.
		}
		if (!ended) setError("The connection closed before the reply ended. Ask again.");
		mine.current = false;
		await load();
		setLive(null);
		setBusy(false);
	}

	/** Sends one question, once the unsaved edits are committed. `question` gets the body as the server will have it. */
	async function send(question: (body: string) => AskRequest) {
		if (mine.current || !active) return;
		mine.current = true;
		setBusy(true);
		setError(null);
		let events: AsyncGenerator<CardEvent> | null = null;
		try {
			events = await post.withEdits((edits: PendingEdits) => {
				const file = edits.files["post.md"] ?? latest.current.editing.view.files["post.md"] ?? "";
				return startAsk(slug, edits, question(splitFile(file).text));
			});
			if (!events) setError(NOT_SENT);
		} catch (err) {
			setError(messageOf(err));
			if (err instanceof ApiError && err.code === "blocked") await refresh();
		}
		if (events) return void read(events);
		mine.current = false;
		setBusy(false);
	}

	const note = (id: string, problem: string | null) => setProblems((all) => (problem === null ? without(all, id) : { ...all, [id]: problem }));
	const drop = (id: string) => {
		change((all) => all.filter((card) => card.id !== id));
		setDrafts((all) => without(all, id));
		note(id, null);
		setLeft((n) => n + 1);
	};

	return {
		cards: cards.filter((card) => card.id !== live?.card.id),
		live,
		asking: active && (busy || elsewhere),
		saving,
		error: error ?? loadError,
		problems,
		drafts,
		typed: cards.some(({ id, replacement = "" }) => drafts[id] !== undefined && drafts[id] !== replacement.replace(/\r\n?/g, "\n")),
		said,
		left,
		ask: (agent, anchor) =>
			void send((body) => {
				// Typed or saved between the click and now.
				const from = locate(body, anchor);
				if (from === null) throw new Error("The selected text changed, so nothing was sent. Select it again.");
				return { agent, from, text: anchor.text };
			}),
		retry: (id) => void send(() => ({ retry: id })),
		stop() {
			if (!live) return;
			setLive({ ...live, stopping: true });
			stopTurn(slug, live.card.agent).catch((err: unknown) => {
				setError(`Couldn't stop ${startOfText(live.card.agent)}: ${messageOf(err)}`);
				setLive((l) => l && { ...l, stopping: undefined });
			});
		},
		edit: (id, text) => setDrafts((all) => ({ ...all, [id]: text })),
		async accept(id, edited) {
			if (mine.current) return;
			mine.current = true;
			setSaving(id);
			note(id, null);
			try {
				const result = await post.withEdits((edits) => acceptCard(slug, id, edits, edited));
				if (!result) note(id, "The post changed or was being saved, so this wasn't. Check it, then try again.");
				else if ("halfSaved" in result) {
					change((all) => all.map((card) => (card.id === id ? { ...card, applied: true } : card)));
					note(id, result.halfSaved);
					await refresh();
				} else {
					take(result.state);
					drop(id);
					if (result.sha) post.tell(`Accepted as ${result.sha.slice(0, 7)}`);
				}
			} catch (err) {
				note(id, messageOf(err));
				if (err instanceof ApiError && err.code === "blocked") await refresh();
			} finally {
				mine.current = false;
				setSaving(null);
			}
		},
		async dismiss(id) {
			try {
				await dismissCard(slug, id);
				drop(id);
			} catch (err) {
				note(id, `Not dismissed: ${messageOf(err)}`);
			}
		},
	};
}
