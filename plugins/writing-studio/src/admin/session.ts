// The session model the studio page shows: synthetic shaping rounds, or a
// drafting session built from the turns saved under .studio/sessions/.
import { AGENT_IDS, type AgentId, type Handoff, type SessionView } from "../server/types.ts";
import { fallbackSummary, versionsOf } from "../shared/draft.ts";
import type { AgentReply, GardenItem, ShapingProposal } from "./mock";
import type { Field, Target } from "./synthetic";

export type Phase = "idle" | "shaping" | "drafting" | "handedOff";

export interface Round {
  id: number;
  kind: "shaping" | "drafting";
  user?: { text: string; target: Target };
  replies: AgentReply[];
}

export interface Session {
  phase: Phase;
  rounds: Round[];
  proposal: ShapingProposal;
  changed: Field[];
  edited: Field[];
  draft: string;
  version: number;
  pinned: number | null;
  versions: Record<number, string>;
  /** The EmDash draft, once handed off. The session is then read-only. */
  handoff?: Handoff;
}

export const emptySession = (g: GardenItem): Session => ({
  phase: "idle",
  rounds: [],
  proposal: {
    title: g.title ?? "",
    point: g.point ?? "",
    audience: g.audience ?? "",
  },
  changed: [],
  edited: [],
  draft: "",
  version: 0,
  pinned: null,
  versions: {},
});

const panelOrder = (id: string) => {
  const i = AGENT_IDS.indexOf(id as AgentId);
  return i === -1 ? AGENT_IDS.length : i;
};

/**
 * The drafting session as the page shows it, built from the saved turns.
 * Each user message starts a round; the panel's replies in it show in panel
 * order. Each Drafter reply that finished becomes a version with a summary;
 * stopped and failed replies only show in the thread.
 */
export function draftingSession(item: GardenItem, view: SessionView): Session {
  const rounds: Round[] = [];
  const versions: Record<number, string> = {};
  const saved = versionsOf(view.turns);
  let version = 0;
  for (const turn of view.turns) {
    if (turn.role === "user") {
      rounds.push({
        id: rounds.length + 1,
        kind: "drafting",
        user: { text: turn.text, target: turn.target ?? "drafter" },
        replies: [],
      });
      continue;
    }
    let round = rounds[rounds.length - 1];
    if (!round) {
      round = { id: 1, kind: "drafting", replies: [] };
      rounds.push(round);
    }
    const isVersion =
      turn.agentId === "drafter" && !turn.stopped && turn.error === undefined;
    if (isVersion) {
      const v = saved[version]!;
      version += 1;
      versions[version] = v.text;
      round.replies.push({
        agentId: turn.agentId,
        text: turn.text,
        version,
        summary: v.summary ?? fallbackSummary(saved[version - 2]?.text, v.text),
      });
    } else {
      round.replies.push({
        agentId: turn.agentId,
        text: turn.text,
        ...(turn.stopped ? { stopped: true } : {}),
        ...(turn.error !== undefined ? { error: turn.error } : {}),
      });
    }
  }
  for (const r of rounds) {
    r.replies.sort((a, b) => panelOrder(a.agentId) - panelOrder(b.agentId));
  }
  const handoff = view.session.handoff;
  return {
    ...emptySession(item),
    phase: handoff ? "handedOff" : "drafting",
    rounds,
    draft: versions[version] ?? "",
    version,
    versions,
    pinned: view.session.pinned ?? null,
    ...(handoff ? { handoff } : {}),
  };
}
