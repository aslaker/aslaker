// The session model the studio page shows, built from the turns saved under
// .studio/sessions/: a shaping session (Clio and the Skeptic propose the
// card for the garden file) or a drafting one (the panel writes the post).
import {
  AGENT_IDS,
  FIELDS,
  type AgentId,
  type Field,
  type GardenItem,
  type Handoff,
  type Proposal,
  type SessionView,
  type ShapingFields,
  type Target,
} from "../server/types.ts";
import { fallbackSummary, versionsOf } from "../shared/draft.ts";
import { field, parseFrontMatter, shapingNotes } from "../shared/garden.ts";
import type { AgentReply } from "./agents";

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
  /** Shaping: the card the garden file and the proposals since the last write make. */
  proposal: ShapingFields;
  /** Shaping: the fields the last round changed. */
  changed: Field[];
  /** Fields Adam typed. The page keeps these, so the builders leave it empty. */
  edited: Field[];
  /** Shaping: the notes a write would append, from the rounds since the last write. */
  notes: string[];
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
  notes: [],
  draft: "",
  version: 0,
  pinned: null,
  versions: {},
});

const panelOrder = (id: string) => {
  const i = AGENT_IDS.indexOf(id as AgentId);
  return i === -1 ? AGENT_IDS.length : i;
};

const sortReplies = (rounds: Round[]) => {
  for (const r of rounds) {
    r.replies.sort((a, b) => panelOrder(a.agentId) - panelOrder(b.agentId));
  }
};

/**
 * The drafting session as the page shows it, built from the saved turns.
 * Each user message starts a round; the panel's replies in it show in panel
 * order. Each Drafter reply that finished becomes a version with a summary;
 * stopped and failed replies only show in the thread. Shaping lines, from
 * before the session moved on to drafting, are left out.
 */
export function draftingSession(item: GardenItem, view: SessionView): Session {
  const turns = view.turns.filter((t) => !t.shaping);
  const rounds: Round[] = [];
  const versions: Record<number, string> = {};
  const saved = versionsOf(turns);
  let version = 0;
  for (const turn of turns) {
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
  sortReplies(rounds);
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

/** The card the garden file holds now; the listed idea's values if it doesn't read. */
function fileCard(item: GardenItem, fileText: string): ShapingFields {
  let data: Record<string, unknown> | undefined;
  try {
    data = parseFrontMatter(fileText).data;
  } catch {
    data = undefined;
  }
  const value = (f: Field) => {
    try {
      return (data ? field(data, f) : item[f]) ?? "";
    } catch {
      return item[f] ?? "";
    }
  };
  return { title: value("title"), point: value("point"), audience: value("audience") };
}

/** "proposed the title", "proposed the point and audience" or "no proposal". */
const proposalSummary = (p: Proposal | undefined) => {
  const given = FIELDS.filter((f) => p?.[f]);
  return given.length ? `proposed the ${given.join(" and ")}` : "no proposal";
};

/**
 * The shaping session as the page shows it, built from the shaping lines.
 * Each user message starts a round; each reply's summary says what it
 * proposed. The card starts from `fileText`'s front matter and applies each
 * finished proposal since the last write (`shaped.through`), in order;
 * `changed` holds the fields the last of those rounds changed.
 */
export function shapingSession(
  item: GardenItem,
  view: SessionView,
  fileText: string,
): Session {
  const through = view.session.shaped?.through ?? 0;
  const rounds: Round[] = [];
  let card = fileCard(item, fileText);
  /** The card when the last round since the write started. */
  let before = card;
  view.turns.forEach((turn, i) => {
    if (!turn.shaping) return;
    if (turn.role === "user") {
      rounds.push({
        id: rounds.length + 1,
        kind: "shaping",
        user: { text: turn.text, target: turn.target ?? "all" },
        replies: [],
      });
      if (i >= through) before = card;
      return;
    }
    let round = rounds[rounds.length - 1];
    if (!round) {
      round = { id: 1, kind: "shaping", replies: [] };
      rounds.push(round);
    }
    const finished = !turn.stopped && turn.error === undefined;
    round.replies.push({
      agentId: turn.agentId,
      text: turn.text,
      ...(turn.stopped ? { stopped: true } : {}),
      ...(turn.error !== undefined ? { error: turn.error } : {}),
      ...(finished ? { summary: proposalSummary(turn.proposal) } : {}),
      ...(turn.proposal ? { proposal: turn.proposal } : {}),
    });
    if (i >= through && finished && turn.proposal) card = { ...card, ...turn.proposal };
  });
  sortReplies(rounds);
  return {
    ...emptySession(item),
    phase: "shaping",
    rounds,
    proposal: card,
    changed: FIELDS.filter((f) => card[f] !== before[f]),
    edited: [],
    notes: shapingNotes(view.turns, through),
  };
}
