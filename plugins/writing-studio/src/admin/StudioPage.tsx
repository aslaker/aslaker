// The Writing Studio page. Garden ideas, drafts and drafting sessions come
// from the dev-only /__studio middleware, where the panel (the Drafter,
// Clio, the Editor and the Skeptic) runs through the Claude Agent SDK and the
// hand-off creates the EmDash draft. Shaping is still synthetic
// (synthetic.ts) until story 3.
import { Badge, Button } from "@cloudflare/kumo";
import {
  ArrowBendUpLeft,
  ArrowSquareOut,
  Eye,
  Info,
  SidebarSimple,
  CheckCircle,
  FileText,
  Leaf,
  NotePencil,
  PaperPlaneRight,
  PushPin,
  Sparkle,
  Stop,
  UploadSimple,
} from "@phosphor-icons/react";
import * as React from "react";

import {
  AGENT_IDS,
  type AgentId,
  type Handoff,
  type SessionView,
  type Target as PanelTarget,
} from "../server/types.ts";
import { splitChangeNote } from "../shared/draft.ts";
import {
  getDrafts,
  getEmDashDrafts,
  getGarden,
  getSession,
  handOff,
  pinVersion,
  sendTurn,
  startSession,
  stopTurn,
  StudioApiError,
} from "./api";
import {
  agents,
  shapingProposals,
  type DraftItem,
  type GardenEntry,
  type GardenItem,
  type Status,
} from "./mock";
import {
  draftingSession,
  emptySession,
  type Phase,
  type Round,
  type Session,
} from "./session";
import { css } from "./styles";
import { gardenPreview, shapingRound, type Field, type Target } from "./synthetic";

const TODAY = "2026-12-16";
const FIELDS: Field[] = ["title", "point", "audience"];
const SHAPERS = ["clio", "skeptic"];
const PANEL: string[] = [...AGENT_IDS];
const FIRST_MESSAGE = "Write the first draft.";
const SELECTED_KEY = "writing-studio:selected";
const LOCKED_NOTICE =
  "This idea is in EmDash. The session is a read-only record.";

/** A panel turn in flight: who it went to and what each has streamed. */
interface Live {
  targets: AgentId[];
  texts: Partial<Record<AgentId, string>>;
  /** Agents whose reply has ended (and been saved). */
  ended: AgentId[];
}

/** The hand-off for an idea: running, or its last failure. */
interface HandoffState {
  busy: boolean;
  error?: string;
}

const statusOrder: Status[] = [
  "seed",
  "ready",
  "drafting",
  "in EmDash",
  "published",
];
const statusVariant = {
  seed: "secondary",
  growing: "secondary",
  ready: "success",
  drafting: "warning",
  "in EmDash": "info",
  published: "outline",
} as const;
const statusHelp: Record<Status, string> = {
  seed: "An idea without a point or audience yet",
  growing: "Has notes, still needs a point or audience",
  ready: "Has a title, point and audience. Ready to draft",
  drafting: "A drafting session has started",
  "in EmDash": "Handed off. Finish it in the editor",
  published: "Live on the site",
};

const isIdea = (g: GardenEntry): g is GardenItem => g.error === undefined;
const needsShaping = (g: GardenItem) => !g.title || !g.point || !g.audience;
const fromSlug = (slug: string) => {
  const w = slug.replaceAll("-", " ");
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const agentName = (id: string) =>
  id === "all" ? "Whole panel" : (agents.find((a) => a.id === id)?.name ?? id);
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);
const readSelected = () => {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
};

const toDraftItem = (d: {
  slug: string;
  title: string;
  created?: string;
  words: number;
}): DraftItem => ({
  key: `blog-drafts:${d.slug}`,
  title: d.title,
  where: "blog-drafts",
  date: d.created,
  words: d.words,
});

