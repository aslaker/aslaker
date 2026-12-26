// The page with the browser client mocked: shaping with Clio and the
// Skeptic, the panel's streams, send to one, versions and pins, the hand-off
// and its lock, and sends that fail.
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentId,
  GardenItem,
  Handoff,
  ReplyEvent,
  SessionFile,
  SessionView,
  ShapeResult,
  TurnEnd,
  TurnLine,
} from "../server/types.ts";
import { localDate, shapeGardenFile, shapingNotes } from "../shared/garden.ts";
import { StudioPage } from "./StudioPage";

const api = vi.hoisted(() => ({
  getGarden: vi.fn(),
  getDrafts: vi.fn(),
  getEmDashDrafts: vi.fn(),
  getTarget: vi.fn(),
  getSession: vi.fn(),
  sendTurn: vi.fn(),
  startSession: vi.fn(),
  stopTurn: vi.fn(),
  pinVersion: vi.fn(),
  handOff: vi.fn(),
  retryPr: vi.fn(),
  getProgress: vi.fn(),
  getGardenFile: vi.fn(),
  writeShape: vi.fn(),
  beginDrafting: vi.fn(),
}));
const StudioApiError = vi.hoisted(
  () =>
    class extends Error {
      status: number;
      constructor(status = 0, message = "") {
        super(message);
        this.status = status;
      }
    },
);
vi.mock("./api", () => ({ ...api, StudioApiError }));

const SLUG = "teaching-an-agent-my-voice";
const idea: GardenItem = {
  slug: SLUG,
  stage: "ready",
  status: "drafting",
  title: "Teaching an agent my voice",
  seed: "An agent learns my voice from my edits.",
  point: "Edits teach better than rules.",
  audience: "Developers drafting with AI",
  words: 120,
};
const at = "2026-12-16T10:00:00.000Z";
const V1 = "# Teaching an agent my voice\n\nFirst body.";
const V2 = "# Teaching an agent my voice\n\nSecond body.";
const firstRound: TurnLine[] = [
  { role: "user", text: "Write the first draft.", at, target: "all" },
  { role: "agent", agentId: "drafter", text: V1, at, version: 1, summary: "First draft" },
  { role: "agent", agentId: "clio", text: "Lead with the edit, not the rule.", at },
  { role: "agent", agentId: "editor", text: "LEARNED.md cuts 'game-changer'.", at },
  { role: "agent", agentId: "skeptic", text: "Is this for developers or writers?", at },
];
const secondRound: TurnLine[] = [
  { role: "user", text: "Add an example", at, target: "drafter" },
  { role: "agent", agentId: "drafter", text: V2, at, version: 2, summary: "Added an example" },
];
const handoff: Handoff = {
  postId: "01POSTID",
  slug: SLUG,
  status: "draft",
  at,
  firstDraft: "written",
};
const view = (
  turns: TurnLine[],
  extra: { pinned?: number; handoff?: Handoff } = {},
): SessionView => ({
  session: {
    slug: SLUG,
    source: { garden: SLUG },
    agents: { drafter: { sdkSessionId: "sdk-1" } },
    createdAt: at,
    ...extra,
  },
  turns,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.getGarden.mockResolvedValue([idea]);
  api.getDrafts.mockResolvedValue([]);
  api.getEmDashDrafts.mockResolvedValue([]);
  api.getTarget.mockResolvedValue({ kind: "production", origin: "https://adamslaker.dev" });
  api.sendTurn.mockResolvedValue({ type: "done" });
  api.getProgress.mockResolvedValue({ steps: [] });
});

