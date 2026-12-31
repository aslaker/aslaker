// Revise beside the text: the toolbar that asks an agent about the selection,
// and the suggestion cards next to the passages they're about.
import type { EditorView } from "@codemirror/view";
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { AGENT_NAMES, inText, sendNotice, settingText, type ThreadView } from "../shared/agents.ts";
import { anchorOf, ASKABLE, canAskAgain, isStale, locate, streamedReason, suggestsChange, type Anchor, type Card } from "../shared/cards.ts";
import { splitFile } from "../shared/front-matter.ts";
import { wordDiff } from "../shared/history.ts";
import { GateLine } from "./AgentRail.tsx";
import { Words } from "./Diff.tsx";
import { editedFiles, type Editing } from "./editing.ts";
import { Chip, Coded, Setting } from "./parts.tsx";
import type { Cards } from "./useCards.ts";

const GAP = 12;
/** Room for a tooltip under the toolbar. */
const TIP = 56;

/** post.md's body as the server splits it. Blank lines typed at the top of the editor aren't part of it. */
const bodyOf = (editing: Editing) => splitFile(editedFiles(editing)["post.md"] ?? "").text;

/** Offsets in the body and positions in the editor, which counts a CRLF as one. */
function between(view: EditorView, body: string) {
	const { state } = view;
	const text = state.sliceDoc();
	const extra = text.length - body.length;
	const wide = state.lineBreak.length - 1;
	return {
		offset: (pos: number) => Math.max(0, state.sliceDoc(0, pos).length - extra),
		position: (offset: number) => {
			const at = offset + extra;
			return Math.min(state.doc.length, at - wide * (text.slice(0, at).split(state.lineBreak).length - 1));
		},
	};
}

/** Where a position is on the screen. Null without layout, as in a test. */
function lineAt(view: EditorView, pos: number): { top: number; bottom: number } | null {
	try {
		const exact = view.coordsAtPos(pos);
		if (exact) return exact;
		// Not drawn, because it's scrolled away: the editor knows about where its line is.
		const line = view.lineBlockAt(pos);
		return { top: view.documentTop + line.top, bottom: view.documentTop + line.bottom };
	} catch {
		return null;
	}
}

interface ToolbarProps {
	thread: ThreadView | null;
	/** Why nothing can be asked now. */
	off: string | null;
	onAsk(agent: (typeof ASKABLE)[number]): void;
	onLeave(): void;
	ref: RefObject<HTMLDivElement | null>;
}

function AskToolbar({ thread, off, onAsk, onLeave, ref }: ToolbarProps) {
	const id = useId();
	return (
		<div
			ref={ref}
			role="toolbar"
			aria-label="Ask about selection"
			className="ws-ask"
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				e.stopPropagation();
				onLeave();
			}}
		>
			{ASKABLE.map((agent) => {
				const result = thread?.settings[agent];
				return (
					<span key={agent} className="ws-tip">
						<button
							type="button"
							className="ws-button ws-ask-button"
							disabled={!result || off !== null}
							aria-describedby={`${id}-${agent}`}
							// Keeps the selection: a click would move the focus first.
							onMouseDown={(e) => e.preventDefault()}
							onClick={() => onAsk(agent)}
						>
							<span aria-hidden="true" className={`ws-dot ws-dot--${agent}`} />
							Ask {AGENT_NAMES[agent]}
						</button>
						<span role="tooltip" id={`${id}-${agent}`} className="ws-tip-text">
							{off ??
								(thread && result ? (
									<>
										{sendNotice([agent], thread.settings)}
										{" · "}
										{"setting" in result ? <span className="ws-mono">{settingText(result.setting)}</span> : <Coded>{result.error.message}</Coded>}
									</>
								) : (
									"Loading the agent settings…"
								))}
						</span>
					</span>
				);
			})}
		</div>
	);
}

interface CardProps {
	card: Card;
	stale: boolean;
	cards: Cards;
	/** Something else is being saved or asked, or nothing can be saved. */
	off: boolean;
}

