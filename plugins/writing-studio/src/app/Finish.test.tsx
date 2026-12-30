// Finish and Publish on the page, with fetch and the event stream stubbed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SettingResult } from "../shared/agents.ts";
import { badgeState, type GitState } from "../shared/badge.ts";
import { postFields, type SuggestEvent } from "../shared/finish.ts";
import type { PostView } from "../shared/post.ts";
import type { PreflightRow } from "../shared/preflight.ts";
import type { PublishRow } from "../shared/publish.ts";
import { StudioApp } from "./StudioApp.tsx";

const HERO = "blog/b/0123456789ab-hero.png";
const FULL = `---\ntitle: "A post"\nstage: draft\ndescription: The description.\nexcerpt: The excerpt.\ntags: [ai]\nhero: ${HERO}\nheroAlt: A stack\n---\n\nThe body.\n`;
const BARE = '---\ntitle: "A post"\nstage: draft\n---\n\nThe body.\n';

const viewOf = (post: string, extra: Partial<PostView> = {}): PostView => ({
	slug: "b",
	title: "A post",
	seed: null,
	stage: "draft",
	step: "finish",
	provenance: null,
	updatedAt: null,
	readOnly: false,
	files: { "post.md": post },
	file: "post.md",
	frontMatter: null,
	body: "",
	contentHash: `hash of ${post}`,
	versions: [],
	...extra,
});

type Answer = (request: { signal?: AbortSignal | null; body: unknown }) => Response | Promise<Response>;
let answers: Record<string, Answer>;
let sent: { method: string; url: string; body: { base: string; files: { "post.md"?: string }; to?: string; field?: string } }[];
const json = (body: unknown, status = 200): Answer => () => new Response(status === 204 ? null : JSON.stringify(body), { status });
/** An answer a test lets go when it's ready. */
function held(answer: Answer) {
	let go = () => {};
	const gate = new Promise<void>((resolve) => (go = resolve));
	const held: Answer = async (request) => {
		await Promise.race([gate, new Promise((_, reject) => request.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))]);
		return answer(request);
	};
	return { held, go };
}

const onClaude: SettingResult = { setting: { provider: "claude", model: "sonnet", effort: "high" }, file: "x" };
const thread = { rounds: [], settings: { drafter: onClaude, clio: onClaude, editor: onClaude, skeptic: onClaude }, running: false };
let at = 0;
const studioState = (extra: Partial<GitState> = {}) => {
	const git: GitState = {
		unavailable: null,
		blocked: null,
		branch: "blog/b",
		worktreePost: "b",
		head: "x",
		unpushed: 1,
		dirty: false,
		lastPush: null,
		pr: { number: 97, url: "https://github.com/x/pull/97", state: "draft", head: "x" },
		pushing: false,
		pushError: null,
		prError: null,
		buffered: false,
		...extra,
	};
	return { git, badge: badgeState({ git, unsaved: false }), at: ++at };
};
const LINKS: PreflightRow = { id: "links", name: "Links", result: "pass", why: "2 links checked" };
const preflight = (row: Partial<PreflightRow> = {}) => json({ contentHash: "x", rows: [{ ...LINKS, ...row }] });
const saved = (post: string, extra: Partial<PostView> = {}) => ({ sha: "a1b2c3d4", view: viewOf(post, extra), state: studioState() });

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
const announce = (type: string, data: object) =>
	act(async () => {
		for (const stream of Events.open) stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
	});

beforeEach(() => {
	sent = [];
	answers = {
		"/state": () => json(studioState())({ body: null }),
		"/posts/b/thread": json(thread),
		"/posts/b/cards": json({ cards: [], running: false }),
		"/posts/b/preflight": preflight(),
		"/posts/b/preflight?fresh=1": preflight(),
		"/posts/b/publish/progress": json({ rows: [] }),
		"/posts/b/buffer": json(null, 204),
		"/tags": json({ tags: ["ai", "agent tools", "writing"] }),
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (full: string, init?: RequestInit) => {
			const url = full.replace("/__studio", "");
			const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
			if (init?.method) sent.push({ method: init.method, url, body: body as never });
			return (answers[url] ?? answers[url.split("?")[0]!] ?? json({ error: `Not found: ${url}` }, 404))({ signal: init?.signal, body });
		}),
	);
	vi.stubGlobal("EventSource", Events);
	vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 2400, height: 1260, close() {} })));
	URL.createObjectURL = vi.fn(() => "blob:local");
	URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/studio");
});

