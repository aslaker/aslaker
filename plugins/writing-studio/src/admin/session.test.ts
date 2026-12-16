// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { GardenItem, SessionFile, TurnLine } from "../server/types.ts";
import { draftingSession } from "./session";

const item: GardenItem = {
  slug: "two-way-doors-in-practice",
  stage: "seed",
  status: "drafting",
  seed: "Auto-merge whatever is low risk.",
  words: 10,
};

const at = "2026-12-16T10:00:00.000Z";
const user = (text: string, target?: "all" | "clio"): TurnLine => ({
  role: "user",
  text,
  at,
  ...(target ? { target } : {}),
});
const agent = (
  text: string,
  end: Partial<Extract<TurnLine, { role: "agent" }>> = {},
): TurnLine => ({ role: "agent", agentId: "drafter", text, at, ...end });
const file = (extra: Partial<SessionFile> = {}): SessionFile => ({
  slug: item.slug,
  source: { garden: item.slug },
  agents: { drafter: { sdkSessionId: "sdk-1" } },
  createdAt: at,
  ...extra,
});

describe("draftingSession", () => {
  it("turns finished replies into versions and keeps stopped and failed ones in the thread only (story 1 sessions)", () => {
    const session = draftingSession(item, {
      session: file(),
      turns: [
        user("Write the first draft."),
        agent("# First"),
        user("Lead with the hook"),
        agent("# Half", { stopped: true }),
        user("Try again"),
        agent("", { error: "API overloaded" }),
        user("Once more"),
        agent("# First\n\n# Last"),
      ],
    });

    expect(session.phase).toBe("drafting");
    expect(session.versions).toEqual({ 1: "# First", 2: "# First\n\n# Last" });
    expect(session.version).toBe(2);
    expect(session.draft).toBe("# First\n\n# Last");
    expect(session.pinned).toBeNull();
    expect(session.rounds).toHaveLength(4);
    expect(session.rounds.map((r) => r.user)).toEqual([
      { text: "Write the first draft.", target: "drafter" },
      { text: "Lead with the hook", target: "drafter" },
      { text: "Try again", target: "drafter" },
      { text: "Once more", target: "drafter" },
    ]);

    const [first, stopped, failed, last] = session.rounds.map((r) => r.replies);
    // A version without a saved summary: v1 is the first draft, later ones count paragraphs.
    expect(first).toEqual([
      { agentId: "drafter", text: "# First", version: 1, summary: "First draft" },
    ]);
    expect(stopped).toEqual([{ agentId: "drafter", text: "# Half", stopped: true }]);
    expect(failed).toEqual([{ agentId: "drafter", text: "", error: "API overloaded" }]);
    expect(last).toEqual([
      {
        agentId: "drafter",
        text: "# First\n\n# Last",
        version: 2,
        summary: "Changed 1 of 2 paragraphs",
      },
    ]);
  });

  it("builds panel rounds in panel order, with saved summaries and the pin", () => {
    const session = draftingSession(item, {
      session: file({ pinned: 1 }),
      turns: [
        user("Write the first draft.", "all"),
        { role: "agent", agentId: "skeptic", text: "Who is it for?", at },
        { role: "agent", agentId: "clio", text: "Lead with the bug.", at },
        agent("# One", { version: 1, summary: "First draft" }),
        { role: "agent", agentId: "editor", text: "LEARNED.md says no.", at },
        user("Better title?", "clio"),
        { role: "agent", agentId: "clio", text: "Try this.", at },
      ],
    });

    expect(session.rounds.map((r) => r.user)).toEqual([
      { text: "Write the first draft.", target: "all" },
      { text: "Better title?", target: "clio" },
    ]);
    expect(session.rounds[0]!.replies.map((r) => r.agentId)).toEqual([
      "drafter",
      "clio",
      "editor",
      "skeptic",
    ]);
    // REQ-22: only the Drafter's reply is a version.
    expect(session.rounds[0]!.replies.filter((r) => r.version !== undefined)).toEqual([
      { agentId: "drafter", text: "# One", version: 1, summary: "First draft" },
    ]);
    expect(session.rounds[1]!.replies).toEqual([{ agentId: "clio", text: "Try this." }]);
    expect(session.versions).toEqual({ 1: "# One" });
    expect(session.pinned).toBe(1);
    expect(session.phase).toBe("drafting");
    expect(session.handoff).toBeUndefined();
  });

  it("is handed off, with its record, when session.json has a hand-off", () => {
    const handoff = {
      postId: "01POST",
      slug: "two-way-doors",
      at,
      firstDraft: "written" as const,
    };
    const session = draftingSession(item, {
      session: file({ pinned: 1, handoff }),
      turns: [user("Write the first draft."), agent("# One")],
    });
    expect(session.phase).toBe("handedOff");
    expect(session.handoff).toEqual(handoff);
    expect(session.pinned).toBe(1);
  });
});