/** Opens the page on the idea's drafting session. */
async function open(session: SessionView) {
  api.getSession.mockResolvedValue(session);
  render(<StudioPage />);
  return (await screen.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
}

async function send(text: string) {
  const composer = await open(view(firstRound));
  fireEvent.change(composer, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(api.getSession).toHaveBeenCalledTimes(2));
  return composer;
}

const createButton = () => screen.getByRole("button", { name: /Create EmDash draft/ });

describe("StudioPage sending a message", () => {
  it("restores the message and says so when the send never went through", async () => {
    api.sendTurn.mockResolvedValue({
      type: "error",
      message: "A turn or hand-off is already running for this idea",
    });

    const composer = await send("Tighten it up");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The message didn't go through: A turn or hand-off is already running for this idea",
    );
    expect(composer.value).toBe("Tighten it up");
    expect(api.sendTurn).toHaveBeenCalledWith(SLUG, "Tighten it up", "all", expect.any(Object));
  });

  it("shows a saved agent failure on its turn and leaves the composer empty", async () => {
    api.getSession.mockResolvedValueOnce(view(firstRound)).mockResolvedValue(
      view([
        ...firstRound,
        { role: "user", text: "Tighten it up", at, target: "all" },
        { role: "agent", agentId: "drafter", text: "", at, error: "CLI crashed" },
        { role: "agent", agentId: "clio", text: "Tighter.", at },
      ]),
    );
    render(<StudioPage />);
    const composer = (await screen.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "Tighten it up" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText(/failed: CLI crashed/)).toBeInTheDocument();
    expect(screen.queryByText(/didn't go through/)).not.toBeInTheDocument();
    expect(composer.value).toBe("");
  });

  it("sends to the one agent picked in Send to (REQ-21)", async () => {
    const composer = await open(view(firstRound));
    const sendTo = screen.getByRole("combobox", { name: "Send to" });
    expect(within(sendTo).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Whole panel",
      "Drafter",
      "Clio",
      "Editor",
      "Skeptic",
    ]);
    expect(sendTo).toHaveValue("all");

    let finish!: (end: TurnEnd) => void;
    api.sendTurn.mockReturnValue(new Promise<TurnEnd>((r) => (finish = r)));
    fireEvent.change(sendTo, { target: { value: "clio" } });
    fireEvent.change(composer, { target: { value: "Punchier title?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(api.sendTurn).toHaveBeenCalledWith(SLUG, "Punchier title?", "clio", expect.any(Object));
    // The new round shows a reply from Clio only.
    const thread = screen.getByRole("region", { name: "Conversation" });
    expect(within(thread).getByText(/You → Clio/)).toBeInTheDocument();
    expect(within(thread).getAllByText("writing…")).toHaveLength(1);
    await act(async () => finish({ type: "done" }));
  });
});

describe("StudioPage drafting with the panel", () => {
  it("streams each agent's reply into its own turn on Start drafting (REQ-20)", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "ready" }]);
    api.startSession.mockResolvedValue(view([]));
    api.getSession.mockResolvedValue(view(firstRound));
    let handlers!: {
      onDelta: (a: AgentId, t: string) => void;
      onReply: (r: ReplyEvent) => void;
    };
    let finish!: (end: TurnEnd) => void;
    api.sendTurn.mockImplementation((_s, _t, _target, h) => {
      handlers = h;
      return new Promise<TurnEnd>((r) => (finish = r));
    });
    render(<StudioPage />);

    expect(await screen.findByRole("list", { name: "Panel" })).toHaveTextContent(
      /Drafter.*Opus · writes.*Clio.*Sonnet · comments.*Editor.*Skeptic/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Start drafting" }));
    await waitFor(() => expect(api.sendTurn).toHaveBeenCalled());
    expect(api.sendTurn).toHaveBeenCalledWith(SLUG, "Write the first draft.", "all", expect.any(Object));

    act(() => {
      handlers.onDelta("drafter", "# Teaching an agent my voice\n\nStreaming body.\n<!-- chan");
      handlers.onDelta("clio", "Clio is reading.");
      handlers.onDelta("editor", "Editor is reading.");
      handlers.onDelta("skeptic", "Skeptic is reading.");
    });
    const thread = screen.getByRole("region", { name: "Conversation" });
    for (const text of ["Clio is reading.", "Editor is reading.", "Skeptic is reading."]) {
      expect(within(thread).getByText(text)).toBeInTheDocument();
    }
    expect(within(thread).getByText("writing v1…")).toBeInTheDocument();
    // The Drafter streams into the draft pane, without the half-written note.
    expect(screen.getByText("Streaming body.")).toBeInTheDocument();
    expect(screen.queryByText(/<!--/)).not.toBeInTheDocument();

    // The Drafter's line and the three commenters are all still writing.
    expect(within(thread).getAllByText("writing…")).toHaveLength(4);
    act(() => handlers.onReply({ agent: "clio", outcome: "done" }));
    expect(within(thread).getAllByText("writing…")).toHaveLength(3);
    expect(within(thread).getByText("Clio is reading.")).toBeInTheDocument();

    await act(async () => finish({ type: "done" }));
    expect(await screen.findByText("wrote v1 · First draft")).toBeInTheDocument();
    expect(screen.getByText("Lead with the edit, not the rule.")).toBeInTheDocument();
  });

  it("shows version tabs for Drafter replies only, with their summaries, after a reload (REQ-22, REQ-23)", async () => {
    await open(view([...firstRound, ...secondRound]));
    const tabs = screen.getByRole("tablist", { name: "Draft versions" });
    expect(within(tabs).getAllByRole("tab").map((t) => [t.textContent, t.title])).toEqual([
      ["v1", "First draft"],
      ["v2", "Added an example"],
    ]);
    expect(screen.getByText("wrote v1 · First draft")).toBeInTheDocument();
    expect(screen.getByText("wrote v2 · Added an example")).toBeInTheDocument();
    expect(screen.getByText("v2: Added an example")).toBeInTheDocument();

    fireEvent.click(within(tabs).getByRole("tab", { name: "v1" }));
    expect(screen.getByText("v1: First draft")).toBeInTheDocument();
    expect(screen.getByText("First body.")).toBeInTheDocument();
  });

  it("pins a version and marks its tab and thread line, also after a reload (REQ-24)", async () => {
    api.pinVersion.mockResolvedValue(view([...firstRound, ...secondRound], { pinned: 2 }));
    await open(view([...firstRound, ...secondRound]));
    const thread = screen.getByRole("region", { name: "Conversation" });

    fireEvent.click(within(thread).getByRole("button", { name: "Pin v2" }));
    await waitFor(() => expect(api.pinVersion).toHaveBeenCalledWith(SLUG, 2));
    // The thread line, the draft pane's button and the tab all show the pin.
    expect(await within(thread).findByRole("button", { name: "v2 pinned" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pinned" })).toBeDisabled();
    const tabs = screen.getByRole("tablist", { name: "Draft versions" });
    expect(within(within(tabs).getByRole("tab", { name: /v2/ })).getByLabelText("pinned")).toBeInTheDocument();
    expect(createButton()).toHaveTextContent("Create EmDash draft from v2");

    // Re-pin v1 from the draft pane.
    api.pinVersion.mockResolvedValue(view([...firstRound, ...secondRound], { pinned: 1 }));
    fireEvent.click(within(tabs).getByRole("tab", { name: /v1/ }));
    const draft = screen.getByRole("region", { name: "Draft" });
    fireEvent.click(within(draft).getByRole("button", { name: "Pin v1" }));
    await waitFor(() => expect(api.pinVersion).toHaveBeenCalledWith(SLUG, 1));
    expect(await within(thread).findByRole("button", { name: "v1 pinned" })).toBeInTheDocument();
    expect(within(thread).getByRole("button", { name: "Pin v2" })).toBeEnabled();
  });

  it("shows the saved pin after a reload", async () => {
    await open(view([...firstRound, ...secondRound], { pinned: 1 }));
    expect(screen.getByRole("button", { name: "v1 pinned" })).toBeInTheDocument();
    expect(createButton()).toHaveTextContent("Create EmDash draft from v1");
    expect(createButton()).toBeEnabled();
  });

  it("disables Create EmDash draft without a pin, and says why (REQ-26)", async () => {
    await open(view([...firstRound, ...secondRound]));
    expect(createButton()).toBeDisabled();
    expect(screen.getByText("Pin a version first.")).toBeInTheDocument();
  });

  it("disables Create EmDash draft for an idea without a title, and says why", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, title: undefined }]);
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));
    expect(createButton()).toBeDisabled();
    expect(screen.getByText(/needs a title first/)).toBeInTheDocument();
  });
});