async function open(post = FULL, extra: Partial<PostView> = {}) {
	answers["/posts/b"] = json(viewOf(post, extra));
	window.history.replaceState(null, "", "/studio?post=b");
	render(<StudioApp />);
	await screen.findByRole("heading", { level: 1 });
	// Until the settings, the tags and the links are there.
	if ((extra.step ?? "finish") === "finish") await waitFor(() => expect(row("Links")).not.toHaveTextContent("checking"));
}
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const row = (name: string) => within(screen.getByRole("complementary", { name: "Preflight" })).getByRole("heading", { name, level: 3 }).closest("li")!;
const move = () => screen.getByRole("button", { name: "Move to Publish →" });
const note = () => document.getElementById("ws-gate")!;
const suggest = (name: string) => screen.getByRole("button", { name: `Suggest with Clio: ${name}` });
const log = () => screen.getByRole("log", { name: "Suggestions and uploads" });
const lastOf = (url: string) => sent.filter((s) => s.url === url).at(-1)!;

describe("the fields", () => {
	it("warns past 160 characters, and shows the excerpt or the description as the blog list does (REQ-61, REQ-63, REQ-64)", async () => {
		await open();
		expect(field("Title")).toHaveValue("A post");
		const list = () => screen.getByText("Blog list, cut off after 2 lines").closest("figure")!;
		expect(list()).toHaveTextContent("1 minA postThe excerpt.");

		type("Description", "x".repeat(160));
		expect(field("Description")).toHaveAccessibleDescription("160 of 160 characters");
		type("Description", "x".repeat(161));
		expect(field("Description")).toHaveAccessibleDescription("161 of 160 characters. Search results will cut it off.");
		expect(row("Description length")).toHaveTextContent("warn");

		type("Excerpt", "y".repeat(161));
		expect(field("Excerpt")).toHaveAccessibleDescription(/The blog list may cut it off\.$/);
		type("Excerpt", "");
		expect(field("Excerpt")).toHaveAccessibleDescription("Empty. The blog list shows the description");
		expect(list()).toHaveTextContent("x".repeat(161));
		type("Title", "Another");
		expect(list()).toHaveTextContent("Another");
	});

	it("has the preflight in the agents' place, and no editor", async () => {
		await open();
		expect(screen.queryByRole("textbox", { name: "post.md" })).toBeNull();
		expect(screen.queryByRole("complementary", { name: /Agents/ })).toBeNull();
	});

	it("saves the fields as typed, and changes nothing else (REQ-11, REQ-32)", async () => {
		await open(BARE);
		type("Description", "New");
		fireEvent.click(screen.getByLabelText("Tags"));
		fireEvent.change(screen.getByRole("combobox"), { target: { value: "ai" } });
		fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
		expect(note()).toHaveTextContent("Saves these fields as 1 commit");
		const file = BARE.replace("draft\n", "draft\ndescription: New\ntags: [ai]\n");
		answers["/posts/b/step"] = json(saved(file, { step: "publish" }));
		fireEvent.click(move());
		await screen.findByRole("button", { name: "Publish" });
		expect(lastOf("/posts/b/step").body).toEqual({ base: `hash of ${BARE}`, files: { "post.md": file }, to: "publish" });
	});

	it("promises no commit with nothing to save", async () => {
		await open();
		expect(note()).toHaveTextContent(/^The step is kept until your next save$/);
		expect(move()).toBeEnabled();
	});

	it("restores unsaved fields, and asks when the disk changed (REQ-16, REQ-31)", async () => {
		const typed = FULL.replace("The description.", "Mine.").replace("heroAlt: A stack", 'heroAlt: ""').replace("[ai]", "[ai, x]");
		await open(FULL, { buffer: { base: `hash of ${FULL}`, files: { "post.md": typed }, savedAt: "x" } });
		expect(field("Description")).toHaveValue("Mine.");
		expect(screen.getByLabelText("Decorative (no alt text)")).toBeChecked();
		expect(screen.getByRole("button", { name: "Remove x" })).toBeInTheDocument();

		const theirs = FULL.replace("The description.", "Theirs.");
		answers["/posts/b"] = json(viewOf(theirs));
		await announce("disk-changed", { slug: "b", contentHash: "other" });
		expect(await screen.findByText(/The files changed outside the studio/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Load theirs" }));
		await waitFor(() => expect(field("Description")).toHaveValue("Theirs."));
	});

	it("says which field the front matter can't take", async () => {
		await open(FULL.replace("description: The description.\nexcerpt: The excerpt.", "description: &d D\nexcerpt: *d"));
		type("Description", "New");
		expect(screen.getByRole("alert")).toHaveTextContent("Can't write description into post.md");
		expect(move()).toBeDisabled();
	});
});

describe("Suggest with Clio (REQ-62)", () => {
	const events = (...all: SuggestEvent[]): Answer => () => new Response(all.map(({ type: t, data }) => `event: ${t}\ndata: ${JSON.stringify(data)}\n\n`).join(""), { status: 200 });
	const setting = { provider: "claude", model: "sonnet", effort: "high" } as const;
	const done = (texts: string[], name: "title" | "description" | "excerpt"): SuggestEvent[] => [
		{ type: "asked", data: {} },
		{ type: "start", data: { setting } },
		{ type: "suggestion", data: { field: name, outcome: "done", reason: "Because.", texts, setting } },
		{ type: "done", data: {} },
	];

	it("names the company and the login, once the settings are there (REQ-54.2)", async () => {
		const slow = held(json(thread));
		answers["/posts/b/thread"] = slow.held;
		await open();
		expect(suggest("title")).toBeDisabled();
		slow.go();
		await waitFor(() => expect(suggest("title")).toBeEnabled());
		for (const name of ["title", "description", "excerpt"]) expect(suggest(name)).toHaveAccessibleDescription("Sends this post to Anthropic with your Claude Code login · claude/sonnet · high");
	});

	it("shows up to 3 titles; Accept fills the field and commits nothing, Dismiss removes it (REQ-62.1)", async () => {
		await open();
		answers["/posts/b/suggest"] = events(...done(["One", "Two", "Three"], "title"));
		type("Description", "Typed");
		fireEvent.click(suggest("title"));
		const box = within(await screen.findByRole("group", { name: "Clio's suggestion for the title" }));
		await box.findByText("Because.");
		expect(lastOf("/posts/b/suggest").body).toMatchObject({ field: "title", files: { "post.md": FULL.replace("The description.", "Typed") } });
		expect(box.getByText("claude/sonnet · high")).toBeInTheDocument();
		fireEvent.click(box.getByRole("button", { name: "Accept: Two" }));
		expect(field("Title")).toHaveValue("Two");
		expect(field("Title")).toHaveFocus();
		expect(screen.queryByRole("group", { name: /Clio's suggestion/ })).toBeNull();

		await waitFor(() => expect(suggest("excerpt")).toBeEnabled());
		answers["/posts/b/suggest"] = events(...done(["An excerpt"], "excerpt"));
		fireEvent.click(suggest("excerpt"));
		await screen.findByRole("button", { name: "Accept: An excerpt" });
		fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		expect(field("Excerpt")).toHaveValue("The excerpt.");
		expect(sent.filter((s) => /save|step/.test(s.url))).toEqual([]);
		expect([...log().children].map((p) => p.textContent)).toEqual(["Clio suggested 3 titles", "Clio suggested an excerpt"]);
	});

	it("says a failure on its field, with Retry, and waits with the step meanwhile", async () => {
		await open();
		const slow = held(events({ type: "asked", data: {} }, { type: "suggestion", data: { field: "description", outcome: "error", reason: "", texts: [], error: "`.studio/agents.json`: broken" } }, { type: "done", data: {} }));
		answers["/posts/b/suggest"] = slow.held;
		answers["/posts/b/stop"] = json({ stopped: true });
		fireEvent.click(suggest("description"));
		const box = await screen.findByRole("group", { name: "Clio's suggestion for the description" });
		expect(move()).toBeDisabled();
		expect(suggest("title")).toBeDisabled();
		fireEvent.click(within(box).getByRole("button", { name: "Stop Clio" }));
		expect(lastOf("/posts/b/stop").body).toEqual({ agent: "clio" });
		slow.go();
		expect(await within(box).findByText(".studio/agents.json")).toBeInTheDocument();
		await waitFor(() => expect(within(box).getByRole("button", { name: "Retry" })).toBeEnabled());
		answers["/posts/b/suggest"] = events(...done(["Better"], "description"));
		fireEvent.click(within(box).getByRole("button", { name: "Retry" }));
		await screen.findByRole("button", { name: "Accept: Better" });
	});
});

describe("Stop on a suggestion", () => {
	it("marks it only while Clio is still asked, and keeps the setting when Stop fails", async () => {
		await open();
		const setting = { provider: "claude", model: "sonnet", effort: "high" } as const;
		let stream!: ReadableStreamDefaultController<Uint8Array>;
		const push = (t: string, data: object) => act(async () => stream.enqueue(new TextEncoder().encode(`event: ${t}\ndata: ${JSON.stringify(data)}\n\n`)));
		answers["/posts/b/suggest"] = () => new Response(new ReadableStream({ start: (c) => void (stream = c) }));
		answers["/posts/b/stop"] = json({ error: "broke" }, 500);
		fireEvent.click(suggest("title"));
		const box = await screen.findByRole("group", { name: "Clio's suggestion for the title" });
		await waitFor(() => expect(stream).toBeDefined());
		await push("start", { setting });
		await within(box).findByText("claude/sonnet · high");
		const stop = () => within(box).getByRole("button", { name: "Stop Clio" });
		fireEvent.click(stop());
		expect(stop()).toBeDisabled();
		await waitFor(() => expect(stop()).toBeEnabled());
		expect(within(box).getByText("claude/sonnet · high")).toBeInTheDocument();

		// Now the suggestion ends first, and Stop fails after it.
		const late = held(json({ error: "broke" }, 500));
		answers["/posts/b/stop"] = late.held;
		fireEvent.click(stop());
		await push("suggestion", { field: "title", outcome: "done", reason: "", texts: ["One"], setting });
		await push("done", {});
		await act(async () => stream.close());
		await screen.findByRole("button", { name: "Accept: One" });
		await act(async () => {
			late.go();
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(screen.getByRole("button", { name: "Accept: One" })).toBeInTheDocument();
		expect(screen.queryByText("Reading the post…")).toBeNull();
	});
});

describe("tags (REQ-65, REQ-65.1, REQ-66, REQ-85)", () => {
	const box = () => screen.getByRole("combobox", { name: "Tags" });
	const key = (k: string) => fireEvent.keyDown(box(), { key: k });
	const options = () => screen.queryAllByRole("option").map((o) => o.textContent);
	const pills = () => [...document.querySelectorAll(".ws-tag")].map((t) => t.textContent);

	it("offers the list's tags and works from the keyboard", async () => {
		await open();
		fireEvent.focus(box());
		expect(options()).toEqual(["agent tools", "writing"]);
		fireEvent.change(box(), { target: { value: "ag" } });
		expect(options()).toEqual(["agent tools", "agnew, not on the list"]);
		key("ArrowDown");
		expect(box()).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1]!.id);
		expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
		key("ArrowDown");
		key("Enter");
		expect(pills()).toEqual(["ai", "agent tools"]);
		fireEvent.change(box(), { target: { value: " Agents " } });
		key("Enter");
		expect(pills()).toEqual(["ai", "agent tools", "agents · new"]);
		expect(row("Every tag on the list")).toHaveTextContent("1 tag isn't on the tag list yet");
		key("Escape");
		expect(box()).toHaveAttribute("aria-expanded", "false");
		key("Enter");
		expect(pills()).toHaveLength(3);
		key("Backspace");
		key("Backspace");
		key("Backspace");
		expect(pills()).toEqual([]);
		expect(row("Tags")).toHaveTextContent("fail");
		key("ArrowUp");
		fireEvent.click(screen.getByRole("option", { name: "writing" }));
		expect(pills()).toEqual(["writing"]);
	});

	it.each([
		[{ tags: null }, "No tag list yet: every tag is new"],
		[{ tags: null, error: "src/data/tags.json has to be a JSON list" }, "src/data/tags.json has to be a JSON list"],
	])("counts every tag as new with %j", async (answer, text) => {
		answers["/tags"] = json(answer);
		await open();
		expect(await screen.findByText(text)).toBeInTheDocument();
		expect(pills()).toEqual(["ai · new"]);
		expect(move()).toBeEnabled();
	});

	it("reads the list again when Adam comes back to the tab, as after /finish-writing (REQ-93)", async () => {
		await open(FULL.replace("[ai]", "[ai, agents]"));
		await waitFor(() => expect(pills()).toEqual(["ai", "agents · new"]));
		answers["/tags"] = json({ tags: ["agents", "ai"] });
		fireEvent.focus(window);
		await waitFor(() => expect(pills()).toEqual(["ai", "agents"]));
		expect(row("Every tag on the list")).toHaveTextContent("All on the list");
	});
});

describe("the hero (REQ-67 to REQ-71)", () => {
	const file = (bytes: number[] | string = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], name = "hero.png") =>
		new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], name, { type: "image/png" });
	const pick = (f: File) => fireEvent.change(screen.getByLabelText("Choose a hero image", { selector: "input" }), { target: { files: [f] } });
	const puts = () => sent.filter((s) => s.url.startsWith("/upload"));

	it("uploads an undersized image with a warning and its crop, then asks for the alt text (REQ-69, REQ-71, REQ-12.3)", async () => {
		vi.mocked(createImageBitmap).mockResolvedValue({ width: 1600, height: 900, close() {} } as never);
		await open(BARE.replace("draft\n", "draft\ndescription: D\ntags: [ai]\n"));
		const slow = held(json({ key: HERO }));
		answers["/upload"] = slow.held;
		pick(file());
		expect(await screen.findByText(/^1600×900: smaller than 2400×1260/)).toBeInTheDocument();
		expect(screen.getByText("How the site crops it").closest("figure")!.querySelector("img")).toHaveAttribute("src", "blob:local");
		expect(move()).toBeDisabled();
		expect(note()).toHaveTextContent("Wait for the upload, or cancel it");
		type("Description", "Still editable");
		slow.go();
		await waitFor(() => expect(field("Alt text")).toHaveFocus());
		expect(puts()[0]!.url).toBe("/upload?slug=b&name=hero.png");
		expect(screen.getByAltText("Hero preview")).toHaveAttribute("src", "blob:local");
		expect(row("Hero alt text")).toHaveTextContent("fail");
		expect(move()).toBeDisabled();
		type("Alt text", "A stack");
		expect(move()).toBeEnabled();
		expect(log()).toHaveTextContent(/^Uploaded hero\.png\. Write its alt text\.$/);
	});

	it("Cancel stops it and leaves the hero and its alt text (REQ-67.2)", async () => {
		await open();
		let stopped = false;
		answers["/upload"] = ({ signal }) => new Promise((_, reject) => signal!.addEventListener("abort", () => ((stopped = true), reject(new DOMException("Aborted", "AbortError")))));
		pick(file());
		await waitFor(() => expect(puts()).toHaveLength(1));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(stopped).toBe(true);
		expect(field("Alt text")).toHaveValue("A stack");
		expect(screen.getByAltText("Hero preview")).toHaveAttribute("src", `https://adamslaker.dev/_emdash/api/media/file/${HERO}`);
		expect(move()).toBeEnabled();
	});

	it("refuses another type, a file that's too large and one that doesn't open, and sends nothing (REQ-68)", async () => {
		await open();
		pick(file("GIF89a"));
		expect(await screen.findByText("Only JPEG, PNG and WebP images work, up to 20 MB", { selector: ".ws-problem" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
		const large = file();
		Object.defineProperty(large, "size", { value: 24 * 1024 * 1024 });
		pick(large);
		expect(await screen.findByText("Too large (24 MB, limit 20 MB)", { selector: ".ws-problem" })).toBeInTheDocument();
		vi.mocked(createImageBitmap).mockRejectedValue(new Error("no"));
		pick(file());
		expect(await screen.findByText(/can't be opened as an image/, { selector: ".ws-problem" })).toBeInTheDocument();
		expect(puts()).toEqual([]);
		fireEvent.click(screen.getByRole("button", { name: "OK" }));
		expect(field("Alt text")).toHaveValue("A stack");
	});

	it("shows why an upload failed, with Retry, and a replaced hero needs its own alt text (REQ-70)", async () => {
		await open();
		answers["/upload"] = json({ error: "Image upload isn't set up: run `npx wrangler login`" }, 503);
		pick(file());
		expect(await screen.findByText("npx wrangler login")).toBeInTheDocument();
		answers["/upload"] = json({ key: HERO.replace("hero", "other") });
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		await waitFor(() => expect(field("Alt text")).toHaveValue(""));
		expect(field("Alt text")).toHaveFocus();
	});

	it("keeps the alt text when the image is the one the post has", async () => {
		await open();
		answers["/upload"] = json({ key: HERO });
		pick(file());
		await waitFor(() => expect(field("Alt text")).toHaveFocus());
		expect(field("Alt text")).toHaveValue("A stack");
	});

	it("uploads a dropped file once, and the browser doesn't open it", async () => {
		await open();
		answers["/upload"] = json({ key: HERO });
		const zone = screen.getByRole("region", { name: "Hero image" });
		// False: the default was prevented.
		expect(fireEvent.dragOver(zone)).toBe(false);
		expect(fireEvent.drop(zone, { dataTransfer: { files: [file()] } })).toBe(false);
		await waitFor(() => expect(field("Alt text")).toHaveFocus());
		expect(puts()).toHaveLength(1);
	});

	it("marks it decorative and back without losing the text, and removes it", async () => {
		await open();
		const box = screen.getByLabelText("Decorative (no alt text)");
		fireEvent.click(box);
		expect(field("Alt text")).toBeDisabled();
		expect(row("Hero alt text")).toHaveTextContent("Marked decorative");
		fireEvent.click(box);
		expect(field("Alt text")).toHaveValue("A stack");
		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		expect(row("Hero alt text")).toHaveTextContent("No hero image");
		answers["/posts/b/save"] = json(saved(FULL));
		fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
		await waitFor(() => expect(lastOf("/posts/b/save").body.files["post.md"]).toBe(FULL.replace(`hero: ${HERO}\nheroAlt: A stack\n`, "")));
	});
});

describe("the preflight (REQ-72, REQ-87, REQ-90)", () => {
	it("follows what's typed, blocks on a fail and not on a warning", async () => {
		await open();
		expect(within(screen.getByRole("complementary", { name: "Preflight" })).getByText("All pass")).toBeInTheDocument();
		type("Excerpt", "");
		expect(row("Excerpt")).toHaveTextContent("Empty, uses the descriptionwarn");
		expect(move()).toBeEnabled();
		type("Title", " ");
		expect(row("Title")).toHaveTextContent("Emptyfail");
		expect(move()).toBeDisabled();
		expect(note()).toHaveTextContent("Preflight has 1 fail: Title");
	});

	it("waits for the links, and shows a check that failed with Retry", async () => {
		const slow = held(json({ error: "It broke" }, 500));
		answers["/posts/b/preflight"] = slow.held;
		answers["/posts/b"] = json(viewOf(FULL));
		window.history.replaceState(null, "", "/studio?post=b");
		render(<StudioApp />);
		await waitFor(() => expect(note()).toHaveTextContent("Checking the links…"));
		expect(move()).toBeDisabled();
		slow.go();
		expect(await screen.findByText("Couldn't check them: It broke")).toBeInTheDocument();
		answers["/posts/b/preflight?fresh=1"] = preflight({ result: "fail", why: "/gone: 404\nhttps://slow.dev: timed out" });
		fireEvent.click(within(row("Links")).getByRole("button", { name: "Retry" }));
		await waitFor(() => expect(row("Links")).toHaveTextContent("/gone: 404https://slow.dev: timed outfail"));
		expect(move()).toBeDisabled();
		answers["/posts/b/preflight?fresh=1"] = preflight({ result: "warn", why: "https://slow.dev: timed out" });
		fireEvent.click(screen.getByRole("button", { name: "Check the links again" }));
		await waitFor(() => expect(move()).toBeEnabled());
	});

	it("checks the links again when the file changed, and ignores an older answer that comes late", async () => {
		await open();
		const old = held(preflight({ result: "fail", why: "/gone: 404" }));
		const change = async (body: string) => {
			const post = FULL.replace("The body.", body);
			answers["/posts/b"] = json(viewOf(post));
			await announce("disk-changed", { slug: "b", contentHash: `hash of ${post}` });
		};
		const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/preflight")).length;
		const before = asked();
		answers["/posts/b/preflight"] = old.held;
		await change("[x](/gone)");
		await waitFor(() => expect(asked()).toBe(before + 1));
		expect(move()).toBeDisabled();
		answers["/posts/b/preflight"] = preflight({ why: "1 link checked" });
		await change("[x](/there)");
		await waitFor(() => expect(row("Links")).toHaveTextContent("1 link checkedpass"));
		await act(async () => {
			old.go();
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(row("Links")).toHaveTextContent("1 link checkedpass");
		expect(move()).toBeEnabled();
	});
});

describe("Publish (REQ-73, REQ-74)", () => {
	const states = (...all: PublishRow["state"][]): PublishRow[] => (["commit", "push", "ready", "checks", "merged"] as const).map((id, i) => ({ id, state: all[i]!, why: `why ${id}` }));
	const shown = () => screen.getAllByRole("listitem").filter((li) => li.classList.contains("ws-publish-row")).map((li) => li.querySelector(".ws-check-word")!.textContent);
	const RUNNING = states("done", "done", "done", "running", "pending");
	const result = (rows: PublishRow[]) => ({ ...saved(FULL, { step: "publish", stage: "published" }), rows });
	const button = () => screen.findByRole("button", { name: "Publish" });

	it("says what it will do, does it, and shows where it is", async () => {
		await open(FULL, { step: "publish" });
		await waitFor(async () => expect(await button()).toBeEnabled());
		expect(screen.getByText(/^Sets/)).toHaveTextContent("Sets stage to published and publishedAt to now, pushes 2 commits and marks PR #97 ready. Auto-merge merges it once checks pass, and Cloudflare deploys.");
		expect(document.querySelectorAll(".ws-button--glow")).toHaveLength(1);
		const slow = held(json(result(RUNNING)));
		answers["/posts/b/publish"] = slow.held;
		fireEvent.click(await button());
		expect(shown()).toEqual(["running", "pending", "pending", "pending", "pending"]);
		slow.go();
		await waitFor(() => expect(shown()).toEqual(["done", "done", "done", "running", "pending"]));
		expect(screen.getByText("You can leave this page. Auto-merge finishes on GitHub.")).toBeInTheDocument();
		expect([...screen.getByRole("log", { name: "Publish updates" }).children].map((p) => p.textContent)).toEqual(["Commit: done", "Push: done", "Mark ready: done"]);
	});

	const PR = { number: 97, url: "https://github.com/x/pull/97", head: "x" };
	it.each<[string, Partial<PostView>, GitState["pr"], string]>([
		["a published post (REQ-73.1)", { stage: "published", frontMatter: { publishedAt: "2026-12-01" } as never }, { ...PR, state: "draft" }, "Keeps publishedAt, sets updatedAt to now, pushes 2 commits and marks PR #97 ready."],
		["a PR that's ready", {}, { ...PR, state: "ready" }, "Sets stage to published and publishedAt to now, pushes 2 commits to PR #97, which is ready already."],
		["no PR", {}, null, "Sets stage to published and publishedAt to now, pushes 2 commits and opens a PR, marked ready."],
		["a merged PR", {}, { ...PR, state: "merged" }, "Sets stage to published and publishedAt to now, pushes 2 commits and opens a PR, marked ready."],
	])("says what it will do with %s", async (_, extra, pr, text) => {
		answers["/state"] = json(studioState({ pr }));
		await open(FULL, { step: "publish", ...extra });
		await button();
		expect(document.querySelector(".ws-publish-plan")).toHaveTextContent(text);
	});

	it("says so when the file changed first, and leaves no row running", async () => {
		await open(FULL, { step: "publish" });
		await waitFor(async () => expect(await button()).toBeEnabled());
		answers["/posts/b/publish"] = json({ error: "The files changed", code: "disk-changed" }, 409);
		answers["/posts/b"] = json(viewOf(FULL.replace("The body.", "Theirs."), { step: "publish" }));
		fireEvent.click(await button());
		expect(await screen.findByText(/^The post changed or was being saved, so it wasn't published/)).toBeInTheDocument();
		expect(document.querySelectorAll(".ws-publish-row")).toHaveLength(0);
		expect(await button()).toBeInTheDocument();
	});

	it("keeps unsaved edits when the commit fails, and Retry sends them again", async () => {
		const typed = FULL.replace("The body.", "Mine.");
		await open(FULL, { step: "publish", buffer: { base: `hash of ${FULL}`, files: { "post.md": typed }, savedAt: "x" } });
		await waitFor(async () => expect(await button()).toBeEnabled());
		const failed = states("failed", "pending", "pending", "pending", "pending");
		answers["/posts/b/publish"] = json({ view: viewOf(FULL, { step: "publish" }), state: studioState(), rows: failed });
		fireEvent.click(await button());
		const retry = await screen.findByRole("button", { name: "Retry Commit" });
		expect(screen.getByText("why commit")).toBeInTheDocument();
		await waitFor(() => expect(retry).toBeEnabled());
		answers["/posts/b/publish"] = json(result(RUNNING));
		fireEvent.click(screen.getByRole("button", { name: "Retry Commit" }));
		await waitFor(() => expect(shown()).toEqual(["done", "done", "done", "running", "pending"]));
		expect(sent.filter((s) => s.url.endsWith("/publish")).map((s) => s.body.files)).toEqual([{ "post.md": typed }, { "post.md": typed }]);
		// Nothing told the server to drop them in between.
		expect(sent.slice(0, sent.findLastIndex((s) => s.url.endsWith("/publish"))).filter((s) => s.url.endsWith("/buffer"))).toEqual([]);
	});

	it("shows the reason on the failed row, and Retry goes on (REQ-74)", async () => {
		const failed = states("done", "done", "failed", "pending", "pending");
		failed[2] = { ...failed[2]!, why: "gh isn't logged in. Run it, then Retry:", fix: "gh auth login" };
		answers["/posts/b/publish/progress"] = json({ rows: failed });
		await open(FULL, { step: "publish", stage: "published" });
		expect(await screen.findByText("gh auth login")).toBeInTheDocument();
		answers["/posts/b/publish"] = json(result(RUNNING));
		fireEvent.click(screen.getByRole("button", { name: "Retry Mark ready" }));
		expect(shown()).toEqual(["done", "done", "running", "pending", "pending"]);
		await waitFor(() => expect(shown()).toEqual(["done", "done", "done", "running", "pending"]));
	});

	it("isn't ready while a row fails, and goes back to Finish", async () => {
		await open(FULL.replace("tags: [ai]\n", ""), { step: "publish" });
		expect(await screen.findByRole("heading", { name: "Not ready to publish" })).toBeInTheDocument();
		expect(screen.getByRole("heading", { name: "Tags" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
		answers["/posts/b/step"] = json(saved(FULL));
		fireEvent.click(screen.getByRole("button", { name: "Back to Finish" }));
		await screen.findByRole("complementary", { name: "Preflight" });
		expect(lastOf("/posts/b/step").body.to).toBe("finish");
	});

	it("shows a refusal with the rows checked again, and nothing published", async () => {
		await open(FULL, { step: "publish" });
		await waitFor(async () => expect(await button()).toBeEnabled());
		answers["/posts/b/publish"] = json({ error: "Preflight has 1 fail: Links", code: "preflight" }, 409);
		answers["/posts/b/preflight?fresh=1"] = preflight({ result: "fail", why: "/gone: 404" });
		fireEvent.click(await button());
		expect(await screen.findByRole("heading", { name: "Not ready to publish" })).toBeInTheDocument();
		expect(screen.getByText("/gone: 404")).toBeInTheDocument();
	});

	it("looks again every 15 seconds, also after a failed check, until it's merged", async () => {
		answers["/posts/b/publish/progress"] = json({ rows: states("done", "done", "done", "failed", "pending") });
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await open(FULL, { step: "publish", stage: "published" });
		await waitFor(() => expect(shown()[3]).toBe("failed"));
		const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/progress")).length;
		const before = asked();
		answers["/posts/b/publish/progress"] = json({ rows: states("done", "done", "done", "done", "done") });
		await act(() => vi.advanceTimersByTimeAsync(15_000));
		expect(shown()).toEqual(Array(5).fill("done"));
		expect(asked()).toBe(before + 1);
		expect(screen.getByText(/^Merged\. Cloudflare is deploying it now\./)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(40_000));
		expect(asked()).toBe(before + 1);
	});

	it("⌘S saves nothing there: a save could push before the publish does", async () => {
		await open(FULL, { step: "publish" });
		await button();
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		expect(sent.filter((s) => s.url.endsWith("/save"))).toEqual([]);
	});
});

it("reads the fixture as the page does", () => expect(postFields({ "post.md": FULL })).toMatchObject({ hero: HERO, heroAlt: "A stack" }));
