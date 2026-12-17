// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { GardenItem, SessionFile, TurnLine } from "../server/types.ts";
import { draftingSession, shapingSession } from "./session";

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

describe("draftingSession after shaping", () => {
  it("leaves out shaping lines: no shaping rounds, versions from v1", () => {
    const session = draftingSession(item, {
      session: file({ phase: "drafting", agents: {} }),
      turns: [
        { role: "user", text: "Help me shape this idea.", at, target: "all", shaping: true },
        { role: "agent", agentId: "clio", text: "Title?", at, shaping: true, proposal: { title: "T" } },
        user("Write the first draft.", "all"),
        agent("# One", { version: 1, summary: "First draft" }),
        { role: "agent", agentId: "clio", text: "Lead with the bug.", at },
      ],
    });
    expect(session.phase).toBe("drafting");
    expect(session.rounds).toHaveLength(1);
    expect(session.rounds[0]!.user).toEqual({ text: "Write the first draft.", target: "all" });
    expect(session.rounds[0]!.replies.map((r) => [r.agentId, r.text])).toEqual([
      ["drafter", "# One"],
      ["clio", "Lead with the bug."],
    ]);
    expect(session.versions).toEqual({ 1: "# One" });
  });
});

describe("shapingSession", () => {
  const seed = "---\nstage: seed\ntitle:\npoint: From the file\naudience:\n---\n\n## Seed\n\nAuto-merge.\n";
  const shape = (
    t: Extract<TurnLine, { role: "agent" }>["agentId"],
    text: string,
    end: Partial<Extract<TurnLine, { role: "agent" }>> = {},
  ): TurnLine => ({ role: "agent", agentId: t, text, at, shaping: true, ...end });
  const ask = (text: string, target: "all" | "clio" | "skeptic" = "all"): TurnLine => ({
    role: "user",
    text,
    at,
    target,
    shaping: true,
  });
  const round1: TurnLine[] = [
    ask("Help me shape this idea."),
    shape("skeptic", "Who?", { proposal: { point: "P1", audience: "A1" } }),
    shape("clio", "Hook?", { proposal: { title: "Hers" } }),
  ];

  it("builds rounds from the shaping lines, each reply summed up by its proposal (REQ-12, REQ-14)", () => {
    const session = shapingSession(item, {
      session: file({ phase: "shaping", agents: {} }),
      turns: [
        ...round1,
        ask("Sharper?", "skeptic"),
        shape("skeptic", "Hm.", {}),
        ask("Again", "clio"),
        shape("clio", "Half", { stopped: true }),
        ask("Once more", "clio"),
        shape("clio", "", { error: "API overloaded" }),
      ],
    }, seed);

    expect(session.phase).toBe("shaping");
    expect(session.rounds.map((r) => [r.kind, r.user])).toEqual([
      ["shaping", { text: "Help me shape this idea.", target: "all" }],
      ["shaping", { text: "Sharper?", target: "skeptic" }],
      ["shaping", { text: "Again", target: "clio" }],
      ["shaping", { text: "Once more", target: "clio" }],
    ]);
    expect(session.rounds[0]!.replies).toEqual([
      { agentId: "clio", text: "Hook?", summary: "proposed the title", proposal: { title: "Hers" } },
      { agentId: "skeptic", text: "Who?", summary: "proposed the point and audience", proposal: { point: "P1", audience: "A1" } },
    ]);
    expect(session.rounds[1]!.replies).toEqual([{ agentId: "skeptic", text: "Hm.", summary: "no proposal" }]);
    expect(session.rounds[2]!.replies).toEqual([{ agentId: "clio", text: "Half", stopped: true }]);
    expect(session.rounds[3]!.replies).toEqual([{ agentId: "clio", text: "", error: "API overloaded" }]);
    // REQ-14: a round with no proposal leaves the card as it was.
    expect(session.proposal).toEqual({ title: "Hers", point: "P1", audience: "A1" });
    expect(session.changed).toEqual([]);
    expect(session.edited).toEqual([]);
  });

  it("starts the card from the file and marks what the last round changed (REQ-14, REQ-15)", () => {
    const view = (turns: TurnLine[]) => ({ session: file({ phase: "shaping" as const, agents: {} }), turns });
    expect(shapingSession(item, view([]), seed)).toMatchObject({
      proposal: { title: "", point: "From the file", audience: "" },
      changed: [],
      rounds: [],
    });

    const one = shapingSession(item, view(round1), seed);
    expect(one.proposal).toEqual({ title: "Hers", point: "P1", audience: "A1" });
    expect(one.changed).toEqual(["title", "point", "audience"]);

    // The Skeptic re-proposes the same audience: only the point changed.
    const two = shapingSession(item, view([...round1, ask("Sharper", "skeptic"), shape("skeptic", "Ok.", { proposal: { point: "P2", audience: "A1" } })]), seed);
    expect(two.proposal).toEqual({ title: "Hers", point: "P2", audience: "A1" });
    expect(two.changed).toEqual(["point"]);
  });

  it("applies only the proposals since the last write, and notes only those rounds (REQ-19)", () => {
    const written = "---\nstage: seed\ntitle: Mine\npoint: P1\naudience: A1\n---\n\n## Seed\n\nAuto-merge.\n";
    const session = shapingSession(item, {
      session: file({ phase: "shaping", agents: {}, shaped: { through: round1.length, at } }),
      turns: [...round1, ask("Audience?", "skeptic"), shape("skeptic", "Leads.", { proposal: { point: "P1", audience: "Leads" } })],
    }, written);
    // Clio's "Hers" came before the write, which kept "Mine".
    expect(session.proposal).toEqual({ title: "Mine", point: "P1", audience: "Leads" });
    expect(session.changed).toEqual(["audience"]);
    expect(session.rounds).toHaveLength(2);
    expect(session.notes).toEqual([
      "You: Audience?",
      'The Skeptic proposed the point "P1" and the audience "Leads".',
    ]);

    const fresh = shapingSession(item, { session: file({ phase: "shaping", agents: {}, shaped: { through: round1.length, at } }), turns: round1 }, written);
    expect(fresh.proposal).toEqual({ title: "Mine", point: "P1", audience: "A1" });
    expect(fresh.changed).toEqual([]);
    expect(fresh.notes).toEqual([]);
  });

  it("falls back to the listed idea's fields when the file doesn't read", () => {
    const session = shapingSession(
      { ...item, title: "Listed" },
      { session: file({ phase: "shaping", agents: {} }), turns: [] },
      "no front matter",
    );
    expect(session.proposal).toEqual({ title: "Listed", point: "", audience: "" });
  });
});
