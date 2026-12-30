// What Finish does beside editing its fields: Clio's suggestions, the hero's
// upload, and the parts of the preflight that need the server.
import { useCallback, useEffect, useRef, useState } from "react";

import { startOfText, type AgentSetting } from "../shared/agents.ts";
import { fieldsNow, editedFiles, refusedFields } from "./editing.ts";
import type { Suggestable, SuggestEvent, Suggestion } from "../shared/finish.ts";
import { imageType, sizeWarning, tooLarge, WRONG_TYPE } from "../shared/image.ts";
import { failedText, preflightRows, type PreflightRow } from "../shared/preflight.ts";
import type { TagList } from "../server/tags.ts";
import { ApiError, getPreflight, getTags, startSuggest, stopTurn, uploadImage } from "./api.ts";
import { useGit } from "./git.tsx";
import type { PostEditing } from "./useEditing.ts";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

// --- Suggestions --------------------------------------------------------------

/** What shows below a field: Clio at work, her suggestion, or why there's none. */
export type Shown = { asking: true; setting?: AgentSetting; stopping?: true } | (Partial<Suggestion> & { asking?: undefined; error?: string });

export interface Suggestions {
	shown: Partial<Record<Suggestable, Shown>>;
	/** Clio is asked, or about to be: one field at a time, and no step may change (REQ-13). */
	asking: boolean;
	ask(field: Suggestable): void;
	stop(): void;
	/** Takes the suggestion away, accepted or not. */
	clear(field: Suggestable): void;
}

function useSuggestions(slug: string, post: PostEditing, say: (text: string) => void): Suggestions {
	const { refresh } = useGit();
	const [shown, setShown] = useState<Suggestions["shown"]>({});
	const [asking, setAsking] = useState<Suggestable | null>(null);
	/** Set at once, so a double click sends one request. */
	const mine = useRef(false);

	const show = (field: Suggestable, next: Shown | undefined) => setShown((all) => ({ ...all, [field]: next }));
	const fail = (field: Suggestable, error: string, setting?: AgentSetting) => {
		show(field, { error, ...(setting ? { setting } : {}) });
		say(`${startOfText("clio")} failed: ${error}`);
	};

	function onEvent(field: Suggestable, { type, data }: SuggestEvent) {
		if (type === "start") show(field, { asking: true, setting: data.setting });
		else if (type === "error") fail(field, data.message);
		else if (type === "suggestion") {
			if (data.outcome === "error") fail(field, data.error ?? "Unknown error", data.setting);
			else if (data.outcome === "stopped") show(field, undefined);
			else {
				show(field, data);
				say(`Clio suggested ${field === "title" && data.texts.length > 1 ? `${data.texts.length} titles` : `${field === "excerpt" ? "an" : "a"} ${field}`}`);
			}
		}
	}

	async function ask(field: Suggestable) {
		if (mine.current) return;
		mine.current = true;
		setAsking(field);
		show(field, { asking: true });
		let ended = false;
		try {
			const events = await post.withEdits((edits) => startSuggest(slug, edits, field));
			if (!events) {
				fail(field, "The post changed or was being saved, so nothing was sent. Check it, then try again.");
				ended = true;
			}
			for await (const event of events ?? []) {
				onEvent(field, event);
				ended ||= event.type === "done" || event.type === "error";
			}
			if (!ended) fail(field, "The connection closed before the reply ended");
		} catch (err) {
			fail(field, messageOf(err));
			if (err instanceof ApiError && err.code === "blocked") await refresh();
		} finally {
			mine.current = false;
			setAsking(null);
		}
	}

	return {
		shown,
		asking: asking !== null,
		ask: (field) => void ask(field),
		stop() {
			if (!asking) return;
			// Only while it's still asked: the suggestion can end before Stop does.
			const mark = (stopping?: true) =>
				setShown((all) => {
					const now = all[asking];
					return now?.asking ? { ...all, [asking]: { ...now, stopping } } : all;
				});
			mark(true);
			stopTurn(slug, "clio").catch(() => mark());
		},
		clear: (field) => show(field, undefined),
	};
}

// --- The hero -----------------------------------------------------------------

export interface HeroUpload {
	/** The file being checked or uploaded, or the one that failed. */
	current: { name: string; url: string; warning: string | null; error?: string; canRetry?: boolean } | null;
	/** It's on its way: Publish waits for it (REQ-12.3). */
	busy: boolean;
	/** The last finished one, shown from this laptop. */
	done: { key: string; url: string; warning: string | null } | null;
	/** Goes up with each finished upload, and the focus belongs in the alt text (REQ-71). */
	finished: number;
	choose(file: File): void;
	retry(): void;
	/** Stops the upload, or puts a failed one away. The hero stays as it was. */
	cancel(): void;
}

const NOT_AN_IMAGE = "This file can't be opened as an image, so it wasn't uploaded";

