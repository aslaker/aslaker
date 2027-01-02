// The /studio page with fetch and the event stream stubbed: the list, a
// read-only post, editing and saving this worktree's post, the badge, and
// what goes wrong.
import { EditorView } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { badgeState, type GitState } from "../shared/badge.ts";
import { anchorOf, type Card, type CardEvent } from "../shared/cards.ts";
import type { HistoryRow } from "../shared/history.ts";
import type { PostRow, PostView } from "../shared/post.ts";
import type { AgentId } from "../server/types.ts";
import type { Reply, Round, SettingResult, ThreadView, TurnEvent } from "../shared/agents.ts";
import { ignoreContentReload, StudioApp } from "./StudioApp.tsx";
import { moveNote } from "./Workspace.tsx";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000 - 1000).toISOString();
const onB = { reason: "wrong-post", worktreePost: "b", branch: "blog/b" } as const;
const REASON = "Read-only · this worktree is for b";

const row = (slug: string, extra: Partial<PostRow> = {}): PostRow => ({
	slug,
	title: `Post ${slug}`,
	seed: null,
	stage: "ready",
	step: "draft",
	provenance: { kind: "agent", author: "duet", at: daysAgo(2) },
	updatedAt: daysAgo(1),
	readOnly: slug === "b" ? false : onB,
	...extra,
});
const view = (r: PostRow, extra: Partial<PostView> = {}): PostView => ({
	...r,
	files: { "post.md": "---\nstage: ready\n---\n\nThe body." },
	file: "post.md",
	frontMatter: null,
	body: "\nThe body.",
	contentHash: "0",
	versions: [],
	...extra,
});

type Answer = () => Response | Promise<Response>;
let answers: Record<string, Answer>;
/** Every request but the reads, oldest first. */
let sent: { method: string; url: string; body: { base?: string; files?: Record<string, string>; to?: string } }[];
const json = (body: unknown, status = 200) => () => new Response(status === 204 ? null : JSON.stringify(body), { status });
const writeText = vi.fn();

const onClaude = (model: string): SettingResult => ({ setting: { provider: "claude", model, effort: "high" }, file: "plugins/writing-studio/agents.config.json" });
const SETTINGS: ThreadView["settings"] = { drafter: onClaude("opus"), clio: onClaude("sonnet"), editor: onClaude("sonnet"), skeptic: onClaude("sonnet") };
const threadView = (extra: Partial<ThreadView> = {}): ThreadView => ({ rounds: [], settings: SETTINGS, running: false, ...extra });

let at = 0;
const gitState = (extra: Partial<GitState> = {}): GitState => ({
	unavailable: null,
	blocked: null,
	branch: "blog/b",
	worktreePost: "b",
	head: "x",
	unpushed: 0,
	dirty: false,
	lastPush: null,
	pr: { number: 97, url: "https://github.com/x/pull/97", state: "draft", head: "x" },
	pushing: false,
	pushError: null,
	prError: null,
	buffered: false,
	...extra,
});
const studioState = (extra: Partial<GitState> = {}) => {
	const git = gitState(extra);
	return { git, badge: badgeState({ git, unsaved: false }), at: ++at };
};
const setGit = (extra: Partial<GitState>) => {
	answers["/__studio/state"] = () => json(studioState(extra))();
};

/** The server's event stream, which a test sends on. */
class Events extends EventTarget {
	static open: Events[] = [];
	constructor() {
		super();
		Events.open.push(this);
	}
	close() {
		Events.open = Events.open.filter((e) => e !== this);
	}
}
const send = (type: string, data: object) =>
	act(async () => {
		for (const stream of Events.open) stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
	});

beforeEach(() => {
	answers = {};
	sent = [];
	setGit({});
	writeText.mockReset().mockResolvedValue(undefined);
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			if (init?.method) sent.push({ method: init.method, url: url.replace("/__studio", ""), body: JSON.parse(String(init.body)) });
			const empty = url.endsWith("/thread") ? threadView() : url.endsWith("/cards") ? { cards: [], running: false } : url.endsWith("/history") ? [] : null;
			return (answers[url] ?? (empty ? json(empty) : json({ error: "Not found" }, 404)))();
		}),
	);
	vi.stubGlobal("EventSource", Events);
	Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
	window.history.replaceState(null, "", "/studio");
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function open(post: PostView) {
	answers[`/__studio/posts/${post.slug}`] = json(post);
	window.history.replaceState(null, "", `/studio?post=${post.slug}`);
	render(<StudioApp />);
	return screen.findByRole("heading", { level: 1 });
}
const rowOf = (slug: string) => screen.getByText(slug, { selector: ".ws-slug" }).closest("tr")!;

