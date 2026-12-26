// The Writing Studio page. Garden ideas, drafts and sessions come from the
// dev-only /__studio middleware, where Clio and the Skeptic shape an idea,
// the panel (the Drafter, Clio, the Editor and the Skeptic) drafts it
// through the Claude Agent SDK, and the hand-off creates the EmDash draft.
import { Badge, Button } from "@cloudflare/kumo";
import {
  ArrowBendUpLeft,
  ArrowSquareOut,
  Circle,
  CircleNotch,
  Minus,
  XCircle,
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
  FIELDS,
  SHAPER_FIELDS,
  SHAPER_IDS,
  type AgentId,
  type DraftItem,
  type Field,
  type GardenEntry,
  type GardenItem,
  type Handoff,
  type HandoffStep,
  type HandoffStepId,
  type HandoffStepState,
  type SessionView,
  HANDOFF_STEPS,
  PR_STEPS,
  STEP_LABELS,
  type ShapingFields,
  type Status,
  type Target,
  type TargetInfo,
} from "../server/types.ts";
import { splitChangeNote } from "../shared/draft.ts";
import {
  cleanField,
  localDate,
  shapeGardenFile,
  splitProposal,
  type ShapedFile,
} from "../shared/garden.ts";
import { agents } from "./agents";
import {
  beginDrafting,
  getDrafts,
  getEmDashDrafts,
  getGarden,
  getGardenFile,
  getProgress,
  getSession,
  getTarget,
  handOff,
  pinVersion,
  retryPr,
  sendTurn,
  startSession,
  stopTurn,
  StudioApiError,
  writeShape,
} from "./api";
import {
  draftingSession,
  emptySession,
  shapingSession,
  type Phase,
  type Round,
  type Session,
} from "./session";
import { css } from "./styles";

const FIRST_MESSAGE = "Write the first draft.";
const FIRST_SHAPING_MESSAGE = "Help me shape this idea.";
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

