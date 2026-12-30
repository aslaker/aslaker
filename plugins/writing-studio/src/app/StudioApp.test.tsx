// The /studio page with fetch and the event stream stubbed: the list, a
// read-only post, editing and saving this worktree's post, the badge, and
// what goes wrong.
import { EditorView } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { badgeState, type GitState } from "../shared/badge.ts";
import type { PostRow, PostView } from "../shared/post.ts";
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
	...extra,
});

type Answer = () => Response | Promise<Response>;
let answers: Record<string, Answer>;
/** Every request but the reads, oldest first. */
let sent: { method: string; url: string; body: { base?: string; files?: Record<string, string>; to?: string } }[];
const json = (body: unknown, status = 200) => () => new Response(status === 204 ? null : JSON.stringify(body), { status });
const writeText = vi.fn();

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
			return (answers[url] ?? json({ error: "Not found" }, 404))();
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
		await waitFor(() => expect(move).toHaveAccessibleDescription("Pushes 3 commits to PR #97"));
		fireEvent.click(move);
		expect(await screen.findByRole("button", { name: "Move to Draft →" })).toBeDisabled();
		expect(writes("step")[0]!.body).toEqual({ base: `hash of ${SEED}`, files: { "seed.md": `${SEED}More.` }, to: "shape" });
		expect(screen.getByText(/fields arrive with ST-4/)).toBeInTheDocument();

		// Back, from the stepper.
		serveSaves("step", { step: "seed", stage: "growing" });
		fireEvent.click(screen.getByRole("button", { name: /Seed$/ }));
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