describe("the post list", () => {
	it("shows a row per post with its fields, this worktree's first (REQ-01.1, REQ-02, REQ-03)", async () => {
		answers["/__studio/posts"] = json([row("b"), row("a"), row("c", { title: null, seed: "A seed sentence." })]);
		render(<StudioApp />);
		expect(screen.getByText("Checking git…", { selector: ".ws-badge" })).toBeInTheDocument();
		await screen.findByRole("table");

		expect(screen.getAllByRole("row").slice(1).map((r) => r.querySelector(".ws-slug")!.textContent)).toEqual(["b", "a", "c"]);
		const mine = within(rowOf("b"));
		expect(mine.getByText("This worktree")).toBeInTheDocument();
		expect(mine.getByRole("link", { name: "Open b" })).toBeInTheDocument();
		expect(mine.queryByText("Read-only")).toBeNull();

		const other = within(rowOf("a"));
		expect(other.getByRole("rowheader")).toHaveTextContent("Planted by Duet · 2 days ago");
		expect(other.getAllByRole("cell").map((c) => c.textContent)).toEqual([
			"ready",
			"Draft",
			"Duet",
			"1 day ago",
			expect.stringContaining("Read-only"),
		]);
		expect(within(rowOf("c")).getByText("A seed sentence.").tagName).toBe("EM");
		expect(await screen.findByRole("button", { name: "blog/b · draft PR #97 · up to date" })).toBeInTheDocument();
	});

	it("names every source and status color (REQ-87)", async () => {
		const at = daysAgo(3);
		answers["/__studio/posts"] = json([
			row("a"),
			row("c", { provenance: { kind: "human", author: "Adam", at } }),
			row("d", { provenance: { kind: "outside", author: "Adam", at } }),
			row("e", { provenance: null }),
		]);
		const { container } = render(<StudioApp />);
		await screen.findByRole("table");
		await screen.findByRole("button", { name: /up to date/ });

		expect(rowOf("c")).toHaveTextContent("Planted by you");
		expect(rowOf("d")).toHaveTextContent("Outside studio · Adam · 3 days ago");
		expect(rowOf("e")).toHaveTextContent("Not committed yet");
		const dots = [...container.querySelectorAll(".ws-dot")];
		expect(dots).toHaveLength(5);
		for (const dot of dots) expect(dot.parentElement!.textContent).not.toBe("");
	});

	it("keeps a row with bad front matter and names the field (REQ-05)", async () => {
		answers["/__studio/posts"] = json([
			row("a", { stage: null, step: null, frontMatterError: { field: "stage", message: "'drafting' isn't a stage" } }),
		]);
		render(<StudioApp />);
		await screen.findByRole("table");
		expect(rowOf("a")).toHaveTextContent("stage: 'drafting' isn't a stage");
		expect(within(rowOf("a")).getAllByText("–")).toHaveLength(2);
	});

	it("shows an error and no rows, and Retry loads again (REQ-06)", async () => {
		answers["/__studio/posts"] = json({ error: "posts/ doesn't exist" }, 500);
		render(<StudioApp />);
		expect(await screen.findByRole("alert")).toHaveTextContent("posts/ doesn't exist");
		expect(screen.queryByRole("table")).toBeNull();

		answers["/__studio/posts"] = json([row("a")]);
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(await screen.findByRole("table")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("says so when there are no posts", async () => {
		answers["/__studio/posts"] = json([]);
		render(<StudioApp />);
		expect(await screen.findByRole("heading", { name: "No posts yet" })).toBeInTheDocument();
	});

	it("opens a post at its own URL, and Back returns to the list", async () => {
		answers["/__studio/posts"] = json([row("b"), row("a")]);
		answers["/__studio/posts/a"] = json(view(row("a")));
		render(<StudioApp />);
		fireEvent.click(await screen.findByRole("link", { name: "Post a" }));
		expect(await screen.findByRole("textbox")).toHaveValue("The body.");
		expect(window.location.search).toBe("?post=a");

		act(() => window.history.back());
		expect(await screen.findByRole("table")).toBeInTheDocument();
	});
});

describe("a read-only post", () => {
	it("can't be edited, turns agents off with the badge's reason, and keeps History (REQ-29, REQ-29.1)", async () => {
		await open(view(row("a")));

		expect(await screen.findByRole("button", { name: REASON })).toBeInTheDocument();
		expect(screen.getByRole("textbox", { name: "post.md" })).toHaveAttribute("readonly");
		expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Move to/ })).toBeNull();
		for (const name of ["Drafter", "Clio", "Editor", "Skeptic"]) {
			const button = screen.getByRole("button", { name });
			expect(button).toBeDisabled();
			expect(button).toHaveAttribute("title", REASON);
		}
		const history = screen.getByRole("button", { name: "History" });
		expect(history).toBeEnabled();
		fireEvent.click(history);
		expect(screen.getByRole("dialog", { name: "History" })).toBeInTheDocument();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(history).toHaveFocus();
		fireEvent.keyDown(document.body, { key: "h" });
		expect(screen.getByRole("dialog", { name: "History" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
		fireEvent.keyDown(document.activeElement!, { key: "h" });
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(history).toHaveFocus();
	});

	it("announces the badge through one live region, from checking to its final state", async () => {
		answers["/__studio/posts/a"] = json(view(row("a")));
		window.history.replaceState(null, "", "/studio?post=a");
		render(<StudioApp />);
		const region = screen.getByText("Checking git…", { selector: "[role=status]" });
		await screen.findByRole("textbox");
		await waitFor(() => expect(region).toHaveTextContent(REASON));
		expect(region).toBeInTheDocument();
	});

	it("copies the start command, from the notice and the badge's popover (REQ-04)", async () => {
		await open(view(row("a")));
		fireEvent.click(screen.getByRole("button", { name: "Copy /start-writing a" }));
		expect(await screen.findByText("Copied")).toBeInTheDocument();
		expect(writeText).toHaveBeenCalledWith("/start-writing a");

		fireEvent.click(await screen.findByRole("button", { name: REASON }));
		const popover = within(screen.getByRole("dialog", { name: "Save status" }));
		fireEvent.click(popover.getByRole("button", { name: "Copy /start-writing a" }));
		await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
	});

	it("leaves the command to select when the clipboard refuses", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		await open(view(row("a")));
		fireEvent.click(screen.getByRole("button", { name: "Copy /start-writing a" }));
		expect(await screen.findByText(/Couldn't copy/)).toBeInTheDocument();
		expect(screen.getByText("/start-writing a")).toBeInTheDocument();
	});

	it.each([
		["main", "Read-only · on main, not blog/<slug>"],
		[null, "Can't save · detached HEAD"],
	])("says which branch it's on: %s (REQ-29.2)", async (branch, text) => {
		setGit({ branch, worktreePost: null, pr: null, blocked: branch === null ? "detached" : null });
		await open(view(row("b", { readOnly: { reason: "not-blog-branch", branch } })));
		expect(await screen.findByRole("button", { name: text })).toBeInTheDocument();
		expect(screen.getByRole("textbox")).toHaveAttribute("readonly");
	});
});

describe("other posts", () => {
	it("shows the raw file read-only when the front matter is bad, even on this worktree's post (REQ-05.1)", async () => {
		const raw = "---\nstage: drafting\n---\n\nThe body.\n";
		const error = { field: "stage", message: "'drafting' isn't a stage" };
		await open(view(row("b", { stage: null, step: null, frontMatterError: error }), { files: { "post.md": raw } }));
		const editor = screen.getByRole("textbox", { name: "post.md, raw file" });
		expect(editor).toHaveValue(raw);
		expect(editor).toHaveAttribute("readonly");
		expect(screen.getByRole("alert")).toHaveTextContent("stage: 'drafting' isn't a stage");
	});

	it("names the unreadable file, not post.md, and still shows the post", async () => {
		await open(view(row("a", { frontMatterError: { field: "notes.md", message: "isn't a regular file" } })));
		expect(screen.getByRole("alert")).toHaveTextContent("Fix it in posts/a/notes.md.");
		expect(screen.getByRole("alert")).not.toHaveTextContent("post.md");
		expect(screen.getByRole("textbox", { name: "post.md" })).toHaveValue("The body.");
	});

	it("shows an error with Retry for a post that doesn't load", async () => {
		window.history.replaceState(null, "", "/studio?post=nope");
		render(<StudioApp />);
		expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't open nope");
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
	});
});

const SEED = "---\nstage: seed\n---\n\n## Seed\n\nA thought.\n";
const seedView = (text = SEED, extra: Partial<PostView> = {}) =>
	view(row("b", { title: null, seed: "A thought.", stage: "seed", step: "seed" }), {
		files: { "seed.md": text },
		file: "seed.md",
		body: "",
		contentHash: `hash of ${text}`,
		...extra,
	});
const editor = (name = "seed.md") => EditorView.findFromDOM(screen.getByRole("textbox", { name }))!;
const append = (text: string, name?: string) =>
	act(async () => {
		const target = editor(name);
		target.dispatch({ changes: { from: target.state.doc.length, insert: text } });
	});
const badge = (name: string | RegExp) => screen.findByRole("button", { name });
/** Answers saves: the disk then holds what was sent. */
function serveSaves(action: "save" | "step", extra: Partial<PostView> = {}, git: Partial<GitState> = {}) {
	answers[`/__studio/posts/b/${action}`] = () => {
		const text = sent.at(-1)!.body.files!["seed.md"] ?? SEED;
		const saved = seedView(text, extra);
		answers["/__studio/posts/b"] = json(saved);
		return json({ sha: "a1b2c3d4e5", view: saved, state: studioState(git) })();
	};
}
const writes = (action: string) => sent.filter((s) => s.url === `/posts/b/${action}`);
const ctrl = (key: string, extra = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, metaKey: true, ...extra });

describe("editing this worktree's post", () => {
	it("saves the edit with ⌘S and shows its commit, with no front matter in the editor (REQ-15, REQ-35, REQ-85)", async () => {
		serveSaves("save", {}, { pushing: true });
		await open(seedView());
		expect(editor().state.sliceDoc()).toBe("## Seed\n\nA thought.\n");
		expect(screen.getByRole("textbox", { name: "notes.md" })).toBeInTheDocument();
		await append("More.");
		expect(await badge("blog/b · unsaved changes")).toBeInTheDocument();

		expect(ctrl("s")).toBe(false);
		expect(await screen.findByText("Saved as a1b2c3d")).toBeInTheDocument();
		expect(writes("save")).toEqual([{ method: "POST", url: "/posts/b/save", body: { base: `hash of ${SEED}`, files: { "seed.md": `${SEED}More.` } } }]);
		expect(await badge("blog/b · pushing…")).toBeInTheDocument();

		await send("state", studioState({ unpushed: 0 }));
		expect(await badge("blog/b · draft PR #97 · up to date")).toBeInTheDocument();
	});

	it("keeps what was typed while the save ran", async () => {
		let answer!: () => void;
		serveSaves("save");
		const reply = answers["/__studio/posts/b/save"]!;
		answers["/__studio/posts/b/save"] = async () => {
			const response = reply();
			await new Promise<void>((resolve) => (answer = resolve));
			return response;
		};
		await open(seedView());
		await append("One.");
		ctrl("s");
		await waitFor(() => expect(writes("save")).toHaveLength(1));
		await append("Two.");
		await act(async () => answer());
		expect(await badge("blog/b · unsaved changes")).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toBe("## Seed\n\nA thought.\nOne.Two.");
	});

	it("says why a save failed, keeps the text and retries (REQ-24.1)", async () => {
		answers["/__studio/posts/b/save"] = json({ error: "Couldn't commit: no" }, 500);
		await open(seedView());
		await append("More.");
		ctrl("s");
		const alert = await screen.findByRole("alert");
		expect(alert).toHaveTextContent("Not saved: Couldn't commit: no. Your edits stay in this tab.");
		serveSaves("save");
		await waitFor(() => expect(within(alert).getByRole("button", { name: "Retry" })).toBeEnabled());
		fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
		expect(await screen.findByText("Saved as a1b2c3d")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("stays editable while a rebase blocks saving, with the fix and an assertive announcement (REQ-24, REQ-85.1)", async () => {
		answers["/__studio/posts/b/save"] = json({ error: "Can't save · rebase in progress", code: "blocked" }, 409);
		await open(seedView());
		await append("More.");
		setGit({ blocked: "rebase" });
		ctrl("s");
		const alert = await screen.findByRole("alert");
		expect(alert).toHaveTextContent("Can't save · rebase in progress");
		expect(alert).toHaveTextContent("git rebase --continue");
		expect(alert).toHaveTextContent("Your edits stay in this tab.");
		await waitFor(() => expect(document.querySelector("[aria-live=assertive]")).toHaveTextContent("Can't save · rebase in progress"));
		expect(document.querySelector(".ws-announce[role=status]")).toHaveTextContent("");
		await append("Again.");
		expect(editor().state.sliceDoc()).toMatch(/More\.Again\.$/);
		expect(screen.getByRole("button", { name: /^Move to Shape/ })).toBeDisabled();
	});

	it("⌘S never opens the browser's save dialog, on the list or a read-only post either (REQ-85)", async () => {
		answers["/__studio/posts"] = json([row("a")]);
		render(<StudioApp />);
		await screen.findByRole("table");
		expect(ctrl("s")).toBe(false);
		cleanup();
		await open(view(row("a")));
		expect(ctrl("s")).toBe(false);
		// A save would go out a moment later.
		await act(async () => {});
		expect(sent).toEqual([]);
	});

	it("⌘⇧S and the Sync button push (REQ-20)", async () => {
		answers["/__studio/sync"] = () => json(studioState())();
		await open(seedView());
		await badge(/up to date/);
		ctrl("S", { shiftKey: true });
		await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/sync"]));
		await waitFor(() => expect(screen.getByRole("button", { name: "Sync" })).toBeEnabled());
		fireEvent.click(screen.getByRole("button", { name: "Sync" }));
		await waitFor(() => expect(sent).toHaveLength(2));
	});

	it("shows the live post banner (REQ-34)", async () => {
		await open(view(row("b", { stage: "published", step: "revise" })));
		expect(screen.getByText("This post is live. Saving changes the live post once the PR merges.")).toBeInTheDocument();
		expect(editor("post.md").state.sliceDoc()).toBe("The body.");
	});

	it("switches to the plain text and back, with the words counted", async () => {
		await open(seedView());
		expect(screen.getByText("3 words · 1 min read")).toBeInTheDocument();
		expect(editor().contentDOM.textContent).toBe("SeedA thought.");
		const source = screen.getByRole("button", { name: "Source" });
		fireEvent.click(source);
		expect(source).toHaveAttribute("aria-pressed", "true");
		expect(editor().contentDOM.textContent).toContain("## Seed");
		expect(editor().dom).toHaveClass("ws-cm--source");
	});
});

describe("steps", () => {
	const EMPTY = "---\nstage: seed\n---\n\n## Seed\n";

	it("keeps Move to Shape off while the seed is empty, inline and on the future step (REQ-12, REQ-12.1)", async () => {
		await open(seedView(EMPTY));
		const move = screen.getByRole("button", { name: "Move to Shape →" });
		expect(move).toBeDisabled();
		expect(move).toHaveAccessibleDescription("Needs a seed");
		const future = screen.getByRole("button", { name: /Shape$/, description: "Needs a seed" });
		expect(future).toHaveAttribute("aria-disabled", "true");
		fireEvent.click(future);
		expect(sent).toEqual([]);

		await append("A thought.");
		expect(move).toBeEnabled();
	});

	it("moves on with the edits, and says what it pushes (REQ-10)", async () => {
		serveSaves("step", { step: "shape", stage: "growing" });
		setGit({ unpushed: 2 });
		await open(seedView());
		await append("More.");
		const move = screen.getByRole("button", { name: "Move to Shape →" });
		await waitFor(() => expect(move).toHaveAccessibleDescription("Pushes 3 commits to PR #97 · Sends this post to Anthropic with your Claude Code login"));
		fireEvent.click(move);
		expect(await screen.findByRole("button", { name: "Move to Draft →" })).toBeDisabled();
		expect(writes("step")[0]!.body).toEqual({ base: `hash of ${SEED}`, files: { "seed.md": `${SEED}More.` }, to: "shape" });
		expect(screen.getByRole("textbox", { name: "Title" })).toBeInTheDocument();

		// Back, from the stepper, once the request entering Shape makes is over.
		serveSaves("step", { step: "seed", stage: "growing" });
		const back = screen.getByRole("button", { name: /Seed$/ });
		await waitFor(() => expect(back).toHaveAttribute("aria-disabled", "false"));
		fireEvent.click(back);
		expect(await screen.findByRole("button", { name: "Move to Shape →" })).toBeInTheDocument();
		expect(writes("step")[1]!.body.to).toBe("seed");
	});

	it("retries the move that failed, not a plain save (REQ-24.1)", async () => {
		answers["/__studio/posts/b/step"] = json({ error: "Couldn't commit: no" }, 500);
		await open(seedView());
		await append("More.");
		fireEvent.click(screen.getByRole("button", { name: "Move to Shape →" }));
		const alert = await screen.findByRole("alert");
		serveSaves("step", { step: "shape", stage: "growing" });
		answers["/__studio/posts/b/turn"] = () => new Response('event: done\ndata: {}\n\n');
		await waitFor(() => expect(within(alert).getByRole("button", { name: "Retry" })).toBeEnabled());
		fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
		expect(await screen.findByRole("button", { name: "Move to Draft →" })).toBeInTheDocument();
		expect(writes("step").map((w) => w.body.to)).toEqual(["shape", "shape"]);
		expect(writes("save")).toEqual([]);
		expect(screen.queryByRole("alert")).toBeNull();
	});

	const pr = (state: "draft" | "ready" | "merged") => ({ number: 97, url: "x", state, head: "x" });
	it.each([
		["no PR", { pr: null }, true, "Pushes 1 commit and opens a draft PR"],
		["a merged PR", { pr: pr("merged"), unpushed: 1 }, true, "Pushes 2 commits and opens a draft PR"],
		["a draft PR", { pr: pr("draft") }, true, "Pushes 1 commit to PR #97"],
		["waiting commits only", { pr: pr("ready"), unpushed: 2 }, false, "Pushes 2 commits to PR #97 · The step is kept until your next save"],
		["nothing at all", {}, false, "The step is kept until your next save"],
	])("says what a move does with %s (REQ-10.1, REQ-33)", (_name, git, commits, note) => {
		expect(moveNote(gitState(git), commits)).toBe(note);
	});

	it("promises no commit when there's nothing to save", async () => {
		await open(view(row("b", { stage: "draft", step: "draft" }), { files: { "post.md": "---\nstage: draft\n---\n\nText" } }));
		const move = screen.getByRole("button", { name: "Move to Revise →" });
		await waitFor(() => expect(move).toHaveAccessibleDescription("The step is kept until your next save"));
	});
});

describe("the badge", () => {
	it("refreshes when the window gets focus (REQ-28)", async () => {
		await open(seedView());
		await badge(/up to date/);
		setGit({ unpushed: 2 });
		fireEvent.focus(window);
		expect(await badge("blog/b · draft PR #97 · 2 unpushed")).toBeInTheDocument();
	});

	it.each(["focus", "online"])("retries once on %s after a push failed, and not while one runs (REQ-23)", async (event) => {
		setGit({ pushError: { reason: "rejected" } });
		let answer!: () => void;
		answers["/__studio/retry"] = async () => {
			await new Promise<void>((resolve) => (answer = resolve));
			return json(studioState({ pushError: { reason: "rejected again" } }))();
		};
		await open(seedView());
		await badge("Saved locally · push failed");
		fireEvent(window, new Event(event));
		fireEvent(window, new Event(event));
		await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/retry"]));
		await act(async () => answer());
		expect(await badge("Saved locally · push failed")).toBeInTheDocument();
		fireEvent(window, new Event(event));
		await waitFor(() => expect(sent).toHaveLength(2));
		await act(async () => answer());
	});

	it("gives the login command and Retry when gh isn't logged in; Esc closes it and returns the focus (REQ-22, REQ-85)", async () => {
		setGit({ pr: null, prError: { reason: "gh isn't logged in", login: true } });
		await open(seedView());
		const trigger = await badge("Saved locally · PR not opened (gh isn't logged in)");
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
		fireEvent.click(trigger);
		const popover = within(screen.getByRole("dialog", { name: "Save status" }));
		fireEvent.click(popover.getByRole("button", { name: "Copy gh auth login" }));
		expect(writeText).toHaveBeenCalledWith("gh auth login");
		expect(popover.getByText("blog/b")).toBeInTheDocument();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(trigger).toHaveFocus();
	});

	it("gives git's reason outside a worktree, and the post still reads (REQ-25)", async () => {
		setGit({ unavailable: "not a git repository", branch: null, worktreePost: null, pr: null });
		await open(view(row("a", { readOnly: { reason: "no-git", branch: null } })));
		fireEvent.click(await badge("Can't save · not a git worktree"));
		expect(within(screen.getByRole("dialog")).getByText("not a git repository")).toBeInTheDocument();
		expect(screen.getByRole("textbox", { name: "post.md" })).toHaveAttribute("readonly");
	});

	it.each([{ buffered: true }, { dirty: true }])("shows unsaved changes on the list: %j (REQ-26)", async (extra) => {
		answers["/__studio/posts"] = json([row("b")]);
		setGit(extra);
		render(<StudioApp />);
		expect(await badge("blog/b · unsaved changes")).toBeInTheDocument();
	});

	it("drops an answer older than the one it shows", async () => {
		const old = studioState({ unpushed: 5 });
		await open(seedView());
		await send("state", studioState({ unpushed: 1 }));
		await send("state", old);
		expect(await badge(/1 unpushed/)).toBeInTheDocument();
	});
});

describe("the buffer and leaving", () => {
	it("buffers edits 5 seconds after they start, once for the same text (REQ-16)", async () => {
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open(seedView());
		vi.useFakeTimers();
		await append("One.");
		await act(() => vi.advanceTimersByTimeAsync(3000));
		await append("Two.");
		expect(writes("buffer")).toEqual([]);
		await act(() => vi.advanceTimersByTimeAsync(2100));
		expect(writes("buffer").map((w) => w.body)).toEqual([{ base: `hash of ${SEED}`, files: { "seed.md": `${SEED}One.Two.` } }]);
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		expect(writes("buffer")).toHaveLength(1);
	});

	it("restores a buffer as unsaved edits (REQ-16.1)", async () => {
		const v = seedView();
		await open({ ...v, buffer: { base: v.contentHash, files: { "seed.md": `${SEED}Typed.` }, savedAt: "x" } });
		expect(editor().state.sliceDoc()).toMatch(/Typed\.$/);
		expect(screen.getByText("Restored your unsaved edits")).toBeInTheDocument();
		expect(await badge("blog/b · unsaved changes")).toBeInTheDocument();
	});

	it("takes its own idle commit without a word about a change on disk (REQ-18)", async () => {
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open(seedView());
		vi.useFakeTimers();
		await append("One.");
		await act(() => vi.advanceTimersByTimeAsync(5100));
		vi.useRealTimers();
		await append("Two.");
		const committed = seedView(`${SEED.replace("seed", "growing")}One.`);
		answers["/__studio/posts/b"] = json(committed);
		await send("committed", { slug: "b", sha: "1234567890", author: "human", idle: true, contentHash: committed.contentHash });
		expect(await screen.findByText("Saved as 1234567")).toBeInTheDocument();
		expect(screen.queryByText(/Reloaded/)).toBeNull();
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
		expect(editor().state.sliceDoc()).toMatch(/One\.Two\.$/);
	});

	it("asks before a link, Back or closing drops unsaved edits; cancel stays (REQ-17)", async () => {
		answers["/__studio/posts"] = json([row("b")]);
		answers["/__studio/posts/b"] = json(seedView());
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(<StudioApp />);
		fireEvent.click(await screen.findByRole("link", { name: "Open b" }));
		await screen.findByRole("textbox", { name: "seed.md" });
		const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
		expect(unload()).toBe(false);

		await append("More.");
		expect(unload()).toBe(true);
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(confirm).toHaveBeenCalledTimes(1);
		act(() => window.history.back());
		await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
		expect(window.location.search).toBe("?post=b");
		expect(editor().state.sliceDoc()).toMatch(/More\.$/);

		confirm.mockReturnValue(true);
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(await screen.findByRole("table")).toBeInTheDocument();
		// The edits aren't lost: they went to the buffer.
		expect(writes("buffer").at(-1)!.body.files).toEqual({ "seed.md": `${SEED}More.` });
	});
});

describe("changes on disk", () => {
	const theirs = seedView(`${SEED}Theirs.`);
	const changeDisk = async () => {
		answers["/__studio/posts/b"] = json(theirs);
		await send("disk-changed", { slug: "b", contentHash: theirs.contentHash });
	};

	it("reloads with nothing unsaved (REQ-30)", async () => {
		await open(seedView());
		await changeDisk();
		expect(await screen.findByText("Reloaded: the file changed outside the studio")).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toMatch(/Theirs\.$/);
	});

	it("asks with unsaved edits, and Keep mine saves them over the disk (REQ-31)", async () => {
		serveSaves("save");
		await open(seedView());
		await append("Mine.");
		await changeDisk();
		fireEvent.click(await screen.findByRole("button", { name: "Keep mine" }));
		expect(await screen.findByText("Saved as a1b2c3d")).toBeInTheDocument();
		expect(writes("save")[0]!.body).toEqual({ base: theirs.contentHash, files: { "seed.md": `${SEED}Mine.` } });
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
	});

	it("Load theirs drops the edits and the buffer (REQ-31)", async () => {
		const v = seedView();
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open({ ...v, buffer: { base: v.contentHash, files: { "seed.md": `${SEED}Mine.` }, savedAt: "x" } });
		await changeDisk();
		fireEvent.click(await screen.findByRole("button", { name: "Load theirs" }));
		await waitFor(() => expect(editor().state.sliceDoc()).toMatch(/Theirs\.$/));
		await waitFor(() => expect(writes("buffer").map((w) => w.body.files)).toEqual([{}]));
	});

	it("asks when a save finds the disk changed first (REQ-31.1)", async () => {
		answers["/__studio/posts/b/save"] = json({ error: "The file changed outside the studio", code: "disk-changed" }, 409);
		await open(seedView());
		await append("Mine.");
		answers["/__studio/posts/b"] = json(theirs);
		ctrl("s");
		expect(await screen.findByRole("button", { name: "Load theirs" })).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toMatch(/Mine\.$/);
	});

	it("asks on opening a buffer older than the disk, and saves nothing before an answer (REQ-16.1, REQ-31)", async () => {
		await open({ ...theirs, buffer: { base: "old", files: { "seed.md": `${SEED}Mine.` }, savedAt: "x" } });
		expect(screen.getByRole("button", { name: "Keep mine" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Load theirs" })).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toMatch(/Mine\.$/);
		ctrl("s");
		await act(async () => {});
		expect(writes("save")).toEqual([]);
	});

	it("asks when a buffer write finds the disk changed, and knows the edits are kept (REQ-31.1)", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		answers["/__studio/posts/b/buffer"] = json({ error: "The file changed outside the studio", code: "disk-changed" }, 409);
		await open(seedView());
		vi.useFakeTimers();
		await append("Mine.");
		answers["/__studio/posts/b"] = json(theirs);
		await act(() => vi.advanceTimersByTimeAsync(5100));
		expect(screen.getByRole("button", { name: "Keep mine" })).toBeInTheDocument();
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("The edits are kept and come back"));
	});

	it("ignores the reload Astro sends for content, not one for changed code (REQ-30)", () => {
		const content = { path: "*" };
		const code = { path: "*", triggeredBy: "/repo/src/x.ts" };
		ignoreContentReload(content);
		ignoreContentReload(code);
		expect(content.path).toMatch(/\.html$/);
		expect(code.path).toBe("*");
	});
});

describe("when the studio can't keep up", () => {
	const saveError = json({ error: "Couldn't commit: no" }, 500);

	it("tries a failed buffer write again without another keystroke, until it's kept", async () => {
		answers["/__studio/posts/b/buffer"] = json({ error: "Down" }, 500);
		await open(seedView());
		vi.useFakeTimers();
		await append("One.");
		await act(() => vi.advanceTimersByTimeAsync(5100));
		expect(writes("buffer")).toHaveLength(1);
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await act(() => vi.advanceTimersByTimeAsync(5100));
		expect(writes("buffer").map((w) => w.body.files)).toEqual([{ "seed.md": `${SEED}One.` }, { "seed.md": `${SEED}One.` }]);
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		expect(writes("buffer")).toHaveLength(2);
	});

	it.each([
		["are kept", json(null, 204), "The edits are kept and come back"],
		["are lost", json({ error: "Can't save", code: "blocked" }, 409), "lose them"],
	])("says on leaving that the edits %s (REQ-17)", async (_name, answer, text) => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		answers["/__studio/posts/b/buffer"] = answer;
		await open(seedView());
		vi.useFakeTimers();
		await append("One.");
		await act(() => vi.advanceTimersByTimeAsync(5100));
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(text));
	});

	it("notes a failed re-read, and doesn't call it a failed save", async () => {
		await open(seedView());
		answers["/__studio/posts/b"] = json({ error: "Down" }, 500);
		await send("disk-changed", { slug: "b", contentHash: "other" });
		expect(await screen.findByText("Couldn't read the post again: Down")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
		await send("committed", { slug: "b", sha: "1234567890", author: "human", idle: true, contentHash: "other" });
		expect(screen.queryByText(/^Saved as/)).toBeNull();
	});

	it("clears a failed save once an idle commit has the edits", async () => {
		answers["/__studio/posts/b/save"] = saveError;
		await open(seedView());
		await append("One.");
		ctrl("s");
		expect(await screen.findByRole("alert")).toHaveTextContent("Not saved");
		const committed = seedView(`${SEED}One.`);
		answers["/__studio/posts/b"] = json(committed);
		await send("committed", { slug: "b", sha: "1234567890", author: "human", idle: true, contentHash: committed.contentHash });
		expect(await screen.findByText("Saved as 1234567")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("shows why an idle commit failed", async () => {
		await open(seedView());
		await append("One.");
		await send("idle-failed", { slug: "b", reason: "Couldn't commit: no" });
		expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: Couldn't commit: no. Your edits stay in this tab.");
	});

	it("saves again on top of a commit the studio made meanwhile", async () => {
		const moved = seedView(SEED.replace("seed", "growing"));
		await open(seedView());
		await append("One.");
		answers["/__studio/posts/b"] = json(moved);
		answers["/__studio/posts/b/save"] = () => {
			serveSaves("save");
			return json({ error: "The studio saved this post", code: "moved" }, 409)();
		};
		ctrl("s");
		expect(await screen.findByText("Saved as a1b2c3d")).toBeInTheDocument();
		expect(writes("save").map((w) => w.body)).toEqual([
			{ base: `hash of ${SEED}`, files: { "seed.md": `${SEED}One.` } },
			{ base: moved.contentHash, files: { "seed.md": `${moved.files["seed.md"]}One.` } },
		]);
	});

	it("drops a buffer older than the text a save wrote", async () => {
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		serveSaves("save");
		await open(seedView());
		vi.useFakeTimers();
		await append("One.");
		await act(() => vi.advanceTimersByTimeAsync(5100));
		vi.useRealTimers();
		await append("Two.");
		ctrl("s");
		expect(await screen.findByText("Saved as a1b2c3d")).toBeInTheDocument();
		await waitFor(() => expect(writes("buffer").map((w) => w.body.files)).toEqual([{ "seed.md": `${SEED}One.` }, {}]));
	});

	it("reads the state and the post again when the event stream reconnects", async () => {
		await open(seedView());
		await badge(/up to date/);
		await send("open", {});
		setGit({ unpushed: 2 });
		answers["/__studio/posts/b"] = json(seedView(`${SEED}Missed.`));
		await send("open", {});
		expect(await badge("blog/b · draft PR #97 · 2 unpushed")).toBeInTheDocument();
		await waitFor(() => expect(editor().state.sliceDoc()).toMatch(/Missed\.$/));
	});

	it("sends the unsent text when the page goes away", async () => {
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open(seedView());
		await append("One.");
		await act(async () => void window.dispatchEvent(new Event("pagehide")));
		expect(writes("buffer").map((w) => w.body.files)).toEqual([{ "seed.md": `${SEED}One.` }]);
		expect(fetch).toHaveBeenCalledWith("/__studio/posts/b/buffer", expect.objectContaining({ keepalive: true }));
	});
});

describe("an open post whose branch goes or comes back", () => {
	const detached = { readOnly: { reason: "not-blog-branch", branch: null } } as const;

	it("keeps the editor and its text when a re-read is read-only", async () => {
		await open(seedView());
		await append("One.");
		setGit({ blocked: "detached", branch: null, worktreePost: null, pr: null });
		fireEvent.focus(window);
		await badge("Can't save · detached HEAD");
		answers["/__studio/posts/b"] = json(seedView(SEED, detached));
		await send("open", {});
		await send("open", {});
		await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/__studio/posts/b")).toHaveLength(2));
		await act(async () => {});
		await append("Two.");
		expect(editor().state.sliceDoc()).toMatch(/One\.Two\.$/);
	});

	it("becomes editable once the branch is back", async () => {
		setGit({ blocked: "detached", branch: null, worktreePost: null, pr: null });
		await open(seedView(SEED, detached));
		await badge("Can't save · detached HEAD");
		expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
		answers["/__studio/posts/b"] = json(seedView());
		await send("state", studioState());
		expect(await screen.findByRole("button", { name: /^Save/ })).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toContain("A thought.");
	});

	it.each([
		["the same disk", false],
		["another disk", true],
	])("restores the buffer once the branch is back, on %s (REQ-16.1)", async (_name, stale) => {
		const v = seedView();
		const buffer = { base: stale ? "old" : v.contentHash, files: { "seed.md": `${SEED}Typed.` }, savedAt: "x" };
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		setGit({ blocked: "detached", branch: null, worktreePost: null, pr: null });
		await open({ ...v, ...detached, buffer });
		await badge("Can't save · detached HEAD");
		answers["/__studio/posts/b"] = json({ ...v, buffer });
		await send("state", studioState());
		expect(await screen.findByText("Restored your unsaved edits")).toBeInTheDocument();
		expect(editor().state.sliceDoc()).toMatch(/Typed\.$/);
		expect(screen.queryAllByRole("button", { name: "Load theirs" })).toHaveLength(stale ? 1 : 0);
		if (!stale) return;
		// The page knows what the buffer holds, so it can drop it.
		fireEvent.click(screen.getByRole("button", { name: "Load theirs" }));
		await waitFor(() => expect(writes("buffer").map((w) => w.body.files)).toEqual([{}]));
	});
});

describe("the badge's Retry", () => {
	it.each([{ pushError: { reason: "rejected" } }, { pr: null, prError: { reason: "HTTP 502" } }])("retries the push or PR: %j", async (failed) => {
		setGit(failed);
		answers["/__studio/retry"] = () => json(studioState())();
		await open(seedView());
		fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
		expect(await badge(/up to date/)).toBeInTheDocument();
		expect(sent.map((s) => s.url)).toEqual(["/retry"]);
	});

	it("only looks at git again while it's blocked", async () => {
		setGit({ blocked: "rebase" });
		await open(seedView());
		await badge("Can't save · rebase in progress");
		setGit({});
		fireEvent.click(within(document.querySelector<HTMLElement>(".ws-badge-wrap")!).getByRole("button", { name: "Retry" }));
		expect(await badge(/up to date/)).toBeInTheDocument();
		expect(sent).toEqual([]);
	});
});

describe("agents", () => {
	const POST = "---\ntitle: T\nstage: ready\npoint: P\naudience: A\n---\n\nText\n";
	const inDraft = (text = POST, extra: Partial<PostView> = {}) =>
		view(row("b", { title: "T", step: "draft" }), { files: { "post.md": text, "seed.md": SEED }, contentHash: `hash of ${text}`, ...extra });
	const inShape = (files: Record<string, string> = { "seed.md": SEED }) => view(row("b", { title: null, stage: "growing", step: "shape" }), { files, file: "seed.md", contentHash: JSON.stringify(files) });
	const high = { provider: "claude", model: "sonnet", effort: "high" } as const;
	const roundOf = (asked: AgentId[], extra: Partial<Round> = {}): Round => ({ id: "r1", at: daysAgo(0), step: "draft", text: "Tighten it", target: "all", asked, replies: {}, ...extra });
	const replied = (agent: AgentId, extra: Partial<Reply> = {}): Reply => ({ agent, started: "a", at: daysAgo(0), text: `${agent} text`, outcome: "done", setting: high, ...extra });

	/** Holds `/turn` open; `emit` sends an event on it, and `end` closes it as the server does. */
	function serveTurn() {
		let control!: ReadableStreamDefaultController<Uint8Array>;
		answers["/__studio/posts/b/turn"] = () => new Response(new ReadableStream({ start: (c) => void (control = c) }));
		const emit = (...events: TurnEvent[]) =>
			act(async () => {
				for (const { type, data } of events) control.enqueue(new TextEncoder().encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
			});
		const end = async (rounds: Round[]) => {
			answers["/__studio/posts/b/thread"] = json(threadView({ rounds }));
			await emit({ type: "done", data: {} });
			await act(async () => control.close());
		};
		/** Drops the connection. */
		const breakOff = () => act(async () => control.error(new Error("gone")));
		const close = () => act(async () => control.close());
		return { emit, end, breakOff, close };
	}
	const write = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: text } });
	const sendButton = () => screen.getByRole("button", { name: /^Send/ });

	it("shows each setting and the send notice, for the agents asked, and again when the settings change (REQ-49, REQ-50, REQ-54)", async () => {
		await open(inDraft());
		expect(await screen.findAllByText("claude/sonnet · high")).toHaveLength(3);
		expect(screen.getByText("claude/opus · high")).toHaveAttribute("title", "Set in plugins/writing-studio/agents.config.json");
		const one = "Sends this post to Anthropic with your Claude Code login";
		expect(screen.getByText(one)).toBeInTheDocument();

		const codex: SettingResult = { setting: { provider: "codex", model: "m", effort: "high" }, file: ".studio/agents.json" };
		answers["/__studio/posts/b/thread"] = json(threadView({ settings: { ...SETTINGS, skeptic: codex } }));
		fireEvent.focus(window);
		expect(await screen.findByText("Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins")).toBeInTheDocument();
		expect(screen.getByText("codex/m · high")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Clio" }));
		expect(screen.getByText(one)).toBeInTheDocument();
	});

	it("sends with ⌘Enter, streams, locks the steps, and says each reply once (REQ-13, REQ-85.2, REQ-86)", async () => {
		const turn = serveTurn();
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		const message = screen.getByRole("textbox", { name: "Message" });
		ctrl("Enter");
		fireEvent.keyDown(message, { key: "Enter", metaKey: true });
		expect(writes("turn")).toEqual([]);
		write("Tighten it");
		fireEvent.keyDown(message, { key: "Enter", metaKey: true });
		await waitFor(() => expect(writes("turn").map((w) => w.body)).toEqual([{ base: `hash of ${POST}`, files: {}, message: "Tighten it", target: "all" }]));
		await waitFor(() => expect(message).toHaveValue(""));

		const round = roundOf(["drafter", "clio"], { gate: "a1b2c3d4e5" });
		await turn.emit(
			{ type: "round", data: { round, agents: ["drafter", "clio"] } },
			{ type: "start", data: { agent: "clio", setting: high } },
			{ type: "delta", data: { agent: "clio", text: "Old" } },
			{ type: "reset", data: { agent: "clio" } },
			{ type: "delta", data: { agent: "clio", text: "Too " } },
			{ type: "delta", data: { agent: "clio", text: "slow" } },
		);
		expect(screen.getByText("Too slow")).toBeInTheDocument();
		expect(screen.getByText(/Saved your edits first/)).toHaveTextContent("Saved your edits first (a1b2c3d)");
		const log = screen.getByRole("log");
		expect(log).toBeEmptyDOMElement();
		expect(screen.getByText("The Drafter is writing v1…")).toBeInTheDocument();
		expect(editor("post.md").state.readOnly).toBe(true);
		expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeDisabled();
		const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("button");
		expect(steps).toHaveLength(5);
		for (const step of steps) {
			expect(step).toHaveAttribute("aria-disabled", "true");
			fireEvent.click(step);
		}
		expect(writes("step")).toEqual([]);

		// The Drafter's commit shows without a reload, while Clio goes on (REQ-37).
		const v1 = { n: 1, sha: "f00dfeed00", at: daysAgo(0), note: "First draft" };
		answers["/__studio/posts/b"] = json(inDraft(POST.replace("Text", "New text"), { versions: [v1] }));
		const wrote = replied("drafter", { text: "", version: v1 });
		// Until the new text is there, the old one stays locked.
		const fresh = answers["/__studio/posts/b"]!;
		let arrive!: () => void;
		const arrived = new Promise<void>((resolve) => (arrive = resolve));
		answers["/__studio/posts/b"] = async () => {
			await arrived;
			return fresh();
		};
		await turn.emit({ type: "reply", data: { round: "r1", reply: wrote } });
		expect(screen.getByText(/Wrote v1: First draft/)).toBeInTheDocument();
		expect(editor("post.md").state.sliceDoc()).toBe("Text\n");
		expect(editor("post.md").state.readOnly).toBe(true);
		await act(async () => arrive());
		await waitFor(() => expect(editor("post.md").state.sliceDoc()).toBe("New text\n"));
		await waitFor(() => expect(editor("post.md").state.readOnly).toBe(false));
		expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeDisabled();
		await turn.emit({ type: "reply", data: { round: "r1", reply: replied("clio") } });
		await turn.end([{ ...round, replies: { drafter: wrote, clio: replied("clio") } }]);

		await waitFor(() => expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeEnabled());
		expect([...log.children].map((p) => p.textContent)).toEqual(["The Drafter wrote v1: First draft", "Clio replied"]);
		expect(screen.getByRole("button", { name: /v1 First draft/ })).toBeInTheDocument();
	});

	it("keeps the message when nothing was sent, and asks about the changed files (INV-3)", async () => {
		await open(inDraft());
		await append("Mine", "post.md");
		answers["/__studio/posts/b/turn"] = json({ error: "The file changed outside the studio", code: "disk-changed" }, 409);
		answers["/__studio/posts/b"] = json(inDraft(POST.replace("Text", "Theirs")));
		write("Go");
		fireEvent.click(sendButton());
		expect(await screen.findByRole("button", { name: "Keep mine" })).toBeInTheDocument();
		expect(writes("turn")[0]!.body.files).toEqual({ "post.md": `${POST}Mine` });
		expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("Go");
		expect(sendButton()).toBeDisabled();
	});

	it("shows a failed turn with Retry, for that agent only (REQ-40, REQ-41)", async () => {
		const failed = replied("skeptic", { outcome: "error", text: "", error: "Run `npm run proof:codex`" });
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio", "skeptic"], { replies: { clio: replied("clio"), skeptic: failed } })] }));
		serveTurn();
		await open(inDraft());
		const reply = within(await screen.findByRole("group", { name: "Skeptic's reply" }));
		expect(reply.getByText("npm run proof:codex").tagName).toBe("CODE");
		expect(screen.getByText("clio text")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Retry Clio" })).toBeNull();
		expect(reply.getByRole("button", { name: "Retry Skeptic" })).toHaveAttribute("title", "Sends this post to Anthropic with your Claude Code login");
		fireEvent.click(reply.getByRole("button", { name: "Retry Skeptic" }));
		await waitFor(() => expect(writes("turn")[0]!.body).toMatchObject({ retry: { round: "r1", agent: "skeptic" } }));
	});

	it("stops one reply, and keeps a stopped draft (REQ-39, REQ-39.1)", async () => {
		const turn = serveTurn();
		answers["/__studio/posts/b/stop"] = json({ stopped: true });
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		const round = roundOf(["drafter"], { target: "drafter" });
		await turn.emit({ type: "round", data: { round, agents: ["drafter"] } }, { type: "delta", data: { agent: "drafter", text: "Half a <!-- cha" } });
		expect(screen.getByRole("group", { name: "The Drafter's text" })).toHaveTextContent(/^Half a$/);
		fireEvent.click(screen.getByRole("button", { name: "Stop Drafter" }));
		expect(writes("stop")[0]!.body).toEqual({ agent: "drafter" });
		const stopped = replied("drafter", { outcome: "stopped", text: "Half a" });
		await turn.emit({ type: "reply", data: { round: "r1", reply: stopped } });
		await turn.end([{ ...round, replies: { drafter: stopped } }]);

		const saved = inDraft(POST.replace("Text", "Half a"));
		answers["/__studio/posts/b/keep-partial"] = () => {
			answers["/__studio/posts/b"] = json(saved);
			answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [{ ...round, replies: { drafter: { ...stopped, kept: true } } }] }));
			return json({ sha: "x", view: saved, state: studioState() })();
		};
		const keep = await screen.findByRole("button", { name: "Keep this partial draft" });
		expect(screen.getByText("Keeping it replaces the post's whole text with this part.")).toBeInTheDocument();
		await waitFor(() => expect(keep).toBeEnabled());
		fireEvent.click(keep);
		await waitFor(() => expect(editor("post.md").state.sliceDoc()).toBe("Half a\n"));
		await waitFor(() => expect(screen.queryByRole("button", { name: "Keep this partial draft" })).toBeNull());
	});

	it("shows the kept draft over edits its gate committed, with no false conflict (REQ-39.1, INV-3)", async () => {
		const stopped = replied("drafter", { outcome: "stopped", text: "Half a" });
		const round = roundOf(["drafter"], { replies: { drafter: stopped } });
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [round] }));
		await open(inDraft());
		await append("Mine", "post.md");
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		const saved = inDraft(POST.replace("Text", "Half a"));
		answers["/__studio/posts/b/keep-partial"] = () => {
			answers["/__studio/posts/b"] = json(saved);
			return json({ sha: "x", view: saved, state: studioState() })();
		};
		fireEvent.click(await screen.findByRole("button", { name: "Keep this partial draft" }));
		await waitFor(() => expect(writes("keep-partial").map((w) => w.body.files)).toEqual([{ "post.md": `${POST}Mine` }]));
		await waitFor(() => expect(editor("post.md").state.sliceDoc()).toBe("Half a\n"));
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
		expect(await badge(/up to date/)).toBeInTheDocument();
	});

	it("asks for proposals once on entering Shape, and not on a reload (REQ-36)", async () => {
		serveTurn();
		serveSaves("step", { step: "shape", stage: "growing" });
		await open(seedView());
		await append("More.");
		fireEvent.click(screen.getByRole("button", { name: "Move to Shape →" }));
		await waitFor(() => expect(writes("turn").map((w) => w.body)).toEqual([expect.objectContaining({ opening: true })]));

		cleanup();
		sent = [];
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio"], { step: "shape", opening: true })] }));
		await open(inShape());
		await screen.findByText("claude/opus · high");
		expect(writes("turn")).toEqual([]);
		expect(screen.queryByRole("button", { name: /for proposals/ })).toBeNull();
	});

	it("fills a field from a proposal as an unsaved edit, and gates Draft on all three (REQ-36.2, REQ-36.3)", async () => {
		const proposals = { clio: replied("clio", { proposals: { title: ["One", "Two"] } }), skeptic: replied("skeptic", { proposals: { point: ["P"], audience: ["A"] } }) };
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio", "skeptic"], { step: "shape", replies: proposals })] }));
		await open(inShape());
		const move = screen.getByRole("button", { name: "Move to Draft →" });
		expect(within(await screen.findByRole("group", { name: "Proposed title" })).getByText("claude/sonnet · high")).toBeInTheDocument();
		for (const text of ["Two", "P", "A"]) {
			expect(move).toBeDisabled();
			fireEvent.click(screen.getByRole("button", { name: `Accept: ${text}` }));
		}
		expect(move).toBeEnabled();
		expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Two");
		expect(screen.getAllByText("updated")).toHaveLength(3);
		expect(await badge("blog/b · unsaved changes")).toBeInTheDocument();
		expect(sent.filter((s) => !s.url.endsWith("/buffer"))).toEqual([]);

		fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "" } });
		expect(screen.getByText("edited by you")).toBeInTheDocument();
		expect(move).toBeDisabled();
		expect(move).toHaveAccessibleDescription("Needs a title, point and audience");
	});

	it("buffers a field edit on its own (REQ-16)", async () => {
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open(inShape());
		vi.useFakeTimers();
		fireEvent.change(screen.getByRole("textbox", { name: "Point" }), { target: { value: "Mine" } });
		await act(() => vi.advanceTimersByTimeAsync(5100));
		expect(writes("buffer").map((w) => w.body.files)).toEqual([{ "seed.md": expect.stringMatching(/^point: Mine$/m) }]);
	});

	it("shows the gate for an emptied title that post.md still has", async () => {
		await open(inShape({ "post.md": POST, "seed.md": SEED }));
		const move = screen.getByRole("button", { name: "Move to Draft →" });
		expect(move).toBeEnabled();
		fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: " " } });
		expect(move).toBeDisabled();
	});

	it("previews a version read-only, with a way back to unsaved text (REQ-42)", async () => {
		const versions = [{ n: 1, sha: "x", at: "x", note: "First draft" }, { n: 2, sha: "y", at: "x", note: "Shorter" }];
		answers["/__studio/posts/b/versions/1"] = json({ text: "Old text" });
		await open(inDraft(POST, { versions }));
		await append("Mine", "post.md");
		fireEvent.click(screen.getByRole("button", { name: /v1 First draft/ }));
		const old = await screen.findByRole("textbox", { name: "post.md, v1" });
		expect(old).toHaveValue("Old text");
		expect(old).toHaveAttribute("readonly");
		fireEvent.click(screen.getByRole("button", { name: "Back to the post" }));
		expect(editor("post.md").state.sliceDoc()).toBe("Text\nMine");
	});

	it("shows Move to Revise's gate without a draft (REQ-12.2)", async () => {
		await open(inDraft(POST.replace("\nText\n", "")));
		const move = screen.getByRole("button", { name: "Move to Revise →" });
		expect(move).toBeDisabled();
		expect(move).toHaveAccessibleDescription("Needs a draft in post.md");
	});

	it("has no composer in a step without agents, or on a read-only post (REQ-29)", async () => {
		await open(view(row("b", { stage: "draft", step: "revise" })));
		const agents = screen.getByRole("button", { name: "Agents" });
		expect(agents).toHaveAttribute("aria-expanded", "false");
		await waitFor(() => expect(screen.getByRole("button", { name: "Drafter" })).toHaveAccessibleDescription("Drafter · claude/opus · high"));
		expect(screen.queryByRole("list", { name: "Agent settings" })).toBeNull();
		fireEvent.click(agents);
		expect(screen.getByRole("list", { name: "Agent settings" })).toHaveTextContent("claude/opus · high");
		expect(screen.getByText("In Revise, select text to ask an agent")).toBeInTheDocument();
		expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
		cleanup();
		await open(view(row("a")));
		expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
		expect(within(screen.getByRole("complementary", { name: "Agents" })).getByText(REASON)).toBeInTheDocument();
	});

	it("sends nothing before the settings are there, and clears a load error once they are (REQ-54)", async () => {
		answers["/__studio/posts/b/thread"] = json({ error: "Thread down" }, 500);
		await open(inDraft());
		expect(await screen.findByText("Thread down")).toBeInTheDocument();
		write("Go");
		expect(sendButton()).toBeDisabled();
		fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Enter", metaKey: true });
		await act(async () => {});
		expect(writes("turn")).toEqual([]);

		answers["/__studio/posts/b/thread"] = json(threadView());
		fireEvent.focus(window);
		await waitFor(() => expect(sendButton()).toBeEnabled());
		expect(screen.queryByText("Thread down")).toBeNull();

		// A failed request's error isn't the load's to clear.
		answers["/__studio/posts/b/turn"] = json({ error: "Not now" }, 500);
		fireEvent.click(sendButton());
		expect(await screen.findByText("Not now")).toBeInTheDocument();
		const reads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/thread")).length;
		const before = reads();
		fireEvent.focus(window);
		await waitFor(() => expect(reads()).toBeGreaterThan(before));
		await act(async () => {});
		expect(screen.getByText("Not now")).toBeInTheDocument();
	});

	it("keeps text typed while the message was being sent", async () => {
		let answer!: () => void;
		const held = new Promise<void>((resolve) => (answer = resolve));
		answers["/__studio/posts/b/turn"] = async () => {
			await held;
			return new Response("event: done\ndata: {}\n\n");
		};
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		write("Go, and also this");
		await act(async () => answer());
		await waitFor(() => expect(sendButton()).toBeEnabled());
		expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("Go, and also this");
	});

	it("names the company on the way back to Shape (REQ-54)", async () => {
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		expect(screen.getByRole("button", { name: /Shape$/ })).toHaveAccessibleDescription("Back to Shape · Sends this post to Anthropic with your Claude Code login");
		expect(screen.getByRole("button", { name: /Seed$/ })).toHaveAccessibleDescription("Back to Seed");
	});

	it("says when the connection breaks off mid-reply, and unlocks the steps", async () => {
		const turn = serveTurn();
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		await turn.emit({ type: "round", data: { round: roundOf(["clio"]), agents: ["clio"] } }, { type: "delta", data: { agent: "clio", text: "Hal" } });
		expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeDisabled();
		await turn.breakOff();
		expect(await screen.findByText(/The connection closed before the reply ended/)).toBeInTheDocument();
		await waitFor(() => expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeEnabled());
	});

	it("shows why a turn ended early, and unlocks the steps", async () => {
		const turn = serveTurn();
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		await turn.emit({ type: "round", data: { round: roundOf(["clio"]), agents: ["clio"] } }, { type: "error", data: { message: "Can't write clio.json" } });
		await turn.close();
		expect(await screen.findByText("Can't write clio.json")).toBeInTheDocument();
		await waitFor(() => expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeEnabled());
	});

	it("shows text with a line separator in it", async () => {
		const turn = serveTurn();
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		await turn.emit({ type: "round", data: { round: roundOf(["clio"], { text: "One\u2028two" }), agents: ["clio"] } }, { type: "delta", data: { agent: "clio", text: "Three\u2029four" } });
		expect(screen.getByRole("group", { name: "Clio's reply" })).toHaveTextContent("Three\u2029four", { normalizeWhitespace: false });
		await turn.end([]);
	});

	it("offers Retry on a turn the dev server never finished, in its own step only (REQ-41)", async () => {
		const failed = replied("clio", { outcome: "error", text: "", error: "Down" });
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio"], { id: "r0", step: "shape", replies: { clio: failed } }), roundOf(["clio"])] }));
		serveTurn();
		await open(inDraft());
		expect(await screen.findByText("No reply: the dev server went away during this turn.")).toBeInTheDocument();
		// One button: the failed round is from Shape, and the post is in Draft.
		fireEvent.click(screen.getByRole("button", { name: "Retry Clio" }));
		await waitFor(() => expect(writes("turn")[0]!.body).toMatchObject({ retry: { round: "r1", agent: "clio" } }));
	});

	it("says when Stop didn't go through, and offers it again", async () => {
		const turn = serveTurn();
		answers["/__studio/posts/b/stop"] = json({ error: "Stop failed" }, 500);
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		write("Go");
		fireEvent.click(sendButton());
		await waitFor(() => expect(writes("turn")).toHaveLength(1));
		await turn.emit({ type: "round", data: { round: roundOf(["clio"]), agents: ["clio"] } });
		const stop = screen.getByRole("button", { name: "Stop Clio" });
		fireEvent.click(stop);
		expect(stop).toBeDisabled();
		expect(await screen.findByText("Stop failed")).toBeInTheDocument();
		expect(stop).toBeEnabled();
		await turn.end([]);
	});

	it("says when a version doesn't load", async () => {
		answers["/__studio/posts/b/versions/1"] = json({ error: "b has no draft v1" }, 404);
		await open(inDraft(POST, { versions: [{ n: 1, sha: "x", at: "x", note: "First draft" }] }));
		fireEvent.click(screen.getByRole("button", { name: /v1 First draft/ }));
		expect(await screen.findByText("Couldn't load v1: b has no draft v1")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Back to the post" }));
		expect(editor("post.md").state.sliceDoc()).toBe("Text\n");
	});

	it("offers to ask for proposals in Shape when nobody has", async () => {
		serveTurn();
		const codex: SettingResult = { setting: { provider: "codex", model: "m", effort: "high" }, file: ".studio/agents.json" };
		answers["/__studio/posts/b/thread"] = json(threadView({ settings: { ...SETTINGS, skeptic: codex } }));
		await open(inShape());
		const button = await screen.findByRole("button", { name: "Ask Clio and the Skeptic for proposals" });
		// It asks both, whoever the composer is set to (REQ-54).
		fireEvent.click(screen.getByRole("button", { name: "Clio" }));
		expect(button).toHaveAttribute("title", "Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins");
		fireEvent.click(button);
		await waitFor(() => expect(writes("turn").map((w) => w.body)).toEqual([expect.objectContaining({ opening: true })]));
	});

	it("shows a broken setting on that agent's row only (REQ-53)", async () => {
		const broken: SettingResult = { error: { file: ".studio/agents.json", message: "`.studio/agents.json`: unknown provider 'openai' for the Skeptic. Use claude or codex." } };
		answers["/__studio/posts/b/thread"] = json(threadView({ settings: { ...SETTINGS, skeptic: broken } }));
		await open(inDraft());
		await screen.findByText("claude/opus · high");
		const rows = within(screen.getByRole("list", { name: "Agent settings" })).getAllByRole("listitem").map((li) => li.textContent);
		expect(rows).toEqual([
			"Drafterclaude/opus · high",
			"Clioclaude/sonnet · high",
			"Editorclaude/sonnet · high",
			"Skeptic.studio/agents.json: unknown provider 'openai' for the Skeptic. Use claude or codex.",
		]);
	});

	it("shows the commit a retry made of unsaved edits (REQ-43)", async () => {
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio"], { replies: { clio: replied("clio", { gate: "c0ffee1234" }) } })] }));
		await open(inDraft());
		const reply = await screen.findByRole("group", { name: "Clio's reply" });
		expect(reply).toHaveTextContent("Saved your edits first (c0ffee1)");
	});

	it("waits for a turn it didn't start, then shows its replies", async () => {
		answers["/__studio/posts/b/thread"] = json(threadView({ running: true, rounds: [roundOf(["clio"])] }));
		await open(inDraft());
		expect(await screen.findByText("Replying…")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeDisabled();
		answers["/__studio/posts/b/thread"] = json(threadView({ rounds: [roundOf(["clio"], { replies: { clio: replied("clio") } })] }));
		expect(await screen.findByText("clio text", {}, { timeout: 3000 })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Move to Revise →" })).toBeEnabled();
	});
});

const PASSAGE = "Agents always leave comments.";
const TEXT = `The first paragraph opens the post.\n\n${PASSAGE} Nobody reads them.\n\nThe last paragraph closes it.\n`;
const FRONT = "---\ntitle: T\nstage: draft\n---\n\n";
const inRevise = (text = TEXT, extra: Partial<PostView> = {}) =>
	view(row("b", { title: "T", stage: "draft", step: "revise" }), { files: { "post.md": FRONT + text }, contentHash: `hash of ${text}`, ...extra });
const anchorTo = (text: string, body = TEXT) => anchorOf(body, body.indexOf(text), body.indexOf(text) + text.length)!;
const cardOf = (extra: Partial<Card> = {}): Card => ({
	id: "c1",
	agent: "skeptic",
	at: "2026-12-30T10:00:00Z",
	anchor: anchorTo(PASSAGE),
	outcome: "done",
	reason: "“Always” claims too much.",
	replacement: "Agents often leave comments.",
	setting: { provider: "claude", model: "sonnet", effort: "high" },
	...extra,
});
const serveCards = (...cards: Card[]) => (answers["/__studio/posts/b/cards"] = json({ cards, running: false }));
const select = (text: string) =>
	act(async () => {
		const target = editor("post.md");
		const from = target.state.doc.toString().indexOf(text);
		target.dispatch({ selection: { anchor: from, head: from + text.length } });
	});
const edit = (old: string, now: string) =>
	act(async () => {
		const target = editor("post.md");
		const from = target.state.doc.toString().indexOf(old);
		target.dispatch({ changes: { from, to: from + old.length, insert: now } });
	});
const suggestion = (name = "Suggestion from the Skeptic") => screen.findByRole("region", { name });
const buttonsIn = (element: HTMLElement) => within(element).getAllByRole("button").map((b) => b.textContent);
const toolbar = () => screen.queryByRole("toolbar", { name: "Ask about selection" });

describe("Revise", () => {
	/** Holds `/ask` open; `emit` sends events on it, and `end` closes it as the server does. */
	function serveAsk() {
		let control!: ReadableStreamDefaultController<Uint8Array>;
		answers["/__studio/posts/b/ask"] = () => new Response(new ReadableStream({ start: (c) => void (control = c) }));
		const emit = (...events: CardEvent[]) =>
			act(async () => {
				for (const { type, data } of events) control.enqueue(new TextEncoder().encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
			});
		const end = async (card: Card) => {
			serveCards(card);
			await emit({ type: "card", data: { card } }, { type: "done", data: {} });
			await act(async () => control.close());
		};
		return { emit, end };
	}

	it("offers three agents on selected text, with the company and setting, and ⌘K goes there and Esc back (REQ-44.1, REQ-54.1)", async () => {
		await open(inRevise());
		expect(toolbar()).toBeNull();
		ctrl("k");
		expect(screen.getByText("Select the text to ask about first")).toBeInTheDocument();
		await select("\n\n");
		expect(toolbar()).toBeNull();
		await select(PASSAGE);
		expect(buttonsIn(toolbar()!)).toEqual(["Ask Editor", "Ask Skeptic", "Ask Drafter"]);
		const skeptic = screen.getByRole("button", { name: "Ask Skeptic" });
		await waitFor(() => expect(skeptic).toHaveAccessibleDescription("Sends this post to Anthropic with your Claude Code login · claude/sonnet · high"));
		expect(ctrl("k")).toBe(false);
		expect(screen.getByRole("button", { name: "Ask Editor" })).toHaveFocus();
		fireEvent.keyDown(document.activeElement!, { key: "Escape" });
		expect(editor("post.md").contentDOM).toHaveFocus();
		expect(toolbar()).not.toBeNull();
		expect(sent.filter((s) => s.url !== "/posts/b/buffer")).toEqual([]);
	});

	it("keeps the buttons off until the settings are there (REQ-54.1)", async () => {
		answers["/__studio/posts/b/thread"] = json({ error: "Settings down" }, 500);
		await open(inRevise());
		await select(PASSAGE);
		const button = screen.getByRole("button", { name: "Ask Editor" });
		expect(button).toBeDisabled();
		await waitFor(() => expect(button).toHaveAccessibleDescription("Settings down"));
	});

	it("asks with the unsaved edits, streams only the reason, locks the steps, and says the end once (REQ-13, REQ-44.2, REQ-44.3, REQ-86)", async () => {
		const asked = serveAsk();
		await open(inRevise());
		await edit("opens the post", "opens it");
		await select(PASSAGE);
		const button = screen.getByRole("button", { name: "Ask Skeptic" });
		await waitFor(() => expect(button).toBeEnabled());
		const now = TEXT.replace("opens the post", "opens it");
		answers["/__studio/posts/b"] = json(inRevise(now));
		fireEvent.click(button);
		await waitFor(() => expect(writes("ask").map((w) => w.body)).toEqual([{ base: `hash of ${TEXT}`, files: { "post.md": FRONT + now }, agent: "skeptic", from: now.indexOf(PASSAGE), text: PASSAGE }]));
		expect(toolbar()).toBeNull();

		const card = cardOf({ anchor: anchorTo(PASSAGE, now), gate: "a1b2c3d4e5" });
		await asked.emit(
			{ type: "card", data: { card: { ...card, outcome: "running", reason: "", replacement: undefined, setting: undefined } } },
			{ type: "start", data: { setting: card.setting! } },
			{ type: "delta", data: { text: "Too much.\n\n<repl" } },
		);
		const item = await suggestion();
		expect(item).toHaveTextContent("Saved your edits first (a1b2c3d)");
		expect(within(item).getByText("Too much.")).toBeInTheDocument();
		expect(buttonsIn(item)).toEqual(["Stop"]);
		const log = screen.getByRole("log", { name: "Finished suggestions" });
		expect(log).toBeEmptyDOMElement();
		const move = screen.getByRole("button", { name: "Move to Finish →" });
		expect(move).toBeDisabled();
		for (const step of within(screen.getByRole("list", { name: "Steps" })).getAllByRole("button")) expect(step).toHaveAttribute("aria-disabled", "true");
		// Adam can go on typing.
		expect(editor("post.md").state.readOnly).toBe(false);
		answers["/__studio/posts/b/stop"] = json({ stopped: true });
		fireEvent.click(within(item).getByRole("button", { name: "Stop" }));
		expect(writes("stop").map((w) => w.body)).toEqual([{ agent: "skeptic" }]);

		await asked.end(card);
		await waitFor(() => expect(buttonsIn(item)).toEqual(["Accept", "Edit", "Dismiss"]));
		expect([...log.children].map((p) => p.textContent)).toEqual(["The Skeptic suggested a change"]);
		await waitFor(() => expect(move).toBeEnabled());
	});

	it("shows the change without relying on color, the reason and the setting it ran on, also after the settings change (REQ-50.1, REQ-87)", async () => {
		serveCards(cardOf(), cardOf({ id: "c2", agent: "editor", replacement: PASSAGE, reason: "It holds up." }));
		answers["/__studio/posts/b/thread"] = json(threadView({ settings: { ...SETTINGS, skeptic: onClaude("haiku") } }));
		await open(inRevise());
		const item = await suggestion();
		expect(item.querySelector("del")).toHaveTextContent("always");
		expect(item.querySelector("ins")).toHaveTextContent("often");
		expect(within(item).getByText("“Always” claims too much.")).toBeInTheDocument();
		expect(within(item).getByText("claude/sonnet · high")).toBeInTheDocument();
		const same = await suggestion("Suggestion from the Editor");
		expect(same).toHaveTextContent("No change suggested");
		expect(buttonsIn(same)).toEqual(["Dismiss"]);
	});

	it("accepts a card: the new text shows without a reload or a false conflict, and undo and the cursor stay (REQ-46)", async () => {
		serveCards(cardOf());
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		await open(inRevise());
		const item = await suggestion();
		await edit("closes it", "ends it");
		await select(PASSAGE);
		const mounted = editor("post.md");
		const mine = TEXT.replace("closes it", "ends it");
		const saved = inRevise(mine.replace(PASSAGE, "Agents often leave comments."));
		let answer!: () => void;
		const held = new Promise<void>((resolve) => (answer = resolve));
		answers["/__studio/posts/b/cards/c1/accept"] = async () => {
			await held;
			answers["/__studio/posts/b"] = json(saved);
			serveCards();
			return json({ sha: "f00dfeed00", view: saved, state: studioState() })();
		};
		fireEvent.click(within(item).getByRole("button", { name: "Accept" }));
		await waitFor(() => expect(writes("cards/c1/accept").map((w) => w.body)).toEqual([{ base: `hash of ${TEXT}`, files: { "post.md": FRONT + mine } }]));
		expect(editor("post.md").state.readOnly).toBe(true);
		await act(async () => answer());
		await waitFor(() => expect(item).not.toBeInTheDocument());
		expect(editor("post.md")).toBe(mounted);
		expect(mounted.state.sliceDoc()).toBe(saved.files["post.md"]!.slice(FRONT.length));
		expect(mounted.state.readOnly).toBe(false);
		expect(mounted.contentDOM).toHaveFocus();
		// The new text isn't what he selected, so nothing is offered on it.
		expect(mounted.state.selection.main.empty).toBe(true);
		expect(toolbar()).toBeNull();
		expect(screen.getByText("Accepted as f00dfee")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
		expect(await badge(/up to date/)).toBeInTheDocument();
	});

	it("saves an edited card, and keeps Adam's text when that fails (REQ-47)", async () => {
		serveCards(cardOf());
		await open(inRevise());
		const item = await suggestion();
		fireEvent.click(within(item).getByRole("button", { name: "Edit" }));
		const box = within(item).getByRole("textbox", { name: "Your version of the suggestion" });
		expect(box).toHaveValue("Agents often leave comments.");
		fireEvent.change(box, { target: { value: "Mine." } });
		answers["/__studio/posts/b/cards/c1/accept"] = json({ error: "Couldn't commit: no" }, 500);
		fireEvent.click(within(item).getByRole("button", { name: "Save edit" }));
		expect(await within(item).findByRole("alert")).toHaveTextContent("Couldn't commit: no");
		expect(writes("cards/c1/accept")[0]!.body).toMatchObject({ edited: "Mine." });
		expect(box).toHaveValue("Mine.");

		// The agent's text went in, and his didn't: no false conflict, and his text stays to copy.
		const half = inRevise(TEXT.replace(PASSAGE, "Agents often leave comments."));
		answers["/__studio/posts/b/cards/c1/accept"] = () => {
			answers["/__studio/posts/b"] = json(half);
			serveCards(cardOf({ applied: true }));
			return json({ error: "The agent's text was saved, but your edit of it wasn't: no", code: "half-saved" }, 500)();
		};
		await waitFor(() => expect(within(item).getByRole("button", { name: "Save edit" })).toBeEnabled());
		fireEvent.click(within(item).getByRole("button", { name: "Save edit" }));
		await waitFor(() => expect(item).toHaveTextContent("Text changed"));
		expect(within(item).getByRole("alert")).toHaveTextContent("your edit of it wasn't");
		expect(box).toHaveValue("Mine.");
		expect(box).toHaveAttribute("readonly");
		expect(buttonsIn(item)).toEqual(["Dismiss"]);
		expect(editor("post.md").state.sliceDoc()).toContain("Agents often leave comments.");
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
	});

	it("marks a card whose text changed, offers only Dismiss, and takes it back when that's undone (REQ-45, REQ-45.1)", async () => {
		serveCards(cardOf(), cardOf({ id: "c2", agent: "editor", outcome: "error", error: "Down", replacement: undefined, reason: "" }));
		await open(inRevise());
		const item = await suggestion();
		const failed = await suggestion("Suggestion from the Editor");
		expect(buttonsIn(failed)).toEqual(["Retry", "Dismiss"]);
		await edit("The first paragraph", "A new first paragraph");
		expect(buttonsIn(item)).toEqual(["Accept", "Edit", "Dismiss"]);
		await edit("always", "never");
		expect(item).toHaveTextContent("Text changed");
		expect(buttonsIn(item)).toEqual(["Dismiss"]);
		expect(buttonsIn(failed)).toEqual(["Dismiss"]);
		await edit("never", "always");
		expect(item).not.toHaveTextContent("Text changed");
		expect(buttonsIn(item)).toEqual(["Accept", "Edit", "Dismiss"]);
	});

	it("dismisses a card for good, and gives the focus to the editor (REQ-48)", async () => {
		serveCards(cardOf());
		answers["/__studio/posts/b/cards/c1/dismiss"] = json(null, 204);
		await open(inRevise());
		const item = await suggestion();
		fireEvent.click(within(item).getByRole("button", { name: "Dismiss" }));
		await waitFor(() => expect(item).not.toBeInTheDocument());
		expect(editor("post.md").contentDOM).toHaveFocus();
		expect(sent.map((s) => s.url)).toEqual(["/posts/b/cards/c1/dismiss"]);
	});

	it("asks before leaving with Adam's own text in a card", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		serveCards(cardOf());
		await open(inRevise());
		const item = await suggestion();
		fireEvent.click(within(item).getByRole("button", { name: "Edit" }));
		fireEvent.change(within(item).getByRole("textbox"), { target: { value: "Mine." } });
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("lose them"));

		// Another step hides the card, not the risk.
		serveSaves("step", { step: "finish", stage: "ready" });
		const move = screen.getByRole("button", { name: "Move to Finish →" });
		await waitFor(() => expect(move).toBeEnabled());
		fireEvent.click(move);
		await waitFor(() => expect(item).not.toBeInTheDocument());
		fireEvent.click(screen.getByRole("link", { name: "Writing Studio" }));
		expect(confirm).toHaveBeenCalledTimes(2);
	});

	it("shows a conflict and sends nothing when the disk changed (INV-3)", async () => {
		await open(inRevise());
		await edit("closes it", "ends it");
		await select(PASSAGE);
		const button = screen.getByRole("button", { name: "Ask Editor" });
		await waitFor(() => expect(button).toBeEnabled());
		answers["/__studio/posts/b/ask"] = json({ error: "The file changed outside the studio", code: "disk-changed" }, 409);
		answers["/__studio/posts/b"] = json(inRevise(TEXT.replace("The last", "Theirs. The last")));
		fireEvent.click(button);
		expect(await screen.findByRole("button", { name: "Keep mine" })).toBeInTheDocument();
		expect(writes("ask")).toHaveLength(1);
		expect(screen.queryByRole("region", { name: /^Suggestion/ })).toBeNull();
	});

	it("offers the same passage again once it's selected again (REQ-44.1)", async () => {
		await open(inRevise());
		await select(PASSAGE);
		const button = screen.getByRole("button", { name: "Ask Editor" });
		await waitFor(() => expect(button).toBeEnabled());
		answers["/__studio/posts/b/ask"] = json({ error: "Not now" }, 500);
		fireEvent.click(button);
		expect(await screen.findByText("Not now")).toBeInTheDocument();
		await act(async () => {});
		expect(toolbar()).toBeNull();
		// Text that changes above it moves the selection, and isn't a new one.
		await act(async () => editor("post.md").dispatch({ changes: { from: 0, insert: "New. " } }));
		expect(toolbar()).toBeNull();
		await act(async () => editor("post.md").dispatch({ selection: { anchor: 0 } }));
		expect(toolbar()).toBeNull();
		await select(PASSAGE);
		expect(toolbar()).not.toBeNull();
	});

	it("shows Move to Finish's gate without text (REQ-12.4)", async () => {
		await open(inRevise(""));
		const move = screen.getByRole("button", { name: "Move to Finish →" });
		expect(move).toBeDisabled();
		expect(move).toHaveAccessibleDescription("Needs text in post.md");
	});
});

describe("History", () => {
	const commit = (n: number, kind: "agent" | "human" | "outside", extra: Partial<HistoryRow> = {}): HistoryRow => ({
		sha: String(n).repeat(40),
		at: daysAgo(n),
		by: { kind, author: kind === "agent" ? "drafter" : "Jane" },
		step: "draft",
		subject: `Commit ${n}`,
		pushed: true,
		yourEdit: false,
		...extra,
	});
	const ROWS = [
		commit(1, "human", { step: "revise", pushed: false, yourEdit: true }),
		commit(2, "agent"),
		commit(3, "outside", { step: null }),
	];
	const sha = (n: number) => String(n).repeat(40);
	const version = (n: number | null, text: string | undefined) => ({ sha: n === null ? null : sha(n), files: text === undefined ? {} : { "post.md": text } });
	const OLD = "---\nstage: ready\n---\n\nIt always works.\n";
	const NEW = "---\nstage: draft\n---\n\nIt often works.\n";
	const serve = (slug = "b") => {
		answers[`/__studio/posts/${slug}/history`] = json(ROWS);
		answers[`/__studio/posts/${slug}/diff?b=${sha(1)}`] = json({ a: version(2, OLD), b: version(1, NEW) });
		answers[`/__studio/posts/${slug}/diff?b=${sha(2)}`] = json({ a: version(null, undefined), b: version(2, OLD) });
		// Whichever was picked first, the server puts the older one first.
		answers[`/__studio/posts/${slug}/diff?a=${sha(1)}&b=${sha(3)}`] = json({ a: version(3, OLD), b: version(1, NEW) });
	};
	const show = async (post: PostView) => {
		await open(post);
		fireEvent.keyDown(document.body, { key: "h" });
		return within(screen.getByRole("dialog", { name: "History" }));
	};

	it("lists every field, marks your edit and filters (REQ-55.1, REQ-56, REQ-60)", async () => {
		serve();
		const drawer = await show(inRevise());
		const items = async () => within(await drawer.findByRole("list", { name: "Commits" })).getAllByRole("button").map((b) => b.textContent);
		expect(await items()).toEqual([
			"YouReviseyour edit1 day agoCommit 11111111unpushed",
			"DrafterDraft2 days agoCommit 22222222pushed",
			"Outside studio · JaneNo step3 days agoCommit 33333333pushed",
		]);
		fireEvent.click(drawer.getByRole("button", { name: "Agent" }));
		expect(await items()).toHaveLength(1);
		fireEvent.click(drawer.getByRole("button", { name: "Human" }));
		expect(await items()).toHaveLength(2);
		answers["/__studio/posts/b/history"] = json([ROWS[0]]);
		await send("state", studioState({ head: "y" }));
		fireEvent.click(drawer.getByRole("button", { name: "Agent" }));
		expect(await drawer.findByText("No commits match this filter.")).toBeInTheDocument();
	});

	it("shows a commit's words and fields, and the raw Markdown (REQ-57, REQ-57.1, REQ-57.2)", async () => {
		serve();
		const drawer = await show(inRevise());
		fireEvent.click(await drawer.findByRole("button", { name: /Commit 1/ }));
		expect(await drawer.findByText(/^stage:/)).toHaveTextContent("stage: ready → draft");
		const changes = drawer.getByRole("region", { name: "Changes" });
		expect([...changes.querySelectorAll("del")].map((e) => e.textContent)).toEqual(["ready", "always"]);
		expect([...changes.querySelectorAll("ins")].map((e) => e.textContent)).toEqual(["draft", "often"]);
		fireEvent.click(drawer.getByRole("button", { name: "Markdown" }));
		expect([...changes.querySelectorAll(".ws-diff-line")].map((e) => e.textContent)).toEqual([" ---", "-stage: ready", "+stage: draft", " ---", " ", "-It always works.", "+It often works."]);
		fireEvent.click(drawer.getByRole("button", { name: /Commit 2/ }));
		await waitFor(() => expect(changes.isConnected && changes.querySelector("del")).toBeFalsy());
	});

	it("compares two commits from the older to the newer, and Restore is about the newer (REQ-58)", async () => {
		serve();
		const drawer = await show(inRevise());
		fireEvent.click(await drawer.findByRole("button", { name: /Commit 1/ }));
		fireEvent.click(drawer.getByRole("button", { name: /Commit 3/ }), { shiftKey: true });
		expect(await drawer.findByRole("heading", { name: "3333333 → 1111111" })).toBeInTheDocument();
		expect(drawer.getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual(["All", expect.stringContaining("Commit 1"), expect.stringContaining("Commit 3"), "Prose"]);
		expect(drawer.getByRole("button", { name: "Restore 1111111" })).toBeDisabled();
		expect(drawer.getByText("This is the current version")).toBeInTheDocument();
	});

	it("restores a version with the unsaved edits, and the editor shows it without a reload (REQ-59)", async () => {
		serve();
		answers["/__studio/posts/b/buffer"] = json(null, 204);
		const drawer = await show(inRevise(TEXT, { stage: "published" }));
		await edit("closes it", "ends it");
		fireEvent.click(await drawer.findByRole("button", { name: /Commit 2/ }));
		// Restore keeps the current stage, so there's no warning about taking the post off the site.
		expect(await drawer.findByRole("button", { name: "Restore this version" })).toBeEnabled();
		expect(drawer.queryByText(/isn't published/)).toBeNull();
		const restored = inRevise("It always works.\n", { stage: "published" });
		const newest = commit(4, "human", { subject: "Restore 2222222" });
		answers["/__studio/posts/b/restore"] = () => {
			answers["/__studio/posts/b"] = json(restored);
			answers["/__studio/posts/b/history"] = json([newest, ...ROWS]);
			answers[`/__studio/posts/b/diff?b=${sha(4)}`] = json({ a: version(1, NEW), b: version(4, OLD) });
			return json({ sha: newest.sha, view: restored, state: studioState({ head: newest.sha }) })();
		};
		fireEvent.click(drawer.getByRole("button", { name: "Restore this version" }));
		await waitFor(() => expect(writes("restore").map((w) => w.body)).toEqual([{ base: `hash of ${TEXT}`, files: { "post.md": FRONT + TEXT.replace("closes it", "ends it") }, sha: sha(2) }]));
		await waitFor(() => expect(editor("post.md").state.sliceDoc()).toBe("It always works.\n"));
		expect(await drawer.findByText("Restored as 4444444")).toBeInTheDocument();
		expect(await drawer.findByRole("button", { name: /Restore 2222222/, pressed: true })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
		expect(screen.getByText("This post is live. Saving changes the live post once the PR merges.")).toBeInTheDocument();
	});

	it("diffs on a read-only post, where Restore is off with the reason (REQ-29.3)", async () => {
		serve("a");
		const drawer = await show(view(row("a")));
		fireEvent.click(await drawer.findByRole("button", { name: /Commit 2/ }));
		expect(await drawer.findByText("New file")).toBeInTheDocument();
		const restore = drawer.getByRole("button", { name: "Restore this version" });
		expect(restore).toBeDisabled();
		expect(restore).toHaveAccessibleDescription(`Can't restore: ${REASON}`);
	});

	it("says when there are no commits, and offers Retry when they don't load", async () => {
		answers["/__studio/posts/b/history"] = json({ error: "git log exited with code 128" }, 500);
		const drawer = await show(inRevise());
		expect(await drawer.findByRole("alert")).toHaveTextContent("git log exited with code 128");
		answers["/__studio/posts/b/history"] = json([]);
		fireEvent.click(drawer.getByRole("button", { name: "Retry" }));
		expect(await drawer.findByText(/^No commits touch/)).toHaveTextContent("No commits touch posts/b/ on this branch yet.");
	});

	it("leaves an H typed in the editor or a field alone (REQ-85.3)", async () => {
		await open(inRevise());
		fireEvent.keyDown(editor("post.md").contentDOM, { key: "h" });
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