export function StudioPage() {
  const [tab, setTab] = React.useState<"garden" | "drafts">("garden");
  const [garden, setGarden] = React.useState<GardenEntry[] | null>(null);
  const [gardenError, setGardenError] = React.useState<string | null>(null);
  const [fileDrafts, setFileDrafts] = React.useState<DraftItem[]>([]);
  const [fileDraftsError, setFileDraftsError] = React.useState<string | null>(
    null,
  );
  const [emdashDrafts, setEmdashDrafts] = React.useState<DraftItem[]>([]);
  const [emdashError, setEmdashError] = React.useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = React.useState<string | null>(
    readSelected,
  );
  const [sessions, setSessions] = React.useState<Record<string, Session>>({});
  /** Why an idea's session couldn't load or start, or its last send failed. */
  const [problems, setProblems] = React.useState<Record<string, string>>({});
  /** The panel's text so far, for each idea with a turn running. */
  const [live, setLive] = React.useState<Record<string, Live>>({});
  const [handoffs, setHandoffs] = React.useState<Record<string, HandoffState>>(
    {},
  );
  const [starting, setStarting] = React.useState(false);
  const [target, setTarget] = React.useState<Target>("all");
  const [message, setMessage] = React.useState("");
  const [withNotes, setWithNotes] = React.useState(true);
  const [listOpen, setListOpen] = React.useState(false);
  const [viewVersion, setViewVersion] = React.useState<number | null>(null);
  const nextId = React.useRef(1);

  const ideas = garden?.filter(isIdea) ?? [];
  const selected = ideas.find((g) => g.slug === selectedSlug) ?? ideas[0];
  const session = selected
    ? (sessions[selected.slug] ?? emptySession(selected))
    : null;
  const liveTurn = selected ? live[selected.slug] : undefined;
  const streaming = liveTurn !== undefined;
  // The Drafter's text so far, without its half-written change note. Only
  // when the Drafter was addressed: a turn to Clio alone writes no version.
  const drafterText = liveTurn?.targets.includes("drafter")
    ? splitChangeNote(liveTurn.texts.drafter ?? "").post
    : undefined;
  const drafterWriting =
    drafterText !== undefined && !liveTurn?.ended.includes("drafter");
  const problem = selected ? problems[selected.slug] : undefined;
  const handoffState = selected ? handoffs[selected.slug] : undefined;

  const setProblem = (slug: string, text: string | null) =>
    setProblems(({ [slug]: _, ...rest }) =>
      text === null ? rest : { ...rest, [slug]: text },
    );

  const loadGarden = React.useCallback(async () => {
    try {
      setGarden(await getGarden());
      setGardenError(null);
    } catch (err) {
      setGardenError(errorText(err));
    }
  }, []);

  React.useEffect(() => {
    void loadGarden();
    getDrafts().then(
      (files) => {
        setFileDrafts(files.map(toDraftItem));
        setFileDraftsError(null);
      },
      (err) => setFileDraftsError(errorText(err)),
    );
    getEmDashDrafts().then(setEmdashDrafts, (err) =>
      setEmdashError(errorText(err)),
    );
  }, [loadGarden]);

  /** Loads the idea's session from disk into the page. */
  const loadSession = async (item: GardenItem) => {
    try {
      const view = await getSession(item.slug);
      if (!view) {
        throw new Error(
          `The session for ${item.slug} is missing from .studio/sessions/.`,
        );
      }
      setSessions((all) => ({
        ...all,
        [item.slug]: draftingSession(item, view),
      }));
      return view;
    } catch (err) {
      setProblem(item.slug, `Couldn't open the session: ${errorText(err)}`);
      return null;
    }
  };

  // Opening an idea that has a drafting session, or one in EmDash (or
  // reloading with one open), shows that session with every earlier turn.
  const hasSession =
    selected?.status === "drafting" || selected?.status === "in EmDash";
  const openSlug = selected && hasSession ? selected.slug : null;
  const openPhase = openSlug ? sessions[openSlug]?.phase : undefined;
  const opened = openPhase === "drafting" || openPhase === "handedOff";
  React.useEffect(() => {
    if (selected && openSlug && !opened) void loadSession(selected);
    // Keyed on the slug: `selected` is a new object after every garden fetch,
    // and loadSession only uses state setters.
  }, [openSlug, opened]);

  const select = (slug: string) => {
    setSelectedSlug(slug);
    setViewVersion(null);
    setTarget("all");
    try {
      localStorage.setItem(SELECTED_KEY, slug);
    } catch {
      // Private mode: the selection just won't survive a reload.
    }
  };

  const update = (fn: (s: Session) => Session) => {
    if (!selected) return;
    setSessions((all) => ({
      ...all,
      [selected.slug]: fn(all[selected.slug] ?? emptySession(selected)),
    }));
  };

  const addRound = (
    s: Session,
    round: Omit<Round, "id">,
  ): [Session, number] => {
    const id = nextId.current++;
    return [{ ...s, rounds: [...s.rounds, { ...round, id }] }, id];
  };

  /**
   * Sends one message to the whole panel or one agent and streams each
   * reply into its own turn. The Drafter's streams into the draft pane too.
   */
  const draftTurn = async (
    item: GardenItem,
    text: string,
    target: PanelTarget,
  ) => {
    const slug = item.slug;
    const targets: AgentId[] = target === "all" ? [...AGENT_IDS] : [target];
    setProblem(slug, null);
    setLive((l) => ({ ...l, [slug]: { targets, texts: {}, ended: [] } }));
    setSessions((all) => {
      const s = all[slug];
      if (!s) return all;
      const round: Round = {
        id: s.rounds.length + 1,
        kind: "drafting",
        user: { text, target },
        replies: targets.map((agentId) =>
          agentId === "drafter"
            ? { agentId, text: "", version: s.version + 1 }
            : { agentId, text: "" },
        ),
      };
      return { ...all, [slug]: { ...s, rounds: [...s.rounds, round] } };
    });
    const change = (fn: (l: Live) => Live) =>
      setLive((all) => {
        const l = all[slug];
        return l ? { ...all, [slug]: fn(l) } : all;
      });
    const end = await sendTurn(slug, text, target, {
      onDelta: (agent, t) =>
        change((l) => ({
          ...l,
          texts: { ...l.texts, [agent]: (l.texts[agent] ?? "") + t },
        })),
      onReset: (agent) =>
        change((l) => ({ ...l, texts: { ...l.texts, [agent]: "" } })),
      onReply: (reply) =>
        change((l) => ({ ...l, ended: [...l.ended, reply.agent] })),
    });
    // Keep the streamed text up until the saved turns load, so the panes
    // don't fall back to the previous version in between.
    await loadSession(item);
    setLive(({ [slug]: _, ...rest }) => rest);
    // An agent's failure is saved and shows on its turn. `error` means the
    // message never went through (a 409, say), so say so by the composer.
    if (end.type === "error") {
      setProblem(slug, `The message didn't go through: ${end.message}`);
      // Give Adam his words back unless he has started typing again.
      setMessage((m) => m || text);
    }
  };

  const startDrafting = async () => {
    if (!selected || starting) return;
    const item = selected;
    setStarting(true);
    setProblem(item.slug, null);
    setViewVersion(null);
    try {
      let view: SessionView;
      try {
        view = await startSession(item.slug);
      } catch (err) {
        // Started elsewhere (another tab, say): open that session instead.
        if (!(err instanceof StudioApiError && err.status === 409)) throw err;
        await loadSession(item);
        void loadGarden();
        return;
      }
      setSessions((all) => ({
        ...all,
        [item.slug]: draftingSession(item, view),
      }));
      void loadGarden();
      setStarting(false);
      setTarget("all");
      await draftTurn(item, FIRST_MESSAGE, "all");
    } catch (err) {
      setProblem(item.slug, `Couldn't start drafting: ${errorText(err)}`);
    } finally {
      setStarting(false);
    }
  };

  const stop = () => {
    if (!selected) return;
    const slug = selected.slug;
    stopTurn(slug).catch((err) =>
      setProblem(slug, `Couldn't stop the panel: ${errorText(err)}`),
    );
  };

  /** Pins a version. Only `pinned` changes, so a running turn's rounds stay. */
  const pin = async (version: number) => {
    if (!selected) return;
    const slug = selected.slug;
    setProblem(slug, null);
    try {
      const view = await pinVersion(slug, version);
      setSessions((all) => {
        const s = all[slug];
        return s
          ? { ...all, [slug]: { ...s, pinned: view.session.pinned ?? null } }
          : all;
      });
    } catch (err) {
      setProblem(slug, `Couldn't pin v${version}: ${errorText(err)}`);
    }
  };

  /** Creates the EmDash draft from the pinned version. */
  const createDraft = async () => {
    if (!selected || handoffs[selected.slug]?.busy) return;
    const item = selected;
    const slug = item.slug;
    setHandoffs((h) => ({ ...h, [slug]: { busy: true } }));
    try {
      const view = await handOff(slug);
      setSessions((all) => ({ ...all, [slug]: draftingSession(item, view) }));
      // Show "in EmDash" now; the reload confirms it from disk.
      setGarden((gs) =>
        (gs ?? []).map((g) =>
          g.slug === slug && isIdea(g) ? { ...g, status: "in EmDash" } : g,
        ),
      );
      setHandoffs(({ [slug]: _, ...rest }) => rest);
      void loadGarden();
    } catch (err) {
      setHandoffs((h) => ({
        ...h,
        [slug]: { busy: false, error: errorText(err) },
      }));
      // Another tab may have handed it off, or the lock may be written
      // already (a failed garden link): reload, so a locked session shows
      // read-only.
      await loadSession(item);
      void loadGarden();
    }
  };

  const startShaping = () => {
    if (!selected) return;
    const seed = shapingProposals[selected.slug] ?? {
      title: fromSlug(selected.slug),
      point: selected.seed,
      audience: "Readers of adamslaker.dev",
    };
    const fresh = emptySession(selected);
    const res = shapingRound(null, "all", fresh.proposal, selected, 0, seed);
    const proposal = { ...fresh.proposal, ...res.changes };
    const [s] = addRound(
      {
        ...fresh,
        phase: "shaping",
        proposal,
        changed: Object.keys(res.changes) as Field[],
      },
      { kind: "shaping", replies: res.replies },
    );
    update(() => s);
    setTarget("all");
  };

  const send = () => {
    const text = message.trim();
    if (!text || streaming || !selected || !session) return;
    if (session.phase === "handedOff") return;
    setViewVersion(null);
    setMessage("");
    if (session.phase === "drafting") {
      const to = PANEL.includes(target) ? (target as PanelTarget) : "all";
      void draftTurn(selected, text, to);
      return;
    }
    // Shaping is synthetic until story 3.
    const s = session;
    const seed = shapingProposals[selected.slug] ?? s.proposal;
    const res = shapingRound(
      text,
      target,
      s.proposal,
      selected,
      s.rounds.length,
      seed,
    );
    const changed = Object.keys(res.changes) as Field[];
    const [next] = addRound(
      {
        ...s,
        proposal: { ...s.proposal, ...res.changes },
        changed,
        edited: s.edited.filter((f) => !changed.includes(f)),
      },
      { kind: "shaping", user: { text, target }, replies: res.replies },
    );
    update(() => next);
  };

  const editField = (f: Field, value: string) =>
    update((s) => ({
      ...s,
      proposal: { ...s.proposal, [f]: value },
      edited: s.edited.includes(f) ? s.edited : [...s.edited, f],
      changed: s.changed.filter((c) => c !== f),
    }));

  const shapingNotes = (s: Session) =>
    s.rounds.flatMap((r) => [
      ...(r.user ? [`You: ${r.user.text}`] : []),
      ...r.replies
        .filter((x) => x.summary && x.summary !== "No change")
        .map((x) => `${agentName(x.agentId)}: ${x.summary}`),
    ]);

  // Synthetic: changes the list in this page only. Story 3 writes the file.
  const writeToGarden = () => {
    if (!selected || !session) return;
    const preview = gardenPreview(selected, session.proposal, null, TODAY);
    const stage = preview.text.match(/stage: (\w+)/)![1] as GardenItem["stage"];
    const notes = withNotes ? shapingNotes(session) : [];
    setGarden((gs) =>
      (gs ?? []).map((g) =>
        g.slug === selected.slug && isIdea(g)
          ? {
              ...g,
              title: session.proposal.title || undefined,
              point: session.proposal.point || undefined,
              audience: session.proposal.audience || undefined,
              stage,
              status: stage,
              tended: TODAY,
              notes: [...(g.notes ?? []), ...notes],
            }
          : g,
      ),
    );
    update(() => emptySession(selected));
  };

  const inSession =
    session?.phase === "shaping" ||
    session?.phase === "drafting" ||
    session?.phase === "handedOff";
  const drafting = session?.phase === "drafting";
  const handedOff = session?.phase === "handedOff";
  const showList = !inSession || listOpen;
  // While the Drafter writes, its text so far shows as the next version.
  const shown =
    session && drafting && drafterText !== undefined
      ? {
          ...session,
          version: session.version + 1,
          versions: {
            ...session.versions,
            [session.version + 1]: drafterText,
          },
        }
      : session;
  const liveRoundId =
    streaming && session ? session.rounds[session.rounds.length - 1]?.id : undefined;
  // Why Create EmDash draft can't run yet, beyond a missing pin or a busy panel.
  const createBlocked =
    selected && !selected.title
      ? `The idea needs a title first: add one to digital-garden/${selected.slug}.md.`
      : undefined;

  const draftRows = [...fileDrafts, ...emdashDrafts];
  const list = (
    <aside
      style={{
        ...css.card,
        ...(inSession
          ? { overflow: "auto", maxHeight: "calc(100dvh - 120px)" }
          : {}),
      }}
    >
      <div style={css.segmented} role="tablist">
        {(["garden", "drafts"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            style={css.segment(tab === t)}
          >
            {t === "garden" ? <Leaf size={14} /> : <FileText size={14} />}
            {t === "garden"
              ? `Garden (${garden?.length ?? 0})`
              : `Drafts (${draftRows.length})`}
          </button>
        ))}
      </div>
      <ul style={css.list}>
        {tab === "garden" ? (
          <>
            {garden === null && !gardenError && (
              <li style={css.rowMeta}>Loading ideas…</li>
            )}
            {gardenError && (
              <li style={css.problem}>
                Couldn't load digital-garden/: {gardenError}
              </li>
            )}
            {garden?.map((g) =>
              isIdea(g) ? (
                <li key={g.slug}>
                  <button
                    style={css.row(selected?.slug === g.slug)}
                    onClick={() => select(g.slug)}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span style={css.rowTitle}>
                        {g.title ?? fromSlug(g.slug)}
                      </span>
                      <StatusBadge status={g.status} />
                    </div>
                    <span style={css.rowMeta}>
                      {g.tended ? `tended ${g.tended} · ` : ""}
                      {g.words} words
                      {sessions[g.slug]?.phase === "shaping"
                        ? " · shaping…"
                        : ""}
                      {live[g.slug] !== undefined ? " · writing…" : ""}
                    </span>
                  </button>
                </li>
              ) : (
                <li key={g.slug}>
                  <button
                    disabled
                    style={{ ...css.row(false), cursor: "not-allowed" }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span style={css.rowTitle}>{g.slug}.md</span>
                      <span style={{ flex: "none" }}>
                        <Badge variant="error">can't read</Badge>
                      </span>
                    </div>
                    <span style={css.problem}>{g.error}</span>
                  </button>
                </li>
              ),
            )}
          </>
        ) : (
          <>
            {fileDraftsError && (
              <li style={css.problem}>
                Couldn't load blog-drafts/: {fileDraftsError}
              </li>
            )}
            {emdashError && (
              <li style={css.problem}>
                Couldn't load EmDash drafts: {emdashError}
              </li>
            )}
            {draftRows.map((d) => (
              <li key={d.key}>
                <div style={{ ...css.row(false), cursor: "default" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span style={css.rowTitle}>{d.title}</span>
                    <span style={{ flex: "none" }}>
                      <Badge
                        variant={d.where === "emdash" ? "info" : "secondary"}
                      >
                        {d.where === "emdash" ? "EmDash" : "first draft"}
                      </Badge>
                    </span>
                  </div>
                  <span style={css.rowMeta}>
                    {[
                      d.date &&
                        `${d.where === "emdash" ? "updated" : "created"} ${d.date}`,
                      d.words !== undefined && `${d.words} words`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span style={{ ...css.rowMeta, marginTop: 6 }}>
                    {d.href ? (
                      <a href={d.href} style={css.link}>
                        Open in editor <ArrowSquareOut size={12} />
                      </a>
                    ) : (
                      "Read only. Used by the learning loop."
                    )}
                  </span>
                </div>
              </li>
            ))}
          </>
        )}
      </ul>
      {tab === "garden" && <StatusLegend />}
    </aside>
  );

  return (
    <div style={inSession ? { ...css.page, padding: "16px 28px" } : css.page}>
      {!inSession && (
        <header style={css.header}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h1 style={css.h1}>Writing Studio</h1>
              <Badge variant="beta">Local only</Badge>
              <Badge variant="outline">Shaping is synthetic</Badge>
            </div>
            <p style={css.subtle}>
              Shape an idea, then draft it with the panel: the Drafter writes
              in your voice while Clio, the Editor and the Skeptic comment.
              Finish it in the editor.
            </p>
          </div>
        </header>
      )}

      <div
        style={{
          ...css.layout,
          gridTemplateColumns: showList
            ? "minmax(240px, 300px) minmax(0, 1fr)"
            : "minmax(0, 1fr)",
        }}
      >
        {showList && list}

        {!selected || !session || !shown ? (
          <section style={css.card}>
            <p style={{ ...css.dd, margin: 0 }}>
              {gardenError
                ? "The garden list didn't load. Is the dev server running?"
                : garden === null
                  ? "Loading ideas…"
                  : "No readable ideas in digital-garden/ yet."}
            </p>
          </section>
        ) : inSession ? (
          <div style={css.workspace}>
            <SessionBar
              item={selected}
              status={selected.status}
              phase={session.phase}
              listOpen={listOpen}
              onToggleList={() => setListOpen((o) => !o)}
            />
            <div style={css.panes}>
              <section
                aria-label={session.phase === "shaping" ? "Proposal" : "Draft"}
                style={
                  session.phase === "shaping"
                    ? { minHeight: 0, overflow: "auto" }
                    : css.pane
                }
              >
                {session.phase === "shaping" ? (
                  <div>
                    <ProposalCard
                      session={session}
                      item={selected}
                      withNotes={withNotes}
                      setWithNotes={setWithNotes}
                      notes={shapingNotes(session)}
                      onEdit={editField}
                      onWrite={writeToGarden}
                      disabled={streaming}
                    />
                  </div>
                ) : (
                  <DraftPane
                    session={shown}
                    viewVersion={viewVersion ?? shown.version}
                    onView={setViewVersion}
                    streamingText={drafterText}
                    writing={drafterWriting}
                    busy={streaming}
                    onPin={(v) => void pin(v)}
                    onCreate={() => void createDraft()}
                    createTitle={selected.title}
                    createBlocked={createBlocked}
                    creating={handoffState?.busy ?? false}
                    createError={handoffState?.error}
                  />
                )}
              </section>
              <ThreadPane
                session={session}
                liveRoundId={liveRoundId}
                live={liveTurn}
                streaming={streaming}
                target={target}
                setTarget={setTarget}
                targets={session.phase === "shaping" ? SHAPERS : PANEL}
                allLabel={
                  session.phase === "shaping"
                    ? "Clio and the Skeptic"
                    : "Whole panel"
                }
                sendNotice={
                  drafting
                    ? "Sends your message and the draft to Anthropic."
                    : undefined
                }
                locked={handedOff}
                handingOff={handoffState?.busy ?? false}
                problem={problem}
                message={message}
                setMessage={setMessage}
                onSend={send}
                onStop={stop}
                onView={(v) => setViewVersion(v)}
                onPin={
                  session.phase === "shaping" ? undefined : (v) => void pin(v)
                }
              />
            </div>
          </div>
        ) : (
          <section
            style={{
              display: "grid",
              gap: 16,
              alignContent: "start",
              minWidth: 0,
            }}
          >
            <Steps phase={session.phase} shaping={needsShaping(selected)} />
            <IdeaCard item={selected} status={selected.status} />
            {session.phase === "idle" && (
              <div style={css.card}>
                {hasSession ? (
                  <p style={{ ...css.dd, fontSize: 14, margin: 0 }}>
                    {problem ?? "Opening the drafting session…"}
                  </p>
                ) : (
                  <>
                    {needsShaping(selected) && (
                      <>
                        <p style={{ ...css.dd, fontSize: 14, margin: 0 }}>
                          This idea is missing a{" "}
                          {[
                            !selected.title && "title",
                            !selected.point && "point",
                            !selected.audience && "audience",
                          ]
                            .filter(Boolean)
                            .join(", ")}
                          . You can shape it with Clio and the Skeptic first,
                          or draft it as it is.
                        </p>
                        <StartRow
                          icon={<NotePencil />}
                          label="Shape this idea (synthetic)"
                          notice="Synthetic agents. Nothing leaves this machine."
                          variant="secondary"
                          onClick={startShaping}
                        />
                      </>
                    )}
                    <PanelRoster />
                    <StartRow
                      icon={<Sparkle />}
                      label={starting ? "Starting…" : "Start drafting"}
                      disabled={starting}
                      onClick={() => void startDrafting()}
                    />
                    {problem && (
                      <p
                        role="alert"
                        style={{ ...css.problem, margin: "10px 0 0" }}
                      >
                        {problem}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function IdeaCard({ item, status }: { item: GardenItem; status: Status }) {
  return (
    <div style={css.card}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "start",
          gap: 16,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={css.eyebrow}>digital-garden/{item.slug}.md</div>
          <h2 style={css.h2}>{item.title ?? fromSlug(item.slug)}</h2>
        </div>
        <StatusBadge status={status} />
      </div>
      <dl style={css.facts}>
        <dt style={css.dt}>Seed</dt>
        <dd style={css.dd}>{item.seed}</dd>
        <dt style={css.dt}>Point</dt>
        <dd style={css.dd}>
          {item.point ?? <em style={css.muted}>Not set yet</em>}
        </dd>
        <dt style={css.dt}>Audience</dt>
        <dd style={css.dd}>
          {item.audience ?? <em style={css.muted}>Not set yet</em>}
        </dd>
        {item.notes?.length ? (
          <>
            <dt style={css.dt}>Notes</dt>
            <dd style={css.dd}>
              <details>
                <summary style={{ cursor: "pointer", ...css.muted }}>
                  {item.notes.length} shaping notes
                </summary>
                <ul
                  style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}
                >
                  {item.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </details>
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

function StartRow({
  icon,
  label,
  onClick,
  disabled,
  variant = "primary",
  notice = "Sends this idea and your voice files to Anthropic.",
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  notice?: string;
}) {
  return (
    <div
      style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}
    >
      <Button
        variant={variant}
        icon={icon}
        onClick={onClick}
        disabled={disabled}
      >
        {label}
      </Button>
      <span style={css.muted}>{notice}</span>
    </div>
  );
}

/** The panel that drafts. Always all four: the Drafter writes, the rest comment. */
function PanelRoster() {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={css.eyebrow}>Panel</div>
      <ul
        aria-label="Panel"
        style={{ ...css.chips, listStyle: "none", padding: 0, marginBottom: 0 }}
      >
        {agents.map((a) => (
          <li
            key={a.id}
            style={{ ...css.chip(true, a.color), cursor: "default" }}
            title={a.role}
          >
            <span style={css.dot(a.color)} />
            <span style={{ fontWeight: 600 }}>{a.name}</span>
            <span style={css.muted}>
              {a.model} · {a.id === "drafter" ? "writes" : "comments"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SessionBar(props: {
  item: GardenItem;
  status: Status;
  phase: Phase;
  listOpen: boolean;
  onToggleList: () => void;
}) {
  const { item } = props;
  return (
    <div
      style={{
        ...css.card,
        padding: "8px 12px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        minWidth: 0,
      }}
    >
      <Button
        size="sm"
        variant={props.listOpen ? "secondary" : "ghost"}
        icon={<SidebarSimple />}
        onClick={props.onToggleList}
      >
        {props.listOpen ? "Hide ideas" : "Ideas"}
      </Button>
      <div
        style={{
          minWidth: 0,
          flex: 1,
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <strong
          style={{
            color: "var(--text-color-kumo-strong)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {item.title ?? fromSlug(item.slug)}
        </strong>
        <StatusBadge status={props.status} />
        <details style={{ position: "relative" }}>
          <summary
            style={{
              cursor: "pointer",
              ...css.muted,
              listStyle: "none",
              whiteSpace: "nowrap",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <Info size={14} /> Details
          </summary>
          <div
            style={{
              ...css.card,
              position: "absolute",
              zIndex: 10,
              top: 24,
              left: 0,
              width: 420,
              boxShadow: "0 8px 24px var(--color-kumo-shadow-drop)",
            }}
          >
            <div style={css.eyebrow}>digital-garden/{item.slug}.md</div>
            <dl style={css.facts}>
              <dt style={css.dt}>Seed</dt>
              <dd style={css.dd}>{item.seed}</dd>
              <dt style={css.dt}>Point</dt>
              <dd style={css.dd}>
                {item.point ?? <em style={css.muted}>Not set yet</em>}
              </dd>
              <dt style={css.dt}>Audience</dt>
              <dd style={css.dd}>
                {item.audience ?? <em style={css.muted}>Not set yet</em>}
              </dd>
            </dl>
          </div>
        </details>
      </div>
      <Steps phase={props.phase} shaping={props.phase === "shaping"} compact />
    </div>
  );
}

/** Paragraphs in `text` that weren't in `prev`, for change highlighting. */
const newParas = (text: string, prev?: string) => {
  if (!prev) return new Set<number>();
  const old = new Set(prev.split("\n\n"));
  return new Set(text.split("\n\n").flatMap((p, i) => (old.has(p) ? [] : [i])));
};

/** A one-line Markdown heading (#, ## or ###) as its text, or undefined. */
const headingText = (p: string) => /^#{1,3} (.*)$/.exec(p)?.[1];

function DraftPane(props: {
  session: Session;
  viewVersion: number;
  onView: (v: number) => void;
  /** Pin and hand-off; their buttons stay hidden without these. */
  onPin?: (v: number) => void;
  onCreate?: () => void;
  /** The Drafter's text so far, shown as the next version. */
  streamingText?: string;
  /** The Drafter is still writing (shows the caret). */
  writing?: boolean;
  /** A panel turn is running. */
  busy: boolean;
  /** The title the EmDash post gets: the idea's. */
  createTitle?: string;
  /** Why Create EmDash draft can't run, besides a missing pin or a busy panel. */
  createBlocked?: string;
  creating?: boolean;
  /** The last hand-off's failure, from the server. */
  createError?: string;
}) {
  const { session, viewVersion, onPin, onCreate } = props;
  const [showChanges, setShowChanges] = React.useState(true);
  const versions = Object.keys(session.versions)
    .map(Number)
    .sort((a, b) => a - b);
  const isLatest = viewVersion === session.version;
  const streamingThis = isLatest && props.streamingText !== undefined;
  const text = streamingThis
    ? props.streamingText!
    : (session.versions[viewVersion] ?? "");
  const changed =
    showChanges && props.streamingText === undefined
      ? newParas(text, session.versions[viewVersion - 1])
      : new Set<number>();
  const pinned = session.pinned === viewVersion;
  const locked = session.handoff !== undefined;
  const summaries = new Map(
    session.rounds
      .flatMap((r) => r.replies)
      .filter((r) => r.agentId === "drafter" && r.version !== undefined)
      .map((r) => [r.version!, r.summary]),
  );
  const summary = streamingThis ? undefined : summaries.get(viewVersion);
  const createDisabled =
    !session.pinned ||
    props.busy ||
    props.creating ||
    props.createBlocked !== undefined;
  // The hand-off drops a first-line `# ` heading: the post's title is the idea's.
  const pinnedHeading = session.pinned
    ? /^# (.*)$/.exec(
        (session.versions[session.pinned] ?? "").replace(/^\s*\n/, "").split("\n")[0] ?? "",
      )?.[1]?.trim()
    : undefined;
  const title = props.createTitle?.trim();
  const createNote = !session.pinned
    ? "Pin a version first."
    : props.createBlocked
      ? props.createBlocked
      : props.creating
        ? "Saving the first draft and creating the post…"
        : props.busy
          ? "Wait for the panel to finish."
          : `Creates “${title}” in EmDash, saves the first draft, links the idea.${
              pinnedHeading && pinnedHeading !== title
                ? ` The draft's heading “${pinnedHeading}” isn't used.`
                : ""
            }`;

  return (
    <>
      <header style={css.paneHead}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            overflowX: "auto",
          }}
          role="tablist"
          aria-label="Draft versions"
        >
          {versions.map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={v === viewVersion}
              onClick={() => props.onView(v)}
              style={css.versionTab(v === viewVersion)}
              title={summaries.get(v)}
            >
              v{v}
              {session.pinned === v && (
                <PushPin size={11} weight="fill" aria-label="pinned" />
              )}
            </button>
          ))}
        </div>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: "none",
          }}
        >
          {viewVersion > 1 && (
            <label
              style={{
                ...css.muted,
                display: "flex",
                gap: 4,
                alignItems: "center",
              }}
            >
              <input
                type="checkbox"
                checked={showChanges}
                onChange={(e) => setShowChanges(e.target.checked)}
              />{" "}
              Show changes
            </label>
          )}
          {onPin && viewVersion > 0 && (
            <Button
              size="xs"
              variant={pinned ? "secondary" : "outline"}
              icon={<PushPin />}
              onClick={() => onPin(viewVersion)}
              disabled={locked || streamingThis || pinned || props.creating}
            >
              {pinned ? "Pinned" : `Pin v${viewVersion}`}
            </Button>
          )}
        </span>
      </header>
      {summary && (
        <div style={{ ...css.muted, padding: "8px 20px 0" }}>
          v{viewVersion}: {summary}
        </div>
      )}
      <article style={css.doc}>
        {!text && props.streamingText === undefined && (
          <p style={css.muted}>
            No draft yet. Send the Drafter a message to get one.
          </p>
        )}
        {text.split("\n\n").map((p, i) => {
          const heading = headingText(p);
          return heading !== undefined ? (
            <h3
              key={i}
              style={{ ...css.docH, ...(changed.has(i) ? css.changed : {}) }}
            >
              {heading}
            </h3>
          ) : (
            <p
              key={i}
              style={{
                margin: "0 0 14px",
                whiteSpace: "pre-wrap",
                ...(changed.has(i) ? css.changed : {}),
              }}
            >
              {p}
            </p>
          );
        })}
        {streamingThis && props.writing && <span style={css.caret}>▍</span>}
      </article>
      {session.handoff ? (
        <HandedOffFooter handoff={session.handoff} />
      ) : (
        onCreate && (
          <footer style={{ ...css.paneFoot, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Button
                variant="primary"
                size="sm"
                icon={<UploadSimple />}
                disabled={createDisabled}
                onClick={onCreate}
              >
                {props.creating ? "Creating…" : "Create EmDash draft"}
                {session.pinned && !props.creating
                  ? ` from v${session.pinned}`
                  : ""}
              </Button>
              <span style={css.muted}>{createNote}</span>
            </div>
            {props.createError && (
              <div role="alert" style={css.problem}>
                {props.createError}
              </div>
            )}
          </footer>
        )
      )}
    </>
  );
}

/** What the hand-off did, and the way to the post. The session is read-only now. */
function HandedOffFooter({ handoff }: { handoff: Handoff }) {
  const file = `blog-drafts/${handoff.slug}.md`;
  return (
    <footer style={{ ...css.paneFoot, display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <CheckCircle size={16} color="var(--color-kumo-success)" />
        <strong style={{ fontSize: 13, color: "var(--text-color-kumo-strong)" }}>
          In EmDash as {handoff.slug}
        </strong>
        <a
          href={`/_emdash/admin/content/posts/${encodeURIComponent(handoff.postId)}`}
          style={{ ...css.link, marginLeft: "auto", fontSize: 13 }}
        >
          Open in editor <ArrowSquareOut size={12} />
        </a>
      </div>
      <span style={css.muted}>
        {handoff.firstDraft === "written"
          ? `Saved to ${file}.`
          : `${file} already existed and was kept.`}{" "}
        Finish and publish the post in the editor.
      </span>
    </footer>
  );
}

function ThreadPane(props: {
  session: Session;
  /** The round whose replies are streaming. */
  liveRoundId?: number;
  /** What each agent has streamed in the live round, and who has ended. */
  live?: Live;
  streaming: boolean;
  target: Target;
  setTarget: (t: Target) => void;
  targets: string[];
  /** The "everyone" option in Send to; none when there's one agent. */
  allLabel?: string;
  /** Where Send sends your words, shown beside it. */
  sendNotice?: string;
  /** Why the last send failed, if it did. */
  problem?: string;
  message: string;
  setMessage: (m: string) => void;
  onSend: () => void;
  onStop: () => void;
  onView: (v: number) => void;
  /** Pinning; its buttons stay hidden without this. */
  onPin?: (v: number) => void;
  /** Handed off: nothing can be sent or pinned. */
  locked?: boolean;
  /** The hand-off is running: pins wait for it. */
  handingOff?: boolean;
}) {
  const { session, onPin, locked } = props;
  const scroller = React.useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const shapingPhase = session.phase === "shaping";
  const lastId = session.rounds[session.rounds.length - 1]?.id;

  // Keep the newest message in view as rounds arrive and stream.
  React.useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session.rounds.length, props.streaming]);

  return (
    <section style={css.pane} aria-label="Conversation">
      <header style={css.paneHead}>
        <strong
          style={{ fontSize: 13, color: "var(--text-color-kumo-strong)" }}
        >
          Conversation
        </strong>
        <span style={css.muted}>{session.rounds.length} rounds</span>
      </header>
      <div ref={scroller} style={css.thread}>
        {session.rounds.map((r) => {
          const isLatest = r.id === lastId;
          return (
            <div key={r.id} style={{ display: "grid", gap: 8 }}>
              {r.user && (
                <div style={css.userMsg}>
                  <div style={{ ...css.muted, fontSize: 11 }}>
                    You →{" "}
                    {r.user.target === "all"
                      ? shapingPhase
                        ? "Clio and the Skeptic"
                        : "Whole panel"
                      : agentName(r.user.target)}
                  </div>
                  {r.user.text}
                </div>
              )}
              {r.replies
                .filter(
                  (x) =>
                    isLatest ||
                    expanded[`round:${r.id}`] ||
                    x.agentId === "drafter",
                )
                .map((x) => {
                  const a = agents.find((g) => g.id === x.agentId)!;
                  const key = `${r.id}:${x.agentId}`;
                  const liveRound = r.id === props.liveRoundId;
                  const live =
                    liveRound &&
                    !props.live?.ended.includes(x.agentId as AgentId);
                  const isDraft =
                    x.agentId === "drafter" && x.version !== undefined;
                  const body = liveRound
                    ? (props.live?.texts[x.agentId as AgentId] ?? x.text)
                    : x.text;
                  const open = expanded[key] ?? isLatest;
                  return (
                    <div key={key} style={css.msg(a.color)}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          minWidth: 0,
                        }}
                      >
                        <span style={css.dot(a.color)} />
                        <strong style={{ fontSize: 13 }}>{a.name}</strong>
                        <span
                          style={{
                            ...css.muted,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            flex: 1,
                            ...(x.error !== undefined ? css.problem : {}),
                          }}
                          title={x.error}
                        >
                          {isDraft
                            ? live
                              ? `writing v${x.version}…`
                              : liveRound
                                ? `finished v${x.version}, saving…`
                                : `wrote v${x.version}${x.summary ? ` · ${x.summary}` : ""}`
                            : live
                              ? "writing…"
                              : x.stopped
                                ? "stopped"
                                : x.error !== undefined
                                  ? `failed: ${x.error}`
                                  : x.summary}
                        </span>
                        {!liveRound && !isDraft && !locked && (
                          <button
                            style={css.iconBtn}
                            onClick={() => props.setTarget(x.agentId)}
                            title={`Reply to ${a.name}`}
                          >
                            <ArrowBendUpLeft size={13} />
                          </button>
                        )}
                      </div>
                      {isDraft ? (
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          {!liveRound && (
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={<Eye />}
                              onClick={() => props.onView(x.version!)}
                            >
                              View
                            </Button>
                          )}
                          {onPin && (
                            <Button
                              size="xs"
                              variant={
                                session.pinned === x.version
                                  ? "secondary"
                                  : "ghost"
                              }
                              icon={<PushPin />}
                              onClick={() => onPin(x.version!)}
                              disabled={
                                liveRound ||
                                locked ||
                                props.handingOff ||
                                session.pinned === x.version
                              }
                              aria-label={
                                session.pinned === x.version
                                  ? `v${x.version} pinned`
                                  : `Pin v${x.version}`
                              }
                            >
                              {session.pinned === x.version ? "Pinned" : "Pin"}
                            </Button>
                          )}
                          {live && <span style={css.muted}>writing…</span>}
                        </div>
                      ) : body ? (
                        <>
                          <div
                            style={{
                              ...css.msgBody,
                              ...(open ? {} : css.clamp),
                            }}
                          >
                            {body}
                          </div>
                          {body.length > 160 && (
                            <button
                              style={css.moreBtn}
                              onClick={() =>
                                setExpanded((e) => ({ ...e, [key]: !open }))
                              }
                            >
                              {open ? "Show less" : "Show more"}
                            </button>
                          )}
                        </>
                      ) : null}
                    </div>
                  );
                })}
              {!isLatest &&
                !expanded[`round:${r.id}`] &&
                r.replies.some((x) => x.agentId !== "drafter") && (
                  <button
                    style={{
                      ...css.moreBtn,
                      justifySelf: "start",
                      color: "var(--text-color-kumo-subtle)",
                    }}
                    onClick={() =>
                      setExpanded((e) => ({ ...e, [`round:${r.id}`]: true }))
                    }
                  >
                    {r.replies
                      .filter((x) => x.agentId !== "drafter")
                      .map((x) => agentName(x.agentId))
                      .join(", ")}{" "}
                    commented ·{" "}
                    <span style={{ color: "var(--text-color-kumo-link)" }}>
                      Show
                    </span>
                  </button>
                )}
            </div>
          );
        })}
      </div>
      <footer style={{ ...css.paneFoot, display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select
            value={props.target}
            onChange={(e) => props.setTarget(e.target.value)}
            style={css.select}
            aria-label="Send to"
            disabled={locked}
          >
            {props.allLabel && <option value="all">{props.allLabel}</option>}
            {props.targets.map((id) => (
              <option key={id} value={id}>
                {agentName(id)}
              </option>
            ))}
          </select>
          {locked ? (
            <span style={css.muted}>{LOCKED_NOTICE}</span>
          ) : (
            props.sendNotice && (
              <span style={css.muted}>{props.sendNotice}</span>
            )
          )}
          {!locked && (
            <span style={{ ...css.muted, marginLeft: "auto", flex: "none" }}>
              ⌘↵ to send
            </span>
          )}
        </div>
        {props.problem && (
          <div role="alert" style={css.problem}>
            {props.problem}
          </div>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
          <textarea
            value={props.message}
            onChange={(e) => props.setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) props.onSend();
            }}
            placeholder={
              locked
                ? LOCKED_NOTICE
                : shapingPhase
                  ? 'Try: "It\'s for engineering leads" · "Punchier title options" · "Tighten the point"'
                  : 'Try: "Lead with the hook" · "Add a concrete example" · "Tighten it up"'
            }
            aria-label="Message"
            disabled={locked}
            rows={2}
            style={{ ...css.textarea, resize: "none" }}
          />
          {props.streaming ? (
            <Button
              variant="secondary"
              icon={<Stop />}
              onClick={props.onStop}
              aria-label="Stop"
            >
              Stop
            </Button>
          ) : (
            <Button
              variant="primary"
              icon={<PaperPlaneRight />}
              disabled={locked || !props.message.trim()}
              onClick={props.onSend}
              aria-label="Send"
            />
          )}
        </div>
      </footer>
    </section>
  );
}

function ProposalCard(props: {
  session: Session;
  item: GardenItem;
  withNotes: boolean;
  setWithNotes: (v: boolean) => void;
  notes: string[];
  onEdit: (f: Field, v: string) => void;
  onWrite: () => void;
  disabled: boolean;
}) {
  const { session, item } = props;
  const preview = gardenPreview(
    item,
    session.proposal,
    props.withNotes ? props.notes : null,
    TODAY,
  );
  return (
    <div style={{ ...css.card, borderColor: "var(--color-kumo-brand)" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span style={css.eyebrow}>Proposed for the garden file</span>
        <span style={css.muted}>
          Agents update this each round. Edit any field yourself.
        </span>
      </div>
      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        {FIELDS.map((f) => {
          const changed = session.changed.includes(f);
          const edited = session.edited.includes(f);
          return (
            <label
              key={f}
              style={{
                display: "grid",
                gridTemplateColumns: "90px 1fr",
                gap: 12,
                alignItems: "start",
              }}
            >
              <span
                style={{
                  ...css.dt,
                  paddingTop: 8,
                  display: "grid",
                  gap: 4,
                  fontSize: 14,
                }}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
                {changed && (
                  <span
                    style={{
                      fontSize: 11,
                      color: "var(--text-color-kumo-warning)",
                    }}
                  >
                    updated
                  </span>
                )}
                {edited && (
                  <span
                    style={{
                      fontSize: 11,
                      color: "var(--text-color-kumo-info)",
                    }}
                  >
                    edited by you
                  </span>
                )}
              </span>
              <textarea
                rows={f === "title" ? 1 : 2}
                value={session.proposal[f]}
                onChange={(e) => props.onEdit(f, e.target.value)}
                placeholder={`No ${f} yet`}
                style={{
                  ...css.textarea,
                  borderColor: changed
                    ? "var(--color-kumo-warning)"
                    : edited
                      ? "var(--color-kumo-info)"
                      : undefined,
                  resize: "none",
                }}
              />
            </label>
          );
        })}
      </div>
      <label
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          marginTop: 12,
          fontSize: 13,
          color: "var(--text-color-kumo-default)",
        }}
      >
        <input
          type="checkbox"
          checked={props.withNotes}
          onChange={(e) => props.setWithNotes(e.target.checked)}
        />
        Add the conversation as shaping notes ({props.notes.length})
      </label>
      <details style={{ marginTop: 10 }}>
        <summary style={{ cursor: "pointer", ...css.muted }}>
          Preview what gets written to digital-garden/{item.slug}.md
        </summary>
        <pre
          style={{
            ...css.card,
            marginTop: 8,
            fontSize: 12,
            whiteSpace: "pre-wrap",
            fontFamily: "ui-monospace, monospace",
            color: "var(--text-color-kumo-default)",
          }}
        >
          {preview.text}
        </pre>
      </details>
      <div
        style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}
      >
        <Button
          variant="primary"
          icon={<CheckCircle />}
          onClick={props.onWrite}
          disabled={props.disabled}
        >
          {preview.complete ? "Write to garden file" : "Save progress"}
        </Button>
        <span style={css.muted}>
          {preview.complete
            ? "Sets the idea to ready."
            : "Title, point and audience are all needed for ready. Saving keeps it as a seed or growing."}
        </span>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <span title={statusHelp[status]} style={{ flex: "none" }}>
      <Badge variant={statusVariant[status]}>{status}</Badge>
    </span>
  );
}

function StatusLegend() {
  return (
    <div
      style={{
        marginTop: 14,
        paddingTop: 10,
        borderTop: "1px solid var(--color-kumo-line)",
      }}
    >
      <div style={{ ...css.eyebrow, marginBottom: 8 }}>How an idea moves</div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 4,
        }}
      >
        {statusOrder.map((s, i) => (
          <React.Fragment key={s}>
            <StatusBadge status={s} />
            {i < statusOrder.length - 1 && <span style={css.muted}>→</span>}
          </React.Fragment>
        ))}
      </div>
      <p style={{ ...css.muted, margin: "8px 0 0" }}>
        Hover a status for what it means. Shaping takes a seed to ready.
      </p>
    </div>
  );
}

function Steps({
  phase,
  shaping,
  compact,
}: {
  phase: Phase;
  shaping: boolean;
  compact?: boolean;
}) {
  const steps = ["Shape", "Draft", "Finish in editor"];
  const current =
    phase === "handedOff"
      ? 2
      : phase === "drafting" || (!shaping && phase === "idle")
        ? 1
        : 0;
  return (
    <ol
      style={{
        display: "flex",
        gap: compact ? 4 : 8,
        listStyle: "none",
        margin: 0,
        padding: 0,
        fontSize: compact ? 12 : 13,
        flex: "none",
      }}
    >
      {steps.map((s, i) => (
        <li
          key={s}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: compact ? "2px 8px" : "4px 10px",
            borderRadius: 999,
            border: "1px solid var(--color-kumo-line)",
            background:
              i === current ? "var(--color-kumo-tint)" : "transparent",
            color:
              i <= current
                ? "var(--text-color-kumo-strong)"
                : "var(--text-color-kumo-subtle)",
          }}
        >
          {i < current ? (
            <CheckCircle size={14} />
          ) : (
            <span style={{ ...css.muted, fontSize: 12 }}>{i + 1}</span>
          )}
          {s}
        </li>
      ))}
    </ol>
  );
}