describe("StudioPage hand-off", () => {
  it("shows in EmDash, the editor link and a read-only session once handed off (REQ-29, REQ-30)", async () => {
    const pinned = view([...firstRound, ...secondRound], { pinned: 2 });
    api.handOff.mockResolvedValue(view([...firstRound, ...secondRound], { pinned: 2, handoff }));
    await open(pinned);
    expect(screen.queryByText("in EmDash")).not.toBeInTheDocument();
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);

    fireEvent.click(createButton());
    await waitFor(() => expect(api.handOff).toHaveBeenCalledWith(SLUG));

    // The session bar says in EmDash without a reload.
    expect(await screen.findByText("in EmDash")).toBeInTheDocument();
    expect(screen.getByText(`In EmDash as ${SLUG}`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Saved to blog-drafts/${SLUG}\\.md`))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in editor/ })).toHaveAttribute(
      "href",
      "/_emdash/admin/content/posts/01POSTID",
    );
    expect(screen.queryByRole("button", { name: /Create EmDash draft/ })).not.toBeInTheDocument();

    // REQ-29: nothing can be sent or pinned.
    expect(screen.getByRole("textbox", { name: "Message" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Send to" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getAllByText(/The session is a read-only record/).length).toBeGreaterThan(0);
    for (const pin of screen.getAllByRole("button", { name: /Pin|pinned/ })) {
      expect(pin).toBeDisabled();
    }

    // And in the garden list.
    await waitFor(() => expect(api.getGarden).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Ideas" }));
    const row = screen.getByRole("button", { name: /Teaching an agent my voice/ });
    expect(within(row).getByText("in EmDash")).toBeInTheDocument();
  });

  it("opens a handed-off session read-only after a reload, with the kept first draft noted", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    await open(view([...firstRound, ...secondRound], { pinned: 2, handoff: { ...handoff, firstDraft: "kept" } }));

    expect(screen.getByRole("textbox", { name: "Message" })).toBeDisabled();
    expect(screen.getByText(`blog-drafts/${SLUG}.md already existed and was kept.`, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in editor/ })).toHaveAttribute(
      "href",
      "/_emdash/admin/content/posts/01POSTID",
    );
  });

  it("links to the EmDash the hand-off went to, and says when it recovered an existing draft", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    await open(
      view([...firstRound, ...secondRound], {
        pinned: 2,
        handoff: { ...handoff, emdashUrl: "https://adamslaker.dev", recovered: true },
      }),
    );

    expect(screen.getByRole("link", { name: /Open in editor/ })).toHaveAttribute(
      "href",
      "https://adamslaker.dev/_emdash/admin/content/posts/01POSTID",
    );
    expect(screen.getByText(/Recovered the existing EmDash draft\./)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Saved to blog-drafts/${SLUG}\\.md`))).toBeInTheDocument();
  });

  it("links the first-draft PR the hand-off opened", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    const url = "https://github.com/aslaker/adamslaker.dev/pull/99";
    await open(view([...firstRound, ...secondRound], { pinned: 2, handoff: { ...handoff, pr: { url, at } } }));

    expect(screen.getByRole("link", { name: /Opened PR/ })).toHaveAttribute("href", url);
    expect(screen.queryByText(/PR not opened/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry/ })).not.toBeInTheDocument();
  });

  it("says why the PR didn't open and retries it, then links it", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    const failed = { ...handoff, pr: { error: "git push failed: fatal: network down", at } };
    await open(view([...firstRound, ...secondRound], { pinned: 2, handoff: failed }));
    expect(screen.getByText("PR not opened: git push failed: fatal: network down")).toBeInTheDocument();

    let answer!: (v: SessionView) => void;
    api.retryPr.mockReturnValue(new Promise<SessionView>((r) => (answer = r)));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(api.retryPr).toHaveBeenCalledWith(SLUG);
    expect(await screen.findByRole("button", { name: /Retrying/ })).toBeDisabled();

    const url = "https://github.com/aslaker/adamslaker.dev/pull/99";
    await act(async () =>
      answer(view([...firstRound, ...secondRound], { pinned: 2, handoff: { ...handoff, pr: { url, at } } })),
    );
    expect(screen.getByRole("link", { name: /Opened PR/ })).toHaveAttribute("href", url);
    expect(screen.queryByText(/PR not opened/)).not.toBeInTheDocument();
  });

  it("shows why a Retry couldn't run and keeps Retry enabled", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    await open(
      view([...firstRound, ...secondRound], { pinned: 2, handoff: { ...handoff, pr: { error: "nothing to commit", at } } }),
    );
    api.retryPr.mockRejectedValue(new Error("The hand-off or a PR attempt is already running for this idea"));

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/already running/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(screen.getByText("PR not opened: nothing to commit")).toBeInTheDocument();
  });

  it("lists the hand-off's steps while it runs: all waiting but the first before the server answers", async () => {
    api.handOff.mockReturnValue(new Promise(() => {}));
    api.getProgress.mockReturnValue(new Promise(() => {}));
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));

    fireEvent.click(createButton());
    const list = await screen.findByRole("list", { name: "Progress" });
    expect(list).toHaveAttribute("aria-live", "polite");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Check EmDash for this post: in progress",
      "Create the EmDash draft: waiting",
      "Save the first draft and link the idea: waiting",
      "Commit the first draft: waiting",
      "Push the branch: waiting",
      "Open the PR: waiting",
    ]);
    expect(screen.getByRole("button", { name: /Creating…/ })).toBeDisabled();
    expect(screen.queryByText(/Saving the first draft and creating the post/)).not.toBeInTheDocument();
    expect(api.getProgress).toHaveBeenCalledWith(SLUG);
  });

  it("shows each step's state from the server's progress", async () => {
    let answer!: (v: SessionView) => void;
    api.handOff.mockReturnValue(new Promise<SessionView>((r) => (answer = r)));
    api.getProgress.mockResolvedValue({
      steps: [
        { id: "lookup", label: "Check EmDash for this post", state: "done" },
        { id: "create", label: "Create the EmDash draft", state: "skipped" },
        { id: "save", label: "Save the first draft and link the idea", state: "done" },
        { id: "commit", label: "Commit the first draft", state: "done" },
        { id: "push", label: "Push the branch", state: "failed" },
        { id: "pr", label: "Open the PR", state: "pending" },
      ],
    });
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));

    fireEvent.click(createButton());
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Progress" })).toHaveTextContent("Push the branch(failed)"),
    );
    const items = within(screen.getByRole("list", { name: "Progress" }))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items).toEqual([
      "Check EmDash for this post: done",
      "Create the EmDash draft(skipped)",
      "Save the first draft and link the idea: done",
      "Commit the first draft: done",
      "Push the branch(failed)",
      "Open the PR: waiting",
    ]);

    await act(async () => answer(view([...firstRound, ...secondRound], { pinned: 2, handoff })));
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument();
  });

  it("lists commit, push and PR while a PR retry runs", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    await open(
      view([...firstRound, ...secondRound], { pinned: 2, handoff: { ...handoff, pr: { error: "nothing to commit", at } } }),
    );
    api.retryPr.mockReturnValue(new Promise(() => {}));
    api.getProgress.mockResolvedValue({
      steps: [
        { id: "commit", label: "Commit the first draft", state: "done" },
        { id: "push", label: "Push the branch", state: "running" },
        { id: "pr", label: "Open the PR", state: "pending" },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Progress" }))
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual(["Commit the first draft: done", "Push the branch: in progress", "Open the PR: waiting"]),
    );
    expect(screen.getByRole("button", { name: /Retrying…/ })).toBeDisabled();
  });

  it("keeps a relative editor link and no recovery note for a hand-off without them", async () => {
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);
    await open(view([...firstRound, ...secondRound], { pinned: 2, handoff }));

    expect(screen.getByRole("link", { name: /Open in editor/ })).toHaveAttribute(
      "href",
      "/_emdash/admin/content/posts/01POSTID",
    );
    expect(screen.queryByText(/Recovered the existing EmDash draft/)).not.toBeInTheDocument();
    // A hand-off from before the studio opened PRs shows no PR line.
    expect(screen.queryByRole("link", { name: /Opened PR/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/PR not opened/)).not.toBeInTheDocument();
  });

  it("shows the server's reason beside the button and keeps it enabled when the hand-off fails (REQ-31)", async () => {
    api.handOff.mockRejectedValue(new Error("EmDash didn't create the draft: [UNAUTHORIZED] Invalid token"));
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));

    fireEvent.click(createButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "EmDash didn't create the draft: [UNAUTHORIZED] Invalid token",
    );
    expect(createButton()).toBeEnabled();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeEnabled();
  });

  it("says which title EmDash gets beside Create EmDash draft", async () => {
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));
    expect(
      screen.getByText(
        "Creates “Teaching an agent my voice” in EmDash, saves the first draft, links the idea.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/isn't used/)).not.toBeInTheDocument();
  });

  it("says when the pinned version's heading differs from the title and won't be used", async () => {
    const renamed: TurnLine[] = [
      { role: "user", text: "New heading", at, target: "drafter" },
      {
        role: "agent",
        agentId: "drafter",
        text: "# My voice, by edit\n\nThird body.",
        at,
        version: 3,
        summary: "New heading",
      },
    ];
    await open(view([...firstRound, ...secondRound, ...renamed], { pinned: 3 }));
    expect(
      screen.getByText(
        "Creates “Teaching an agent my voice” in EmDash, saves the first draft, links the idea. The draft's heading “My voice, by edit” isn't used.",
      ),
    ).toBeInTheDocument();
  });

  it("disables every Pin while the hand-off runs", async () => {
    let finish!: (v: SessionView) => void;
    api.handOff.mockReturnValue(new Promise<SessionView>((r) => (finish = r)));
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));
    const thread = screen.getByRole("region", { name: "Conversation" });
    const draft = screen.getByRole("region", { name: "Draft" });
    fireEvent.click(within(draft).getByRole("tab", { name: /v1/ }));
    expect(within(thread).getByRole("button", { name: "Pin v1" })).toBeEnabled();
    expect(within(draft).getByRole("button", { name: "Pin v1" })).toBeEnabled();

    fireEvent.click(createButton());
    expect(await screen.findByRole("list", { name: "Progress" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
    expect(within(thread).getByRole("button", { name: "Pin v1" })).toBeDisabled();
    expect(within(draft).getByRole("button", { name: "Pin v1" })).toBeDisabled();

    await act(async () => finish(view([...firstRound, ...secondRound], { pinned: 2, handoff })));
  });

  it("reloads after a failed hand-off, so a session another tab handed off shows read-only", async () => {
    api.handOff.mockRejectedValue(
      new Error("This idea is in EmDash. The session is a read-only record."),
    );
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));
    api.getSession.mockResolvedValue(view([...firstRound, ...secondRound], { pinned: 2, handoff }));
    api.getGarden.mockResolvedValue([{ ...idea, status: "in EmDash" }]);

    fireEvent.click(createButton());

    expect(await screen.findByText(`In EmDash as ${SLUG}`)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Create EmDash draft/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("in EmDash")).toBeInTheDocument());
    expect(api.getGarden).toHaveBeenCalledTimes(2);
  });

  it("names EMDASH_TOKEN and .dev.vars when the token is missing (REQ-31)", async () => {
    api.handOff.mockRejectedValue(new Error("Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)"));
    await open(view([...firstRound, ...secondRound], { pinned: 2 }));

    fireEvent.click(createButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)",
    );
    expect(createButton()).toBeEnabled();
  });
});