function useHeroUpload(slug: string, post: PostEditing, say: (text: string) => void): HeroUpload {
	const [current, setCurrent] = useState<HeroUpload["current"]>(null);
	const [busy, setBusy] = useState(false);
	const [done, setDone] = useState<HeroUpload["done"]>(null);
	const [finished, setFinished] = useState(0);
	const running = useRef<{ file: File; abort: AbortController } | null>(null);
	const file = useRef<File | null>(null);
	const urls = useRef<string[]>([]);
	const latest = useRef(post);
	latest.current = post;
	// Leaving the post stops the upload, as closing the tab does.
	useEffect(
		() => () => {
			running.current?.abort.abort();
			for (const url of urls.current) URL.revokeObjectURL(url);
		},
		[],
	);

	async function choose(chosen: File) {
		if (running.current) return;
		const run = { file: chosen, abort: new AbortController() };
		running.current = run;
		file.current = chosen;
		setBusy(true);
		const { name } = chosen;
		let shown: NonNullable<HeroUpload["current"]> = { name, url: "", warning: null };
		setCurrent(shown);
		const over = () => running.current !== run;
		const fail = (error: string, canRetry: boolean) => {
			setCurrent({ ...shown, error, canRetry });
			say(error);
		};
		try {
			const problem = tooLarge(chosen.size) ?? (imageType(new Uint8Array(await chosen.slice(0, 16).arrayBuffer())) ? null : WRONG_TYPE);
			if (over()) return;
			if (problem) return fail(problem, false);
			const size = await createImageBitmap(chosen).then(
				(bitmap) => {
					const { width, height } = bitmap;
					bitmap.close();
					return { width, height };
				},
				() => null,
			);
			if (over()) return;
			if (!size) return fail(NOT_AN_IMAGE, false);
			const url = URL.createObjectURL(chosen);
			urls.current.push(url);
			shown = { name, url, warning: sizeWarning(size) };
			setCurrent(shown);
			const { key } = await uploadImage(slug, chosen, run.abort.signal);
			if (over()) return;
			const { editing, setField } = latest.current;
			// Another image needs another text. The same one again keeps its own.
			if (fieldsNow(editing).hero !== key) {
				setField("hero", key);
				setField("heroAlt", null);
			}
			setDone({ key, url, warning: shown.warning });
			setCurrent(null);
			setFinished((n) => n + 1);
			say(`Uploaded ${name}. Write its alt text.`);
		} catch (err) {
			if (!over()) fail(err instanceof ApiError ? err.message : `Upload failed: ${messageOf(err)}`, true);
		} finally {
			if (!over()) {
				running.current = null;
				setBusy(false);
			}
		}
	}

	return {
		current,
		busy,
		done,
		finished,
		choose: (chosen) => void choose(chosen),
		retry: () => void (file.current && choose(file.current)),
		cancel() {
			const run = running.current;
			running.current = null;
			run?.abort.abort();
			setBusy(false);
			setCurrent(null);
			if (run) say("Upload canceled");
		},
	};
}

// --- The preflight ------------------------------------------------------------

export interface PreflightState {
	rows: PreflightRow[];
	/** The links row, until its first answer: they're being checked, or that failed. */
	links: { checking: true } | { error: string } | null;
	tags: TagList | null;
	/** Asks every link again. */
	recheck(): void;
}

function usePreflight(slug: string, active: boolean, post: PostEditing): PreflightState {
	const { editing } = post;
	const hash = editing.view.contentHash;
	const [tags, setTags] = useState<TagList | null>(null);
	const [links, setLinks] = useState<PreflightState["links"]>({ checking: true });
	const [row, setRow] = useState<PreflightRow | null>(null);
	/** Only the last request's answer counts. */
	const asked = useRef(0);

	const check = useCallback(
		async (fresh: boolean) => {
			const n = ++asked.current;
			setLinks({ checking: true });
			try {
				const { rows } = await getPreflight(slug, fresh);
				if (n !== asked.current) return;
				setRow(rows.find((r) => r.id === "links") ?? null);
				setLinks(null);
			} catch (err) {
				if (n === asked.current) setLinks({ error: messageOf(err) });
			}
		},
		[slug],
	);
	useEffect(() => {
		// "" is a version whose hash the page doesn't know yet; the real one follows.
		if (active && hash) void check(false);
	}, [active, hash, check]);

	useEffect(() => {
		if (!active) return;
		const load = () => void getTags().then(setTags, (err: unknown) => setTags((old) => old ?? { tags: null, error: `The tag list didn't load: ${messageOf(err)}` }));
		load();
		window.addEventListener("focus", load);
		return () => window.removeEventListener("focus", load);
	}, [active]);

	const fields = fieldsNow(editing);
	// Until the list is there, no tag is called new.
	const rows = preflightRows({ fields, post: editedFiles(editing)["post.md"] ?? "", tagList: tags ? tags.tags : fields.tags });
	return { rows: links || !row ? rows : [...rows, row], links, tags, recheck: () => void check(true) };
}

// --- All of it ----------------------------------------------------------------

export interface Finish {
	suggestions: Suggestions;
	upload: HeroUpload;
	preflight: PreflightState;
	/** The fields the front matter can't take. */
	refused: string[];
	/** One line for each thing that ended, for screen readers (REQ-86). */
	said: { id: number; text: string }[];
	/** What keeps the post from moving on to Publish, or null. */
	gate: string | null;
}

/** `active`: the post is this worktree's, and in Finish or Publish. */
export function useFinish(slug: string, active: boolean, post: PostEditing): Finish {
	const [said, setSaid] = useState<Finish["said"]>([]);
	const say = useCallback((text: string) => setSaid((all) => [...all, { id: all.length, text }]), []);
	const suggestions = useSuggestions(slug, post, say);
	const upload = useHeroUpload(slug, post, say);
	const preflight = usePreflight(slug, active, post);
	const refused = active ? refusedFields(post.editing) : [];
	const { links } = preflight;
	const gate = upload.busy
		? "Wait for the upload, or cancel it"
		: refused.length
			? `Can't save ${refused.join(", ")} yet`
			: (failedText(preflight.rows) ?? (!links ? null : "checking" in links ? "Checking the links…" : "The links couldn't be checked"));
	return { suggestions, upload, preflight, refused, said, gate };
}
