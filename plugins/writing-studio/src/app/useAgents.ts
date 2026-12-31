// The agents of one post, as the page sees them: the thread, what's streaming,
// and asking, stopping and keeping.
import { useCallback, useEffect, useRef, useState } from "react";

import type { AgentId } from "../server/types.ts";
import {
	addressees,
	startOfText,
	type AgentSetting,
	type Reply,
	type Round,
	type ThreadView,
	type TurnEvent,
	type TurnRequest,
} from "../shared/agents.ts";
import type { Step } from "../shared/post.ts";
import { ApiError, getThread, keepPartial, startTurn, stopTurn } from "./api.ts";
import { useGit } from "./git.tsx";
import type { PostEditing } from "./useEditing.ts";

/** A reply on its way. */
export interface Live {
	round: string;
	text: string;
	setting?: AgentSetting;
	stopping?: true;
}

export interface Agents {
	/** Null until the first answer. */
	thread: ThreadView | null;
	live: Partial<Record<AgentId, Live>>;
	/** An agent is replying, or about to: no step may change (REQ-13). */
	replying: boolean;
	/** The Drafter is. */
	drafting: boolean;
	/** The post's text is being written, by the Drafter or from its stopped draft: Adam can't type in it for now. */
	locked: boolean;
	/** Why the last request didn't go through, or the thread doesn't load. */
	error: string | null;
	/** One line for each finished reply, for screen readers (REQ-86). */
	said: { id: number; text: string }[];
	/** False when nothing was sent, so the message has to stay. */
	ask(request: TurnRequest): Promise<boolean>;
	stop(agent: AgentId): void;
	keep(): Promise<void>;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function sentence({ agent, outcome, version, error }: Reply): string | null {
	const who = startOfText(agent);
	if (outcome === "stopped") return null;
	if (outcome === "error") return `${who} failed: ${error}`;
	return version ? `${who} wrote v${version.n}: ${version.note}` : `${who} replied`;
}

const withRound = (rounds: Round[], round: Round) =>
	rounds.some((r) => r.id === round.id) ? rounds.map((r) => (r.id === round.id ? round : r)) : [...rounds, round];

/** `step` is null on a read-only post, where nothing is ever sent. */
export function useAgents(slug: string, step: Step | null, post: PostEditing): Agents {
	const { take, refresh } = useGit();
	const [thread, setThread] = useState<ThreadView | null>(null);
	const [live, setLive] = useState<Agents["live"]>({});
	/** A request of this page is running. It ends after the last reply. */
	const [busy, setBusy] = useState(false);
	/** The agents it asked who haven't finished. */
	const [waiting, setWaiting] = useState<readonly AgentId[]>([]);
	const [keeping, setKeeping] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [said, setSaid] = useState<Agents["said"]>([]);
	/** Set at once, so a double click sends one request. */
	const mine = useRef(false);
	/** The read of the Drafter's new text. */
	const refreshing = useRef<Promise<void>>(Promise.resolve());

	const load = useCallback(async () => {
		try {
			const next = await getThread(slug);
			// During this page's own turn, its events are newer than any read of the files.
			setThread((old) => (mine.current && old ? { ...old, settings: next.settings } : next));
			setLoadError(null);
		} catch (err) {
			setLoadError(messageOf(err));
		}
	}, [slug]);
	useEffect(() => {
		void load();
		// The settings may have changed in another window (REQ-49).
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	// Another tab's turn, or this one's from before a reload: look again until it ends.
	const elsewhere = Boolean(thread?.running) && !busy;
	useEffect(() => {
		if (!elsewhere) return;
		const timer = setInterval(() => void load(), 1000);
		return () => clearInterval(timer);
	}, [elsewhere, load]);

	const change = (agent: AgentId, next: (old: Live) => Live) => setLive((all) => (all[agent] ? { ...all, [agent]: next(all[agent]) } : all));

	function onEvent({ type, data }: TurnEvent) {
		if (type === "round") {
			setThread((old) => old && { ...old, rounds: withRound(old.rounds, data.round) });
			setLive(Object.fromEntries(data.agents.map((agent) => [agent, { round: data.round.id, text: "" }])));
		} else if (type === "start") change(data.agent, (l) => ({ ...l, setting: data.setting }));
		else if (type === "delta") change(data.agent, (l) => ({ ...l, text: l.text + data.text }));
		else if (type === "reset") change(data.agent, (l) => ({ ...l, text: "" }));
		else if (type === "error") setError(data.message);
		else if (type === "reply") {
			const { reply } = data;
			setThread((old) => {
				const round = old?.rounds.find((r) => r.id === data.round);
				return old && round ? { ...old, rounds: withRound(old.rounds, { ...round, replies: { ...round.replies, [reply.agent]: reply } }) } : old;
			});
			setLive(({ [reply.agent]: _ended, ...rest }) => rest);
			const text = sentence(reply);
			if (text) setSaid((all) => [...all, { id: all.length, text }]);
			const ended = () => setWaiting((all) => all.filter((agent) => agent !== reply.agent));
			if (!reply.version) return ended();
			// The editor unlocks with the new text in it: typing in the old one would be a conflict.
			refreshing.current = post.refresh().finally(ended);
		}
	}

	/** The page's own request is over. The files have all of it now. */
	async function finish() {
		mine.current = false;
		await Promise.all([load(), refreshing.current]);
		setLive({});
		setWaiting([]);
		setBusy(false);
	}

	async function read(events: AsyncGenerator<TurnEvent>) {
		let ended = false;
		try {
			for await (const event of events) {
				onEvent(event);
				ended ||= event.type === "done" || event.type === "error";
			}
		} catch {
			// Said below.
		}
		if (!ended) setError("The connection closed before the reply ended. What had arrived is in the thread.");
		await finish();
	}

	/** Runs one request that commits the edits first. Null when it didn't go through; `error` says why. */
	async function attempt<T>(request: Parameters<typeof post.withEdits<T>>[0]): Promise<T | null> {
		if (mine.current || !step) return null;
		mine.current = true;
		setBusy(true);
		setError(null);
		let answer: T | null = null;
		try {
			answer = await post.withEdits(request);
			if (answer === null) setError("The post changed or was being saved, so nothing was sent. Check it, then try again.");
		} catch (err) {
			setError(messageOf(err));
			if (err instanceof ApiError && err.code === "blocked") await refresh();
		}
		if (answer === null) {
			mine.current = false;
			setWaiting([]);
			setBusy(false);
		}
		return answer;
	}

	const ask = async (request: TurnRequest) => {
		const agents = "retry" in request ? [request.retry.agent] : addressees("target" in request ? request.target : "all", step);
		if (!mine.current) setWaiting(agents);
		const events = await attempt((edits) => startTurn(slug, edits, request));
		if (events) void read(events);
		return events !== null;
	};

	// Who another tab asked isn't known here, so the text waits for all of them.
	const drafting = step === "draft" && (elsewhere || waiting.includes("drafter"));
	return {
		thread,
		live,
		replying: busy || elsewhere,
		drafting,
		locked: drafting || keeping,
		error: error ?? loadError,
		said,
		ask,
		stop(agent) {
			change(agent, (l) => ({ ...l, stopping: true }));
			stopTurn(slug, agent).catch((err: unknown) => {
				setError(messageOf(err));
				change(agent, ({ stopping: _stopping, ...l }) => l);
			});
		},
		async keep() {
			setKeeping(true);
			const result = await attempt((edits) => keepPartial(slug, edits));
			if (result) {
				take(result.state);
				await finish();
			}
			setKeeping(false);
		},
	};
}
