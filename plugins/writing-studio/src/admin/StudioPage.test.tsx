// The page with the browser client mocked: the panel's streams, send to one,
// versions and pins, the hand-off and its lock, and sends that fail.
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
  SessionView,
  TurnEnd,
  TurnLine,
} from "../server/types.ts";
import { StudioPage } from "./StudioPage";

const api = vi.hoisted(() => ({
  getGarden: vi.fn(),
  getDrafts: vi.fn(),
  getEmDashDrafts: vi.fn(),
  getSession: vi.fn(),
  sendTurn: vi.fn(),
  startSession: vi.fn(),
  stopTurn: vi.fn(),
  pinVersion: vi.fn(),
  handOff: vi.fn(),
}));
vi.mock("./api", () => ({
  ...api,
  StudioApiError: class extends Error {
    status = 0;
  },
}));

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
  api.sendTurn.mockResolvedValue({ type: "done" });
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
    expect(await screen.findByText("Saving the first draft and creating the post…")).toBeInTheDocument();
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