// Shaping: a seed with no title, point or audience.
const SEED_SLUG = "two-way-doors-in-practice";
const seedIdea: GardenItem = {
  slug: SEED_SLUG,
  stage: "seed",
  status: "seed",
  seed: "Auto-merge whatever is low risk and easy to roll back.",
  words: 20,
};
const SEED_FILE =
  "---\nstage: seed\nplanted: 2026-12-10\ntended: 2026-12-11\ntitle:\npoint:\naudience:\npost:\n---\n\n## Seed\n\nAuto-merge whatever is low risk and easy to roll back.\n\n## Notes\n\n";
const TITLE = "Who gets hurt if this merges?";
const POINT = "Decide what an agent may merge by who gets hurt.";
const AUDIENCE = "Engineering leads";
const shapingRound1: TurnLine[] = [
  { role: "user", text: "Help me shape this idea.", at, target: "all", shaping: true },
  { role: "agent", agentId: "clio", text: "What's the hook?", at, shaping: true, proposal: { title: TITLE } },
  {
    role: "agent",
    agentId: "skeptic",
    text: "Who is it for?",
    at,
    shaping: true,
    proposal: { point: POINT, audience: AUDIENCE },
  },
];
const shapingView = (
  turns: TurnLine[],
  extra: Partial<SessionFile> = {},
): SessionView => ({
  session: {
    slug: SEED_SLUG,
    source: { garden: SEED_SLUG },
    agents: {},
    createdAt: at,
    phase: "shaping",
    ...extra,
  },
  turns,
});
const field = (f: "title" | "point" | "audience") =>
  screen.getByPlaceholderText(`No ${f} yet`) as HTMLTextAreaElement;