function CardItem({ card, stale, cards, off }: CardProps) {
	const { id, agent, anchor, replacement = "", gate } = card;
	const live = cards.live?.card.id === id ? cards.live : null;
	const setting = live ? live.setting : card.setting;
	const change = suggestsChange(card);
	const draft = cards.drafts[id];
	const problem = cards.problems[id];
	const saving = cards.saving === id;
	const reason = live ? streamedReason(live.text) : card.reason;
	const status = live ? (live.stopping ? "Stopping…" : "Writing…") : stale ? "Text changed" : saving ? "Saving…" : "";
	return (
		<section aria-label={`Suggestion from ${inText(agent)}`} className={stale ? "ws-suggestion ws-suggestion--stale" : "ws-suggestion"} data-card>
			<div className="ws-suggestion-head">
				<Chip tone={agent}>{AGENT_NAMES[agent]}</Chip>
				{status && <span className={stale && !live ? "ws-stale" : undefined}>{status}</span>}
			</div>
			{gate && <GateLine sha={gate} />}
			{change && draft === undefined && (
				<p className="ws-change" tabIndex={0} role="group" aria-label="The change">
					<Words parts={wordDiff(anchor.text, replacement)} />
				</p>
			)}
			{change && draft !== undefined && (
				// Still there to copy when the card can't be saved anymore.
				<textarea aria-label="Your version of the suggestion" autoFocus readOnly={stale || saving} value={draft} onChange={(e) => cards.edit(id, e.target.value)} />
			)}
			{card.outcome === "done" && !change && <p>No change suggested</p>}
			{live && !reason && !live.stopping && <p className="ws-reason">Thinking…</p>}
			{reason && <p className="ws-reason">{reason}</p>}
			{card.outcome === "stopped" && <p className="ws-reason">Stopped. Nothing was suggested.</p>}
			{card.outcome === "error" && (
				<p className="ws-problem">
					<Coded>{card.error ?? "Unknown error"}</Coded>
				</p>
			)}
			{setting && <Setting setting={setting} />}
			{problem && (
				<p role="alert" className="ws-problem">
					{problem}
				</p>
			)}
			<div className="ws-suggestion-actions">
				{live ? (
					<button type="button" className="ws-button" disabled={live.stopping} onClick={cards.stop}>
						Stop
					</button>
				) : (
					<>
						{!stale && change && draft === undefined && (
							<>
								<button type="button" className="ws-button" disabled={off} onClick={() => cards.accept(id)}>
									Accept
								</button>
								<button type="button" className="ws-button" disabled={off} onClick={() => cards.edit(id, replacement.replace(/\r\n?/g, "\n"))}>
									Edit
								</button>
							</>
						)}
						{!stale && change && draft !== undefined && (
							<button type="button" className="ws-button" disabled={off} onClick={() => cards.accept(id, draft)}>
								Save edit
							</button>
						)}
						{!stale && canAskAgain(card) && (
							<button type="button" className="ws-button" disabled={off} onClick={() => cards.retry(id)}>
								Retry
							</button>
						)}
						<button type="button" className="ws-button" disabled={saving} onClick={() => cards.dismiss(id)}>
							Dismiss
						</button>
					</>
				)}
			</div>
		</section>
	);
}

interface Props {
	/** The editor of post.md. */
	view: EditorView | null;
	editing: Editing;
	cards: Cards;
	thread: ThreadView | null;
	/** Why nothing can be saved or asked now. */
	off: string | null;
	/** This sets it to what has to run when the editor's text, selection or layout changes. */
	onLayout: RefObject<(() => void) | null>;
	tell(note: string): void;
}

