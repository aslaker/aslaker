// Git's state for the whole page: one fetch, one event stream, and the
// refresh, Sync and Retry that the save badge offers.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { badgeState, canAutoRetry, type GitState } from "../shared/badge.ts";
import type { StudioEvent, StudioState } from "../server/saver.ts";
import * as api from "./api.ts";

type EventOf<T extends StudioEvent["type"]> = Extract<StudioEvent, { type: T }>["data"];

export interface Git {
	/** Null until the first answer. */
	git: GitState | null;
	/** Why the last refresh, Sync or Retry got no answer. */
	problem: string | null;
	/** Takes the state a save answered with. */
	take(state: StudioState): void;
	refresh(): Promise<void>;
	sync(): Promise<void>;
	retry(): Promise<void>;
	/** Says the badge to screen readers: politely, or at once when nothing can be saved (REQ-85.1). */
	announce(text: string, blocked: boolean): void;
	/** Listens to the server's events. `reconnected` means some may have been missed. */
	listen<T extends "committed" | "disk-changed" | "idle-failed">(type: T, listener: (data: EventOf<T>) => void): () => void;
	listen(type: "reconnected", listener: () => void): () => void;
}

const GitContext = createContext<Git | null>(null);
export const useGit = () => useContext(GitContext)!;

export function GitProvider({ children }: { children: ReactNode }) {
	const [latest, setLatest] = useState<StudioState | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const current = useRef(latest);
	current.current = latest;
	/** The refresh, Sync or Retry that's running. A focus during it starts no second one. */
	const running = useRef(0);
	const listeners = useRef(new Map<string, Set<(data: never) => void>>());

	const take = useCallback((next: StudioState) => setLatest((old) => (old && old.at > next.at ? old : next)), []);
	const ask = useCallback(
		async (request: () => Promise<StudioState>) => {
			running.current++;
			try {
				take(await request());
				setProblem(null);
			} catch (err) {
				setProblem(err instanceof Error ? err.message : String(err));
			} finally {
				running.current--;
			}
		},
		[take],
	);
	const refresh = useCallback(() => ask(api.getState), [ask]);
	const sync = useCallback(() => ask(api.sync), [ask]);
	const retry = useCallback(() => ask(api.retry), [ask]);

	useEffect(() => {
		void refresh();
		// REQ-23 and REQ-28: back online or back in the window, retry what failed, else look again.
		const wake = () => {
			if (running.current) return;
			const git = current.current?.git;
			void (git && canAutoRetry(badgeState({ git, unsaved: false })) ? retry() : refresh());
		};
		window.addEventListener("focus", wake);
		window.addEventListener("online", wake);
		return () => {
			window.removeEventListener("focus", wake);
			window.removeEventListener("online", wake);
		};
	}, [refresh, retry]);

	useEffect(() => {
		const tell = (type: string, data?: unknown) => {
			for (const listener of listeners.current.get(type) ?? []) (listener as (data: unknown) => void)(data);
		};
		const source = new EventSource("/__studio/events");
		const on = (type: StudioEvent["type"], handle: (data: never) => void) =>
			source.addEventListener(type, (e) => handle(JSON.parse((e as MessageEvent<string>).data) as never));
		on("state", take);
		for (const type of ["committed", "disk-changed", "idle-failed"] as const) on(type, (data) => tell(type, data));
		let opened = false;
		source.addEventListener("open", () => {
			if (opened) {
				void refresh();
				tell("reconnected");
			}
			opened = true;
		});
		return () => source.close();
	}, [take, refresh]);

	const listen = useCallback((type: string, listener: (data: never) => void) => {
		const all = listeners.current;
		if (!all.has(type)) all.set(type, new Set());
		all.get(type)!.add(listener);
		return () => void all.get(type)!.delete(listener);
	}, []) as Git["listen"];

	const [said, setSaid] = useState({ text: "", blocked: false });
	const announce = useCallback((text: string, blocked: boolean) => setSaid({ text, blocked }), []);

	const git = latest?.git ?? null;
	const value = useMemo(
		() => ({ git, problem, take, refresh, sync, retry, announce, listen }),
		[git, problem, take, refresh, sync, retry, announce, listen],
	);
	return (
		<GitContext.Provider value={value}>
			{/* Both stay mounted from page to page, which is what makes screen readers read a change. */}
			<span role="status" className="ws-announce">
				{said.blocked ? "" : said.text}
			</span>
			<span aria-live="assertive" className="ws-announce">
				{said.blocked ? said.text : ""}
			</span>
			{children}
		</GitContext.Provider>
	);
}