/** The hand-off or a shaping write for an idea: running, or its last failure. */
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
/** "title", "point and audience", "title, point and audience". */
const missingFields = (g: GardenItem) => {
  const missing = FIELDS.filter((f) => !g[f]);
  return missing.length > 1
    ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`
    : (missing[0] ?? "");
};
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
  /** The EmDash the studio targets (or why none is set up), or why that couldn't be read. */
  const [emdashTarget, setEmdashTarget] = React.useState<TargetInfo | null>(
    null,
  );
  const [targetError, setTargetError] = React.useState<string | null>(null);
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
  /** Each shaping idea's garden file as last read, for the card and its preview. */
  const [files, setFiles] = React.useState<Record<string, string>>({});
  /** What Adam typed in each idea's card. It wins over the agents' values until they change that field. */
  const [edits, setEdits] = React.useState<
    Record<string, Partial<ShapingFields>>
  >({});
  /** A first-draft PR retry running, or why the last one couldn't run, for each idea. */
  const [prRetries, setPrRetries] = React.useState<
    Record<string, HandoffState>
  >({});
  /** The steps of each idea's running hand-off or PR retry, as last polled. */
  const [progress, setProgress] = React.useState<Record<string, HandoffStep[]>>(
    {},
  );
  const [shapeWrites, setShapeWrites] = React.useState<
    Record<string, HandoffState>
  >({});
  const [starting, setStarting] = React.useState(false);
  const [target, setTarget] = React.useState<Target>("all");
  const [message, setMessage] = React.useState("");
  const [withNotes, setWithNotes] = React.useState(true);
  const [listOpen, setListOpen] = React.useState(false);
  const [viewVersion, setViewVersion] = React.useState<number | null>(null);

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
  const writeState = selected ? shapeWrites[selected.slug] : undefined;
  const prRetry = selected ? prRetries[selected.slug] : undefined;
  const steps = selected ? progress[selected.slug] : undefined;
  /** The idea whose hand-off or PR retry is running, polled for its steps. */
  const polling =
    selected && (handoffState?.busy || prRetry?.busy) ? selected.slug : null;

  React.useEffect(() => {
    if (!polling) return;
    let stopped = false;
    const tick = async () => {
      try {
        const { steps: now } = await getProgress(polling);
        // None before the server starts or after it ends: keep what shows.
        if (!stopped && now.length) {
          setProgress((all) => ({ ...all, [polling]: now }));
        }
      } catch {
        // Progress is only for show; the request's own answer says how it went.
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [polling]);

  const showSteps = (slug: string, ids: readonly HandoffStepId[]) =>
    setProgress((all) => ({ ...all, [slug]: startingSteps(ids) }));
  const clearSteps = (slug: string) =>
    setProgress(({ [slug]: _, ...rest }) => rest);
  const fileText = selected ? files[selected.slug] : undefined;
  const edit: Partial<ShapingFields> = selected
    ? (edits[selected.slug] ?? {})
    : {};
  /** The card as it shows: Adam's typing over what the file and the proposals make it. */
  const card: ShapingFields | undefined = session
    ? {
        title: edit.title ?? session.proposal.title,
        point: edit.point ?? session.proposal.point,
        audience: edit.audience ?? session.proposal.audience,
      }
    : undefined;
  const edited = FIELDS.filter((f) => edit[f] !== undefined);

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
  }, [loadGarden]);

  /** The target and its drafts, read again whenever the page comes back into view: .dev.vars may have changed. */
  React.useEffect(() => {
    const loadTarget = () => {
      getTarget().then(
        (t) => {
          setEmdashTarget(t);
          setTargetError(null);
        },
        (err) => setTargetError(errorText(err)),
      );
      getEmDashDrafts().then(
        (drafts) => {
          setEmdashDrafts(drafts);
          setEmdashError(null);
        },
        (err) => {
          setEmdashDrafts([]);
          setEmdashError(
            // The studio's own reasons name the EmDash (or what to set up).
            err instanceof StudioApiError && (err.status === 412 || err.status === 502)
              ? err.message
              : `Couldn't load EmDash drafts: ${errorText(err)}`,
          );
        },
      );
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") loadTarget();
    };
    loadTarget();
    window.addEventListener("focus", loadTarget);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", loadTarget);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  /**
   * Loads the idea's session from disk into the page. A shaping session
   * reads the garden file too: the card starts from it.
   */
  const loadSession = async (item: GardenItem): Promise<Session | null> => {
    try {
      const view = await getSession(item.slug);
      if (!view) {
        throw new Error(
          `The session for ${item.slug} is missing from .studio/sessions/.`,
        );
      }
      let s: Session;
      if (view.session.phase === "shaping") {
        const text = await getGardenFile(item.slug);
        setFiles((all) => ({ ...all, [item.slug]: text }));
        s = shapingSession(item, view, text);
      } else {
        s = draftingSession(item, view);
      }
      setSessions((all) => ({ ...all, [item.slug]: s }));
      return s;
    } catch (err) {
      setProblem(item.slug, `Couldn't open the session: ${errorText(err)}`);
      return null;
    }
  };

  // Opening an idea that has a session (shaping, drafting or in EmDash), or
  // reloading with one open, shows that session with every earlier turn.
  const hasSession =
    selected?.status === "drafting" ||
    selected?.status === "in EmDash" ||
    selected?.shaping === true;
  const openSlug = selected && hasSession ? selected.slug : null;
  const openPhase = openSlug ? sessions[openSlug]?.phase : undefined;
  const opened =
    openPhase === "drafting" ||
    openPhase === "handedOff" ||
    openPhase === "shaping";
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

  /**
   * Sends one message and streams each reply into its own turn. Drafting:
   * to the whole panel or one agent, and the Drafter's reply streams into
   * the draft pane too. Shaping (with `card`): to Clio and the Skeptic or
   * one of them, with the card as it shows.
   */
  const panelTurn = async (
    item: GardenItem,
    text: string,
    target: Target,
    card?: ShapingFields,
  ) => {
    const slug = item.slug;
    const shaping = card !== undefined;
    const team = shaping ? SHAPER_IDS : AGENT_IDS;
    const targets: AgentId[] = target === "all" ? [...team] : [target];
    setProblem(slug, null);
    setLive((l) => ({ ...l, [slug]: { targets, texts: {}, ended: [] } }));
    setSessions((all) => {
      const s = all[slug];
      if (!s) return all;
      const round: Round = {
        id: s.rounds.length + 1,
        kind: shaping ? "shaping" : "drafting",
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
    const handlers = {
      onDelta: (agent: AgentId, t: string) =>
        change((l) => ({
          ...l,
          texts: { ...l.texts, [agent]: (l.texts[agent] ?? "") + t },
        })),
      onReset: (agent: AgentId) =>
        change((l) => ({ ...l, texts: { ...l.texts, [agent]: "" } })),
      onReply: (reply: { agent: AgentId }) =>
        change((l) => ({ ...l, ended: [...l.ended, reply.agent] })),
    };
    const end = card
      ? await sendTurn(slug, text, target, handlers, { card })
      : await sendTurn(slug, text, target, handlers);
    // Keep the streamed text up until the saved turns load, so the panes
    // don't fall back to the previous version in between.
    const loaded = await loadSession(item);
    setLive(({ [slug]: _, ...rest }) => rest);
    // A field the round changed takes the agent's value over Adam's typing.
    if (shaping && loaded?.changed.length) {
      setEdits((all) => {
        const mine = { ...all[slug] };
        for (const f of loaded.changed) delete mine[f];
        return { ...all, [slug]: mine };
      });
    }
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
      await panelTurn(item, FIRST_MESSAGE, "all");
    } catch (err) {
      setProblem(item.slug, `Couldn't start drafting: ${errorText(err)}`);
    } finally {
      setStarting(false);
    }
  };

  /**
   * Starts shaping an idea that's missing a title, point or audience: a
   * shaping session, then Clio and the Skeptic's first round on the card.
   */
  const startShaping = async () => {
    if (!selected || starting) return;
    const item = selected;
    setStarting(true);
    setProblem(item.slug, null);
    try {
      let view: SessionView;
      try {
        view = await startSession(item.slug, "shaping");
      } catch (err) {
        // Started elsewhere (another tab, say): open that session instead.
        if (!(err instanceof StudioApiError && err.status === 409)) throw err;
        await loadSession(item);
        void loadGarden();
        return;
      }
      const text = await getGardenFile(item.slug);
      const s = shapingSession(item, view, text);
      setFiles((all) => ({ ...all, [item.slug]: text }));
      setSessions((all) => ({ ...all, [item.slug]: s }));
      setEdits(({ [item.slug]: _, ...rest }) => rest);
      void loadGarden();
      setStarting(false);
      setTarget("all");
      await panelTurn(item, FIRST_SHAPING_MESSAGE, "all", s.proposal);
    } catch (err) {
      setProblem(item.slug, `Couldn't start shaping: ${errorText(err)}`);
      // The session may exist even though its first round didn't run.
      void loadGarden();
    } finally {
      setStarting(false);
    }
  };

  /** Moves a shaped idea's session on to drafting and runs the panel. */
  const draftShaped = async () => {
    if (!selected || starting) return;
    const item = selected;
    setStarting(true);
    setProblem(item.slug, null);
    setViewVersion(null);
    try {
      let view: SessionView;
      try {
        view = await beginDrafting(item.slug);
      } catch (err) {
        // Switched elsewhere (another tab, say): open the session as it is.
        if (!(err instanceof StudioApiError && err.status === 409)) throw err;
        await loadSession(item);
        void loadGarden();
        return;
      }
      setSessions((all) => ({
        ...all,
        [item.slug]: draftingSession(item, view),
      }));
      setEdits(({ [item.slug]: _, ...rest }) => rest);
      void loadGarden();
      setStarting(false);
      setTarget("all");
      await panelTurn(item, FIRST_MESSAGE, "all");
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
    showSteps(slug, HANDOFF_STEPS);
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
    } finally {
      clearSteps(slug);
    }
  };

  /** Runs the first-draft PR step again; the session's handoff records how it went. */
  const retryDraftPr = async () => {
    if (!selected || prRetries[selected.slug]?.busy) return;
    const item = selected;
    const slug = item.slug;
    setPrRetries((r) => ({ ...r, [slug]: { busy: true } }));
    showSteps(slug, PR_STEPS);
    try {
      const view = await retryPr(slug);
      setSessions((all) => ({ ...all, [slug]: draftingSession(item, view) }));
      setPrRetries(({ [slug]: _, ...rest }) => rest);
    } catch (err) {
      setPrRetries((r) => ({
        ...r,
        [slug]: { busy: false, error: errorText(err) },
      }));
    } finally {
      clearSteps(slug);
    }
  };

  const send = () => {
    const text = message.trim();
    if (!text || streaming || !selected || !session || !card) return;
    if (session.phase === "handedOff") return;
    setViewVersion(null);
    setMessage("");
    if (session.phase === "shaping") {
      const to: Target = target === "clio" || target === "skeptic" ? target : "all";
      void panelTurn(selected, text, to, card);
      return;
    }
    if (session.phase === "drafting") void panelTurn(selected, text, target);
  };

  const editField = (f: Field, value: string) => {
    if (!selected) return;
    const slug = selected.slug;
    setEdits((all) => ({ ...all, [slug]: { ...all[slug], [f]: value } }));
  };

  /** Writes the card to the garden file, as the preview shows it. */
  const writeToGarden = async (preview: string) => {
    if (!selected || !card || shapeWrites[selected.slug]?.busy) return;
    const item = selected;
    const slug = item.slug;
    setShapeWrites((w) => ({ ...w, [slug]: { busy: true } }));
    try {
      const result = await writeShape(slug, { ...card, notes: withNotes, preview });
      const next = isIdea(result.item) ? result.item : item;
      setFiles((all) => ({ ...all, [slug]: result.text }));
      setSessions((all) => ({
        ...all,
        [slug]: shapingSession(next, result.view, result.text),
      }));
      setEdits(({ [slug]: _, ...rest }) => rest);
      setShapeWrites(({ [slug]: _, ...rest }) => rest);
      if (isIdea(result.item)) {
        setGarden((gs) => (gs ?? []).map((g) => (g.slug === slug ? next : g)));
      } else {
        void loadGarden();
      }
    } catch (err) {
      setShapeWrites((w) => ({
        ...w,
        [slug]: { busy: false, error: errorText(err) },
      }));
      // The file or the session changed since the preview: show them as they are now.
      await loadSession(item);
    }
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
  // The write as it would happen now, computed the way the middleware will.
  let preview: ShapedFile | undefined;
  let previewError: string | undefined;
  if (session?.phase === "shaping" && card && fileText !== undefined) {
    try {
      preview = shapeGardenFile(fileText, card, {
        notes: withNotes ? session.notes : [],
        today: localDate(),
      });
    } catch (err) {
      previewError = errorText(err);
    }
  }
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
                      {g.shaping ? " · shaping…" : ""}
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
            {emdashError && <li style={css.problem}>{emdashError}</li>}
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
              <TargetLabel target={emdashTarget} error={targetError} />
            </div>
            {emdashTarget?.problem && (
              <p role="status" style={{ ...css.problem, margin: "6px 0 0" }}>
                {emdashTarget.problem}
              </p>
            )}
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
              target={emdashTarget}
              targetError={targetError}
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
                {session.phase === "shaping" && card ? (
                  <div>
                    <ProposalCard
                      item={selected}
                      card={card}
                      changed={session.changed.filter(
                        (f) => !edited.includes(f),
                      )}
                      edited={edited}
                      onEdit={editField}
                      withNotes={withNotes}
                      setWithNotes={setWithNotes}
                      notes={session.notes.length}
                      preview={preview}
                      previewError={previewError}
                      onWrite={(text) => void writeToGarden(text)}
                      busy={streaming}
                      writing={writeState?.busy ?? false}
                      writeError={writeState?.error}
                      ready={!needsShaping(selected)}
                      starting={starting}
                      onStartDrafting={() => void draftShaped()}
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
                    onRetryPr={() => void retryDraftPr()}
                    retryingPr={prRetry?.busy ?? false}
                    retryPrError={prRetry?.error}
                    steps={steps}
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
                targets={session.phase === "shaping" ? SHAPER_IDS : AGENT_IDS}
                allLabel={
                  session.phase === "shaping"
                    ? "Clio and the Skeptic"
                    : "Whole panel"
                }
                sendNotice={
                  drafting
                    ? "Sends your message and the draft to Anthropic."
                    : session.phase === "shaping"
                      ? "Sends your message, the idea and the card to Anthropic."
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
            <Steps
              phase={session.phase}
              shaping={needsShaping(selected) || session.phase === "shaping"}
            />
            <IdeaCard item={selected} status={selected.status} />
            {session.phase === "idle" && (
              <div style={css.card}>
                {hasSession ? (
                  <p style={{ ...css.dd, fontSize: 14, margin: 0 }}>
                    {problem ??
                      `Opening the ${selected.shaping ? "shaping" : "drafting"} session…`}
                  </p>
                ) : (
                  <>
                    {needsShaping(selected) ? (
                      <>
                        <p style={{ ...css.dd, fontSize: 14, margin: 0 }}>
                          This idea is missing a {missingFields(selected)}.
                          Shape it with Clio and the Skeptic before drafting.
                        </p>
                        <ShaperRoster />
                        <StartRow
                          icon={<NotePencil />}
                          label={starting ? "Starting…" : "Start shaping"}
                          disabled={starting}
                          onClick={() => void startShaping()}
                        />
                      </>
                    ) : (
                      <>
                        <PanelRoster />
                        <StartRow
                          icon={<Sparkle />}
                          label={starting ? "Starting…" : "Start drafting"}
                          disabled={starting}
                          onClick={() => void startDrafting()}
                        />
                      </>
                    )}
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

/** Who shapes an idea before drafting, and the fields each proposes. */
function ShaperRoster() {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={css.eyebrow}>Shapers</div>
      <ul
        aria-label="Shapers"
        style={{ ...css.chips, listStyle: "none", padding: 0, marginBottom: 0 }}
      >
        {agents
          .filter((a) => (SHAPER_IDS as readonly string[]).includes(a.id))
          .map((a) => (
            <li
              key={a.id}
              style={{ ...css.chip(true, a.color), cursor: "default" }}
            >
              <span style={css.dot(a.color)} />
              <span style={{ fontWeight: 600 }}>{a.name}</span>
              <span style={css.muted}>
                {a.model} ·{" "}
                {SHAPER_FIELDS[a.id as (typeof SHAPER_IDS)[number]].join(
                  " and ",
                )}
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
  target: TargetInfo | null;
  targetError: string | null;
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
      <TargetLabel target={props.target} error={props.targetError} />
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
  /** Retries the first-draft PR after it failed to open. */
  onRetryPr?: () => void;
  retryingPr?: boolean;
  /** Why the last Retry couldn't run, from the server. */
  retryPrError?: string;
  /** The running hand-off's or PR retry's steps. */
  steps?: HandoffStep[];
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
        <HandedOffFooter
          handoff={session.handoff}
          onRetryPr={props.onRetryPr}
          retryingPr={props.retryingPr ?? false}
          retryPrError={props.retryPrError}
          steps={props.retryingPr ? props.steps : undefined}
        />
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
              {!(props.creating && props.steps) && (
                <span style={css.muted}>{createNote}</span>
              )}
            </div>
            {props.creating && props.steps && <StepList steps={props.steps} />}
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

/** The steps before the first poll answers: all pending, the first one running. */
function startingSteps(ids: readonly HandoffStepId[]): HandoffStep[] {
  return ids.map((id, i) => ({
    id,
    label: STEP_LABELS[id],
    state: i === 0 ? "running" : "pending",
  }));
}

const STATE_TEXT: Record<HandoffStepState, string> = {
  pending: "waiting",
  running: "in progress",
  done: "done",
  skipped: "skipped",
  failed: "failed",
};

const srOnly: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

/** The spinner turns; it stays still under prefers-reduced-motion. */
const SPIN_CSS = `@keyframes ws-step-spin{to{transform:rotate(360deg)}}.ws-step-spin{animation:ws-step-spin 1s linear infinite}@media (prefers-reduced-motion: reduce){.ws-step-spin{animation:none}}`;

function StepIcon({ state }: { state: HandoffStepState }) {
  switch (state) {
    case "running":
      return <CircleNotch size={14} className="ws-step-spin" aria-hidden />;
    case "done":
      return (
        <CheckCircle size={14} color="var(--color-kumo-success)" aria-hidden />
      );
    case "failed":
      return (
        <XCircle size={14} color="var(--text-color-kumo-danger)" aria-hidden />
      );
    case "skipped":
      return <Minus size={14} aria-hidden />;
    default:
      return <Circle size={14} aria-hidden />;
  }
}

/** The hand-off's or PR retry's steps, one line each, read out as they change. */
function StepList({ steps }: { steps: HandoffStep[] }) {
  return (
    <>
      <style>{SPIN_CSS}</style>
      <ol
        aria-live="polite"
        aria-label="Progress"
        style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}
      >
        {steps.map((step) => {
          const quiet = step.state === "pending" || step.state === "skipped";
          const shown = step.state === "skipped" || step.state === "failed";
          return (
            <li
              key={step.id}
              style={{
                display: "flex",
                gap: 6,
                alignItems: "center",
                fontSize: 12,
                position: "relative",
                color: quiet
                  ? "var(--text-color-kumo-subtle)"
                  : step.state === "failed"
                    ? "var(--text-color-kumo-danger)"
                    : "var(--text-color-kumo-strong)",
              }}
            >
              <StepIcon state={step.state} />
              <span>{step.label}</span>
              <span style={shown ? undefined : srOnly}>
                {shown ? `(${STATE_TEXT[step.state]})` : `: ${STATE_TEXT[step.state]}`}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * What the hand-off did, the way to the post, and the first-draft PR (or why
 * it didn't open, with Retry). The session is read-only now.
 */
function HandedOffFooter({
  handoff,
  onRetryPr,
  retryingPr,
  retryPrError,
  steps,
}: {
  handoff: Handoff;
  onRetryPr?: () => void;
  retryingPr: boolean;
  retryPrError?: string;
  steps?: HandoffStep[];
}) {
  const file = `blog-drafts/${handoff.slug}.md`;
  const pr = handoff.pr;
  return (
    <footer style={{ ...css.paneFoot, display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <CheckCircle size={16} color="var(--color-kumo-success)" />
        <strong style={{ fontSize: 13, color: "var(--text-color-kumo-strong)" }}>
          In EmDash as {handoff.slug}
        </strong>
        <a
          href={`${handoff.emdashUrl ?? ""}/_emdash/admin/content/posts/${encodeURIComponent(handoff.postId)}`}
          style={{ ...css.link, marginLeft: "auto", fontSize: 13 }}
        >
          Open in editor <ArrowSquareOut size={12} />
        </a>
      </div>
      <span style={css.muted}>
        {handoff.firstDraft === "written"
          ? `Saved to ${file}.`
          : `${file} already existed and was kept.`}{" "}
        {handoff.recovered && "Recovered the existing EmDash draft. "}
        Finish and publish the post in the editor.
      </span>
      {pr && "url" in pr && (
        <span style={css.muted}>
          <a href={pr.url} style={{ ...css.link, fontSize: 13 }}>
            Opened PR <ArrowSquareOut size={12} />
          </a>{" "}
          {pr.existing
            ? "It was already open for this branch."
            : "Merging it puts the first draft on main."}
        </span>
      )}
      {pr && "error" in pr && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ ...css.problem, flex: 1 }}>
            PR not opened: {pr.error}
          </span>
          {onRetryPr && (
            <Button
              variant="secondary"
              size="sm"
              disabled={retryingPr}
              onClick={onRetryPr}
            >
              {retryingPr ? "Retrying…" : "Retry"}
            </Button>
          )}
        </div>
      )}
      {steps && <StepList steps={steps} />}
      {retryPrError && (
        <div role="alert" style={css.problem}>
          Couldn't retry the PR: {retryPrError}
        </div>
      )}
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
  targets: readonly AgentId[];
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
                  const streamed = liveRound
                    ? props.live?.texts[x.agentId]
                    : undefined;
                  // A shaper's proposal block shows on the card, not in the thread.
                  const body =
                    streamed === undefined
                      ? x.text
                      : shapingPhase
                        ? splitProposal(x.agentId, streamed).reply
                        : streamed;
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
            onChange={(e) => props.setTarget(e.target.value as Target)}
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
  item: GardenItem;
  /** The card as it shows: Adam's typing over the agents' values. */
  card: ShapingFields;
  /** Fields the last round changed that Adam hasn't typed over. */
  changed: Field[];
  /** Fields Adam typed. */
  edited: Field[];
  onEdit: (f: Field, v: string) => void;
  withNotes: boolean;
  setWithNotes: (v: boolean) => void;
  /** How many shaping notes the write would append. */
  notes: number;
  /** The write as it would happen now; missing until the garden file loads. */
  preview?: ShapedFile;
  /** Why the preview can't be made: the file doesn't read. */
  previewError?: string;
  onWrite: (preview: string) => void;
  /** Clio and the Skeptic are replying. */
  busy: boolean;
  writing: boolean;
  /** The last write's failure, from the server. */
  writeError?: string;
  /** The garden file has a title, point and audience: drafting can start. */
  ready: boolean;
  starting: boolean;
  onStartDrafting: () => void;
}) {
  const { item, card, preview } = props;
  const complete = FIELDS.every((f) => cleanField(card[f]) !== "");
  const file = `digital-garden/${item.slug}.md`;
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
          const changed = props.changed.includes(f);
          const edited = props.edited.includes(f);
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
                value={card[f]}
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
        Add the conversation as shaping notes ({props.notes})
      </label>
      <details open style={{ marginTop: 10 }}>
        <summary style={{ cursor: "pointer", ...css.muted }}>
          What gets written to {file}
        </summary>
        <div
          aria-label="Preview"
          role="group"
          style={{
            ...css.card,
            marginTop: 8,
            fontSize: 12,
            color: "var(--text-color-kumo-default)",
          }}
        >
          {preview ? (
            <>
              <pre style={previewText}>{preview.front}</pre>
              <p style={{ ...css.muted, margin: "6px 0" }}>
                The rest of the file stays as it is.
              </p>
              {preview.appended && (
                <pre style={previewText}>{preview.appended}</pre>
              )}
            </>
          ) : props.previewError ? (
            <span style={css.problem}>
              Can't preview {file}: {props.previewError}
            </span>
          ) : (
            <span style={css.muted}>Reading {file}…</span>
          )}
        </div>
      </details>
      <div
        style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}
      >
        <Button
          variant="primary"
          icon={<CheckCircle />}
          onClick={() => preview && props.onWrite(preview.text)}
          disabled={!preview || props.busy || props.writing}
        >
          {props.writing
            ? "Writing…"
            : complete
              ? "Write to garden file"
              : "Save progress"}
        </Button>
        <span style={css.muted}>
          {props.busy
            ? "Wait for Clio and the Skeptic to finish."
            : complete
              ? "Sets the idea to ready."
              : "Title, point and audience are all needed for ready. Saving keeps its stage."}
        </span>
      </div>
      {props.writeError && (
        <div role="alert" style={{ ...css.problem, marginTop: 8 }}>
          {props.writeError}
        </div>
      )}
      {props.ready && (
        <div
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTop: "1px solid var(--color-kumo-line)",
          }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <CheckCircle size={16} color="var(--color-kumo-success)" />
            <strong
              style={{ fontSize: 13, color: "var(--text-color-kumo-strong)" }}
            >
              The idea is ready: it has a title, point and audience.
            </strong>
          </div>
          <StartRow
            icon={<Sparkle />}
            label={props.starting ? "Starting…" : "Start drafting"}
            disabled={props.starting || props.busy || props.writing}
            onClick={props.onStartDrafting}
          />
        </div>
      )}
    </div>
  );
}

const previewText: React.CSSProperties = {
  margin: 0,
  whiteSpace: "pre-wrap",
  fontFamily: "ui-monospace, monospace",
};

/** What the target label says: production names its host. */
function targetLabelText(target: TargetInfo | null, error: string | null) {
  if (error) return "EmDash: unknown";
  if (!target) return "EmDash: checking…";
  const named =
    target.kind === "local"
      ? "EmDash: local"
      : target.kind === "production" && target.origin
        ? `EmDash: production (${hostOf(target.origin)})`
        : undefined;
  if (!target.problem) return named ?? "EmDash: not set up";
  return named ? `${named}, not set up` : "EmDash: not set up";
}

const hostOf = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

/**
 * Which EmDash the hand-off and the Drafts tab use, always on show:
 * production as a warning, since that's the live site; local plainly;
 * nothing set up as an error, with the reason on hover.
 */
function TargetLabel({
  target,
  error,
}: {
  target: TargetInfo | null;
  error: string | null;
}) {
  const variant =
    error || target?.problem
      ? "error"
      : target?.kind === "production"
        ? "warning"
        : "secondary";
  const help = error
    ? `Couldn't read the EmDash target: ${error}`
    : (target?.problem ??
      (target?.kind === "production"
        ? `Hand-offs create drafts in ${target.origin}. Run npm run dev:local to use this dev server's EmDash.`
        : target?.kind === "local"
          ? "Hand-offs create drafts in this dev server's EmDash (npm run dev:local)."
          : undefined));
  return (
    <span title={help} style={{ flex: "none" }} data-testid="emdash-target">
      <Badge variant={variant}>{targetLabelText(target, error)}</Badge>
    </span>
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
          aria-current={i === current ? "step" : undefined}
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