const writeButton = () =>
  screen.getByRole("button", { name: /Write to garden file|Save progress|Writing…/ });

/** Opens the page on the seed's shaping session, as after a reload. */
async function openShaping(view: SessionView, file = SEED_FILE) {
  api.getGarden.mockResolvedValue([{ ...seedIdea, shaping: true }]);
  api.getSession.mockResolvedValue(view);
  api.getGardenFile.mockResolvedValue(file);
  render(<StudioPage />);
  await screen.findByRole("region", { name: "Proposal" });
}

describe("StudioPage shaping an idea", () => {
  it("shows the Shape step, the shapers and Start shaping for an idea missing fields, and no Start drafting (REQ-12)", async () => {
    api.getGarden.mockResolvedValue([seedIdea]);
    render(<StudioPage />);

    const start = await screen.findByRole("button", { name: "Start shaping" });
    expect(
      screen.getByText(
        "This idea is missing a title, point and audience. Shape it with Clio and the Skeptic before drafting.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Shapers" })).toHaveTextContent(
      /Clio\s*Sonnet · title\s*Skeptic\s*Sonnet · point and audience/,
    );
    expect(start.parentElement).toHaveTextContent(
      "Sends this idea and your voice files to Anthropic.",
    );
    expect(screen.getByText("Shape").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.queryByRole("button", { name: "Start drafting" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Panel" })).not.toBeInTheDocument();
    // INV-6: opening the Shape step sends nothing.
    expect(api.startSession).not.toHaveBeenCalled();
    expect(api.sendTurn).not.toHaveBeenCalled();
  });

  it("names only the missing fields, and offers Start drafting for a complete idea with no session (REQ-12)", async () => {
    api.getGarden.mockResolvedValue([{ ...seedIdea, title: "Has a title" }]);
    const { unmount } = render(<StudioPage />);
    expect(
      await screen.findByText(
        "This idea is missing a point and audience. Shape it with Clio and the Skeptic before drafting.",
      ),
    ).toBeInTheDocument();
    unmount();

    api.getGarden.mockResolvedValue([{ ...idea, status: "ready" }]);
    render(<StudioPage />);
    expect(await screen.findByRole("button", { name: "Start drafting" })).toBeInTheDocument();
    expect(screen.getByText("Draft").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.queryByRole("button", { name: "Start shaping" })).not.toBeInTheDocument();
  });

  it("streams Clio and the Skeptic on Start shaping, then fills and marks the card (REQ-13, REQ-14, REQ-15)", async () => {
    api.getGarden.mockResolvedValue([seedIdea]);
    api.startSession.mockResolvedValue(shapingView([]));
    api.getGardenFile.mockResolvedValue(SEED_FILE);
    api.getSession.mockResolvedValue(shapingView(shapingRound1));
    let handlers!: {
      onDelta: (a: AgentId, t: string) => void;
      onReply: (r: ReplyEvent) => void;
    };
    let finish!: (end: TurnEnd) => void;
    api.sendTurn.mockImplementation((_s, _t, _target, h) => {
      handlers = h;
      return new Promise<TurnEnd>((r) => (finish = r));
    });
    render(<StudioPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Start shaping" }));
    await waitFor(() => expect(api.sendTurn).toHaveBeenCalled());
    expect(api.startSession).toHaveBeenCalledWith(SEED_SLUG, "shaping");
    expect(api.sendTurn).toHaveBeenCalledWith(
      SEED_SLUG,
      "Help me shape this idea.",
      "all",
      expect.any(Object),
      { card: { title: "", point: "", audience: "" } },
    );

    const thread = screen.getByRole("region", { name: "Conversation" });
    expect(within(thread).getAllByText("writing…")).toHaveLength(2);
    act(() => {
      handlers.onDelta("clio", "What's the hook?\n<proposal>{\"title\": \"Who");
      handlers.onDelta("skeptic", "Who is it for?");
    });
    expect(within(thread).getByText("What's the hook?")).toBeInTheDocument();
    expect(within(thread).getByText("Who is it for?")).toBeInTheDocument();
    expect(screen.queryByText(/<proposal/)).not.toBeInTheDocument();
    expect(within(thread).getByText(/You → Clio and the Skeptic/)).toBeInTheDocument();

    await act(async () => finish({ type: "done" }));
    await waitFor(() => expect(field("title").value).toBe(TITLE));
    expect(field("point").value).toBe(POINT);
    expect(field("audience").value).toBe(AUDIENCE);
    expect(screen.getAllByText("updated")).toHaveLength(3);
    expect(within(thread).getByText("proposed the title")).toBeInTheDocument();
    expect(within(thread).getByText("proposed the point and audience")).toBeInTheDocument();
    // Not ready until the file has all three.
    expect(screen.queryByRole("button", { name: "Start drafting" })).not.toBeInTheDocument();
  });

  it("shows a reply without a proposal as text and leaves the card as it was (REQ-14)", async () => {
    await openShaping(
      shapingView([
        ...shapingRound1,
        { role: "user", text: "Narrower?", at, target: "skeptic", shaping: true },
        { role: "agent", agentId: "skeptic", text: "Leads is narrow enough.", at, shaping: true },
      ]),
    );

    expect(screen.getByText("Leads is narrow enough.")).toBeInTheDocument();
    expect(screen.getByText("no proposal")).toBeInTheDocument();
    expect(field("point").value).toBe(POINT);
    expect(screen.queryByText("updated")).not.toBeInTheDocument();
  });

  it("marks Adam's typing and keeps it until an agent changes that field (REQ-15, INV-6)", async () => {
    await openShaping(shapingView(shapingRound1));
    expect(screen.getByText("Sends your message, the idea and the card to Anthropic.")).toBeInTheDocument();

    fireEvent.change(field("title"), { target: { value: "Mine" } });
    expect(field("title").value).toBe("Mine");
    expect(screen.getByText("edited by you")).toBeInTheDocument();
    expect(screen.getAllByText("updated")).toHaveLength(2);
    expect(api.sendTurn).not.toHaveBeenCalled();

    // A round to the Skeptic changes the point; Adam's title stays.
    const round2: TurnLine[] = [
      { role: "user", text: "Sharper point", at, target: "skeptic", shaping: true },
      { role: "agent", agentId: "skeptic", text: "Sharper.", at, shaping: true, proposal: { point: "Sharper point.", audience: AUDIENCE } },
    ];
    api.getSession.mockResolvedValue(shapingView([...shapingRound1, ...round2]));
    fireEvent.change(screen.getByRole("combobox", { name: "Send to" }), { target: { value: "skeptic" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Sharper point" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(api.sendTurn).toHaveBeenCalledWith(SEED_SLUG, "Sharper point", "skeptic", expect.any(Object), {
      card: { title: "Mine", point: POINT, audience: AUDIENCE },
    });
    await waitFor(() => expect(field("point").value).toBe("Sharper point."));
    expect(field("title").value).toBe("Mine");
    expect(screen.getByText("edited by you")).toBeInTheDocument();
    expect(screen.getAllByText("updated")).toHaveLength(1);

    // Clio changes the title: hers replaces Adam's.
    const round3: TurnLine[] = [
      { role: "user", text: "Another title", at, target: "clio", shaping: true },
      { role: "agent", agentId: "clio", text: "Try this.", at, shaping: true, proposal: { title: "Hers" } },
    ];
    api.getSession.mockResolvedValue(shapingView([...shapingRound1, ...round2, ...round3]));
    fireEvent.change(screen.getByRole("combobox", { name: "Send to" }), { target: { value: "clio" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Another title" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(field("title").value).toBe("Hers"));
    expect(screen.queryByText("edited by you")).not.toBeInTheDocument();
    expect(screen.getAllByText("updated")).toHaveLength(1);
  });

  it("previews the front matter and the notes exactly as the write makes them (REQ-16, REQ-19)", async () => {
    await openShaping(shapingView(shapingRound1));
    const card = { title: TITLE, point: POINT, audience: AUDIENCE };
    const expected = shapeGardenFile(SEED_FILE, card, {
      notes: shapingNotes(shapingRound1, 0),
      today: localDate(),
    });

    const preview = screen.getByRole("group", { name: "Preview" });
    const [front, appended] = preview.querySelectorAll("pre");
    expect(front!.textContent).toBe(expected.front);
    expect(within(preview).getByText("The rest of the file stays as it is.")).toBeInTheDocument();
    expect(appended!.textContent).toBe(expected.appended);
    expect(appended!.textContent).toContain('- Clio proposed the title "Who gets hurt if this merges?".');

    const notes = screen.getByRole("checkbox", { name: /Add the conversation as shaping notes \(3\)/ });
    fireEvent.click(notes);
    expect(preview.querySelectorAll("pre")).toHaveLength(1);

    // Typing shows in the preview at once.
    fireEvent.change(field("title"), { target: { value: "Agents: who merges?" } });
    expect(preview.querySelector("pre")!.textContent).toContain('title: "Agents: who merges?"');
  });

  it("reads Save progress while a field is empty and Write to garden file when all are filled (REQ-17, REQ-18)", async () => {
    await openShaping(shapingView(shapingRound1));
    expect(writeButton()).toHaveTextContent("Write to garden file");
    expect(screen.getByText("Sets the idea to ready.")).toBeInTheDocument();

    fireEvent.change(field("point"), { target: { value: "  " } });
    expect(writeButton()).toHaveTextContent("Save progress");
    fireEvent.change(field("point"), { target: { value: "Back." } });
    expect(writeButton()).toHaveTextContent("Write to garden file");
  });

  it("writes the card, shows ready and Start drafting, which runs the panel on the same session (REQ-17)", async () => {
    await openShaping(shapingView(shapingRound1));
    fireEvent.change(field("title"), { target: { value: "Mine" } });
    const card = { title: "Mine", point: POINT, audience: AUDIENCE };
    const expected = shapeGardenFile(SEED_FILE, card, {
      notes: shapingNotes(shapingRound1, 0),
      today: localDate(),
    });
    const result: ShapeResult = {
      view: shapingView(shapingRound1, { shaped: { through: 3, at } }),
      item: { ...seedIdea, stage: "ready", status: "ready", ...card, shaping: true },
      text: expected.text,
    };
    api.writeShape.mockResolvedValue(result);

    fireEvent.click(writeButton());
    await waitFor(() =>
      expect(api.writeShape).toHaveBeenCalledWith(SEED_SLUG, { ...card, notes: true, preview: expected.text }),
    );
    expect(await screen.findByText("The idea is ready: it has a title, point and audience.")).toBeInTheDocument();
    expect(screen.getByText("ready")).toBeInTheDocument();
    expect(screen.queryByText("edited by you")).not.toBeInTheDocument();
    expect(screen.queryByText("updated")).not.toBeInTheDocument();
    expect(field("title").value).toBe("Mine");
    expect(screen.getByRole("checkbox", { name: /shaping notes \(0\)/ })).toBeInTheDocument();
    // INV-6: previewing and writing send nothing to the agents.
    expect(api.sendTurn).not.toHaveBeenCalled();

    const drafting = (turns: TurnLine[]): SessionView => ({
      ...shapingView(turns, { phase: "drafting", shaped: { through: 3, at } }),
    });
    api.beginDrafting.mockResolvedValue(drafting(shapingRound1));
    api.getSession.mockResolvedValue(drafting([...shapingRound1, ...firstRound]));
    api.getGarden.mockResolvedValue([{ ...result.item, status: "drafting", shaping: undefined }]);
    const start = screen.getByRole("button", { name: "Start drafting" });
    expect(start.parentElement).toHaveTextContent("Sends this idea and your voice files to Anthropic.");
    fireEvent.click(start);

    await waitFor(() => expect(api.sendTurn).toHaveBeenCalled());
    expect(api.beginDrafting).toHaveBeenCalledWith(SEED_SLUG);
    expect(api.sendTurn).toHaveBeenCalledWith(SEED_SLUG, "Write the first draft.", "all", expect.any(Object));
    expect(await screen.findByText("wrote v1 · First draft")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Draft" })).toBeInTheDocument();
    expect(screen.queryByText("What's the hook?")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("drafting")).toBeInTheDocument());
  });

  it("shows a failed write's reason by the button and reloads the file and the session (REQ-16)", async () => {
    await openShaping(shapingView(shapingRound1));
    api.writeShape.mockRejectedValue(
      new Error(`digital-garden/${SEED_SLUG}.md changed since the preview. Check it again.`),
    );
    const edited = SEED_FILE.replace("## Notes\n", "## Notes\n\nAdded by hand.\n");
    api.getGardenFile.mockResolvedValue(edited);

    fireEvent.click(writeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `digital-garden/${SEED_SLUG}.md changed since the preview. Check it again.`,
    );
    await waitFor(() => expect(api.getGardenFile).toHaveBeenCalledTimes(2));
    expect(api.getSession).toHaveBeenCalledTimes(2);
    expect(writeButton()).toBeEnabled();
  });

  it("disables the write while Clio and the Skeptic reply", async () => {
    await openShaping(shapingView(shapingRound1));
    let finish!: (end: TurnEnd) => void;
    api.sendTurn.mockReturnValue(new Promise<TurnEnd>((r) => (finish = r)));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "More?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(writeButton()).toBeDisabled();
    expect(screen.getByText("Wait for Clio and the Skeptic to finish.")).toBeInTheDocument();
    await act(async () => finish({ type: "done" }));
    await waitFor(() => expect(writeButton()).toBeEnabled());
  });

  it("reopens a shaping session after a reload with its rounds and the card from the file and later proposals (REQ-12, REQ-06)", async () => {
    const written = SEED_FILE.replace("title:\n", "title: Mine\n")
      .replace("point:\n", `point: ${POINT}\n`)
      .replace("audience:\n", `audience: ${AUDIENCE}\n`);
    const round2: TurnLine[] = [
      { role: "user", text: "Narrower audience", at, target: "skeptic", shaping: true },
      { role: "agent", agentId: "skeptic", text: "Leads of small teams.", at, shaping: true, proposal: { point: POINT, audience: "Leads of small teams" } },
    ];
    await openShaping(shapingView([...shapingRound1, ...round2], { shaped: { through: 3, at } }), written);

    expect(api.getGardenFile).toHaveBeenCalledWith(SEED_SLUG);
    expect(screen.getByText("2 rounds")).toBeInTheDocument();
    expect(field("title").value).toBe("Mine");
    expect(field("audience").value).toBe("Leads of small teams");
    expect(screen.getAllByText("updated")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: /shaping notes \(2\)/ })).toBeInTheDocument();
    expect(screen.getByText("Shape").closest("li")).toHaveAttribute("aria-current", "step");

    fireEvent.click(screen.getByRole("button", { name: "Ideas" }));
    expect(screen.getByRole("button", { name: /Two way doors in practice/ })).toHaveTextContent("shaping…");
  });
});

describe("StudioPage EmDash target", () => {
  const label = async () => (await screen.findByTestId("emdash-target")).textContent;

  it.each([
    [{ kind: "production", origin: "https://adamslaker.dev" }, "EmDash: production (adamslaker.dev)"],
    [{ kind: "local", origin: "http://localhost:4321" }, "EmDash: local"],
    [{ kind: "production", problem: "No EmDash is set up. … npm run dev:local …" }, "EmDash: not set up"],
    [
      { kind: "production", origin: "https://adamslaker.dev", problem: "Add EMDASH_TOKEN to .dev.vars" },
      "EmDash: production (adamslaker.dev), not set up",
    ],
    [{ problem: "WRITING_STUDIO_TARGET has to be \"local\"" }, "EmDash: not set up"],
  ])("shows the target %j in the session bar", async (target, text) => {
    api.getTarget.mockResolvedValue(target);
    await open(view(firstRound));
    await waitFor(async () => expect(await label()).toBe(text));
  });

  it("reads the target again when the window regains focus", async () => {
    await open(view(firstRound));
    await waitFor(async () => expect(await label()).toBe("EmDash: production (adamslaker.dev)"));
    api.getTarget.mockResolvedValue({ kind: "local", origin: "http://localhost:4321" });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(async () => expect(await label()).toBe("EmDash: local"));
    expect(api.getEmDashDrafts).toHaveBeenCalledTimes(2);
  });

  it("shows the target and why it isn't set up on the list page too", async () => {
    api.getGarden.mockResolvedValue([]);
    api.getTarget.mockResolvedValue({ kind: "production", problem: "No EmDash is set up. Run npm run dev:local." });
    render(<StudioPage />);
    await waitFor(async () => expect(await label()).toBe("EmDash: not set up"));
    expect(screen.getByRole("status")).toHaveTextContent("No EmDash is set up. Run npm run dev:local.");
  });

  /** Opens the idea list's Drafts tab from a session. */
  async function draftsTab() {
    await open(view(firstRound));
    fireEvent.click(screen.getByRole("button", { name: "Ideas" }));
    fireEvent.click(await screen.findByRole("tab", { name: /Drafts/ }));
  }

  it("lists the target's drafts, each linking to its editor", async () => {
    api.getEmDashDrafts.mockResolvedValue([
      {
        key: "emdash:01DRAFT",
        title: "Why I moved the blog to EmDash",
        where: "emdash",
        date: "2026-12-14",
        href: "https://adamslaker.dev/_emdash/admin/content/posts/01DRAFT",
      },
    ]);
    await draftsTab();
    const row = (await screen.findByText("Why I moved the blog to EmDash")).closest("li")!;
    expect(within(row).getByRole("link", { name: /Open in editor/ })).toHaveAttribute(
      "href",
      "https://adamslaker.dev/_emdash/admin/content/posts/01DRAFT",
    );
    expect(within(row).getByText("updated 2026-12-14")).toBeInTheDocument();
  });

  it("shows the studio's reason when the drafts don't load, and the rest of the page works", async () => {
    api.getEmDashDrafts.mockRejectedValue(
      new StudioApiError(502, "Couldn't load drafts from https://adamslaker.dev: EmDash answered 401"),
    );
    await draftsTab();
    expect(
      await screen.findByText("Couldn't load drafts from https://adamslaker.dev: EmDash answered 401"),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeInTheDocument();
  });
});
