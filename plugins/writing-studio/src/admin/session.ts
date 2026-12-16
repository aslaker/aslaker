// The session model the studio page shows: synthetic shaping rounds, or a
// drafting session built from the turns saved under .studio/sessions/.
import type { SessionView } from "../server/types.ts";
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

/**
 * The drafting session as the page shows it, built from the saved turns.
 * Each Drafter reply that finished becomes a version; stopped and failed
 * replies only show in the thread.
 */
export function draftingSession(item: GardenItem, view: SessionView): Session {
  const rounds: Round[] = [];
  const versions: Record<number, string> = {};
  let version = 0;
  for (const turn of view.turns) {
    if (turn.role === "user") {
      rounds.push({
        id: rounds.length + 1,
        kind: "drafting",
        user: { text: turn.text, target: "drafter" },
        replies: [],
      });
      continue;
    }
    let round = rounds[rounds.length - 1];
    if (!round) {
      round = { id: 1, kind: "drafting", replies: [] };
      rounds.push(round);
    }
    if (turn.stopped || turn.error !== undefined) {
      round.replies.push({
        agentId: turn.agentId,
        text: turn.text,
        stopped: turn.stopped,
        error: turn.error,
      });
    } else {
      version += 1;
      versions[version] = turn.text;
      round.replies.push({ agentId: turn.agentId, text: turn.text, version });
    }
  }
  return {
    ...emptySession(item),
    phase: "drafting",
    rounds,
    draft: versions[version] ?? "",
    version,
    versions,
  };
}