export function ReviseLayer({ view, editing, cards, thread, off, onLayout, tell }: Props) {
	const layer = useRef<HTMLDivElement>(null);
	const toolbar = useRef<HTMLDivElement>(null);
	const [, draw] = useState(0);
	const [dragging, setDragging] = useState(false);

	useLayoutEffect(() => {
		onLayout.current = () => draw((n) => n + 1);
		return () => {
			onLayout.current = null;
		};
	}, [onLayout]);
	// The toolbar waits until the mouse is up, so it's never in the way of a selection being made.
	useEffect(() => {
		if (!view) return;
		const down = () => setDragging(true);
		const up = () => setDragging(false);
		view.contentDOM.addEventListener("pointerdown", down);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
		return () => {
			view.contentDOM.removeEventListener("pointerdown", down);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
		};
	}, [view]);

	const body = bodyOf(editing);
	const at = view && between(view, body);
	const range = view?.state.selection.main;
	const selected: Anchor | null = at && range && !range.empty ? anchorOf(body, at.offset(range.from), at.offset(range.to)) : null;
	// Once asked about, a selection doesn't offer it again by itself: ⌘K does.
	const [asked, setAsked] = useState("");
	// Its text, not where it is: a card accepted above it moves it.
	const key = selected?.text ?? "";
	// Another selection, or none: the same one made again is a new one.
	if (asked && asked !== key) setAsked("");
	const ready = selected !== null && !cards.asking && !dragging;
	const shown = ready && asked !== key;
	const focusing = useRef(false);
	useLayoutEffect(() => {
		if (!shown || !focusing.current) return;
		focusing.current = false;
		toolbar.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
	});

	const placed = [...cards.cards, ...(cards.live ? [cards.live.card] : [])]
		.map((card) => {
			const found = locate(body, card.anchor);
			// A stale card stays about where its text was.
			return { card, offset: found ?? Math.min(card.anchor.from, body.length) };
		})
		.sort((a, b) => a.offset - b.offset || a.card.at.localeCompare(b.card.at));

	/** Puts each card level with its passage, or under the card above it, and the toolbar under the selection. */
	const place = () => {
		const box = layer.current;
		if (!box) return;
		const origin = box.getBoundingClientRect().top;
		let floor = Number.NEGATIVE_INFINITY;
		[...box.querySelectorAll<HTMLElement>("[data-card]")].forEach((element, i) => {
			const line = view && at && placed[i] ? lineAt(view, at.position(placed[i].offset)) : null;
			const top = Math.max(line ? line.top - origin : 0, floor, 0);
			element.style.top = `${top}px`;
			floor = top + element.offsetHeight + GAP;
		});
		const bar = toolbar.current;
		if (!bar || !view || !range) return;
		const line = lineAt(view, range.to);
		const pane = box.closest(".ws-scroll")?.getBoundingClientRect();
		const under = line ? line.bottom + 10 : origin;
		// A long selection ends below the pane: the toolbar stays in sight.
		const top = pane ? Math.max(pane.top + 8, Math.min(under, pane.bottom - bar.offsetHeight - TIP)) : under;
		bar.style.top = `${top - origin}px`;
	};
	const placeNow = useRef(place);
	placeNow.current = place;
	useLayoutEffect(place);
	useEffect(() => {
		const box = layer.current!;
		const again = () => placeNow.current();
		const scroller = box.closest(".ws-scroll");
		scroller?.addEventListener("scroll", again, { passive: true });
		return () => scroller?.removeEventListener("scroll", again);
	}, []);
	const ids = placed.map(({ card }) => card.id).join();
	useEffect(() => {
		if (typeof ResizeObserver === "undefined") return;
		// A card grows as its reply streams or its text is edited.
		const observer = new ResizeObserver(() => placeNow.current());
		observer.observe(layer.current!);
		for (const element of layer.current!.querySelectorAll("[data-card]")) observer.observe(element);
		return () => observer.disconnect();
	}, [ids]);

	const usable = off === null && thread !== null;
	const latest = useRef({ ready, usable, off, asking: cards.asking, tell });
	latest.current = { ready, usable, off, asking: cards.asking, tell };
	useEffect(() => {
		const mac = /Mac|iP(?:hone|ad)/.test(navigator.platform);
		const onKey = (e: KeyboardEvent) => {
			// On a Mac, Ctrl+K deletes to the end of the line.
			if (e.key.toLowerCase() !== "k" || e.shiftKey || e.altKey || !(e.metaKey || (e.ctrlKey && !mac))) return;
			e.preventDefault();
			const now = latest.current;
			if (now.ready && now.usable) {
				// The toolbar may have to come back first.
				focusing.current = true;
				setAsked("");
				draw((n) => n + 1);
			} else now.tell(now.asking ? "An agent is still replying. Stop it, or wait until it's done" : !now.ready ? "Select the text to ask about first" : (now.off ?? "The agent settings are still loading"));
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);

	return (
		<div ref={layer} className="ws-layer">
			{shown && (
				<AskToolbar
					ref={toolbar}
					thread={thread}
					off={off}
					onLeave={() => view?.focus()}
					onAsk={(agent) => {
						cards.ask(agent, selected);
						setAsked(key);
						view?.focus();
					}}
				/>
			)}
			{placed.map(({ card }) => (
				<CardItem key={card.id} card={card} stale={isStale(card, body)} cards={cards} off={off !== null || cards.asking || cards.saving !== null} />
			))}
			{/* Only ended replies are said, once each (REQ-86). */}
			<div role="log" aria-live="polite" aria-label="Finished suggestions" className="ws-announce">
				{cards.said.map(({ id, text }) => (
					<p key={id}>{text}</p>
				))}
			</div>
		</div>
	);
}
