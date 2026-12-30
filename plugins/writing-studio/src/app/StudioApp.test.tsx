// The /studio page with fetch stubbed: the list, a read-only post, this
// worktree's post, bad front matter, and loads that fail.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PostRow, PostView } from "../shared/post.ts";
import { StudioApp } from "./StudioApp.tsx";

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

let answers: Record<string, () => Response>;
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
const writeText = vi.fn();

beforeEach(() => {
	answers = {};
	writeText.mockReset().mockResolvedValue(undefined);
	vi.stubGlobal("fetch", vi.fn(async (url: string) => (answers[url] ?? json({ error: "Not found" }, 404))()));
	Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
	window.history.replaceState(null, "", "/studio");
});
afterEach(() => {
	cleanup();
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
		expect(screen.getByRole("button", { name: "blog/b" })).toBeInTheDocument();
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

		expect(screen.getByRole("button", { name: REASON })).toBeInTheDocument();
		expect(screen.getByRole("textbox", { name: "post.md" })).toHaveAttribute("readonly");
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
		expect(region).toBeInTheDocument();
		expect(region).toHaveTextContent(REASON);
	});

	it("copies the start command, from the notice and the badge's popover (REQ-04)", async () => {
		await open(view(row("a")));
		fireEvent.click(screen.getByRole("button", { name: "Copy /start-writing a" }));
		expect(await screen.findByText("Copied")).toBeInTheDocument();
		expect(writeText).toHaveBeenCalledWith("/start-writing a");

		fireEvent.click(screen.getByRole("button", { name: REASON }));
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
		[null, "Read-only · on a detached HEAD, not blog/<slug>"],
	])("says which branch it's on: %s (REQ-29.2)", async (branch, text) => {
		await open(view(row("b", { readOnly: { reason: "not-blog-branch", branch } })));
		expect(screen.getByRole("button", { name: text })).toBeInTheDocument();
		expect(screen.getByRole("textbox")).toHaveAttribute("readonly");
	});
});

describe("other posts", () => {
	it("shows this worktree's post with a neutral badge, not editable yet", async () => {
		await open(view(row("b")));
		expect(screen.getByRole("button", { name: "blog/b" })).toBeInTheDocument();
		expect(screen.getByText(/Editing arrives with saving/)).toBeInTheDocument();
		expect(screen.getByRole("textbox")).toHaveAttribute("readonly");
		expect(screen.getByRole("button", { name: "Drafter" })).toHaveAttribute("title", "Agents arrive with ST-4");
		expect(screen.getByText("Draft").closest("li")).toHaveAttribute("aria-current", "step");
		expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
	});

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
