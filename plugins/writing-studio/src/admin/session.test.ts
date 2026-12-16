// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { GardenItem, TurnLine } from "../server/types.ts";
import { draftingSession } from "./session";

const item: GardenItem = {
  slug: "two-way-doors-in-practice",
  stage: "seed",
  status: "drafting",
  seed: "Auto-merge whatever is low risk.",
  words: 10,
};

const at = "2026-12-16T10:00:00.000Z";
const user = (text: string): TurnLine => ({ role: "user", text, at });
const agent = (text: string, end: { stopped?: true; error?: string } = {}): TurnLine => ({
  role: "agent",
  agentId: "drafter",
  text,
  at,
  ...end,
});

describe("draftingSession", () => {
  it("turns finished replies into versions and keeps stopped and failed ones in the thread only", () => {
    const session = draftingSession(item, {
      session: {
        slug: item.slug,
        source: { garden: item.slug },
        agents: { drafter: { sdkSessionId: "sdk-1" } },
        createdAt: at,
      },
      turns: [
        user("Write the first draft."),
        agent("# First"),
        user("Lead with the hook"),
        agent("# Half", { stopped: true }),
        user("Try again"),
        agent("", { error: "API overloaded" }),
        user("Once more"),
        agent("# Last"),
      ],
    });

    expect(session.phase).toBe("drafting");
    expect(session.versions).toEqual({ 1: "# First", 2: "# Last" });
    expect(session.version).toBe(2);
    expect(session.draft).toBe("# Last");
    expect(session.rounds).toHaveLength(4);
    expect(session.rounds.map((r) => r.user?.text)).toEqual([
      "Write the first draft.",
      "Lead with the hook",
      "Try again",
      "Once more",
    ]);

    const [first, stopped, failed, last] = session.rounds.map((r) => r.replies);
    expect(first).toEqual([{ agentId: "drafter", text: "# First", version: 1 }]);
    expect(stopped).toHaveLength(1);
    expect(stopped![0]).toMatchObject({ agentId: "drafter", text: "# Half", stopped: true });
    expect(stopped![0]).not.toHaveProperty("version");
    expect(failed).toHaveLength(1);
    expect(failed![0]).toMatchObject({ agentId: "drafter", error: "API overloaded" });
    expect(failed![0]).not.toHaveProperty("version");
    expect(last).toEqual([{ agentId: "drafter", text: "# Last", version: 2 }]);
  });
});
