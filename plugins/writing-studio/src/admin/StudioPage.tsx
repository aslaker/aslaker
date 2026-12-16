// PROTOTYPE: works end to end on synthetic data (synthetic.ts). Nothing here
// reads files, calls a model or writes to EmDash; state lives in this page.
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
  agents,
  drafts,
  garden as initialGarden,
  shapingProposals,
  type AgentReply,
  type GardenItem,
  type ShapingProposal,
} from "./mock";
import { css } from "./styles";
import {
  draftRound,
  firstDraft,
  gardenPreview,
  shapingRound,
  type Field,
  type Target,
} from "./synthetic";

type Phase = "idle" | "shaping" | "drafting" | "handedOff";
type Status =
  "seed" | "growing" | "ready" | "drafting" | "in EmDash" | "published";

interface Round {
  id: number;
  kind: "shaping" | "drafting";
  user?: { text: string; target: Target };
  replies: AgentReply[];
}

interface Session {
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

const TODAY = "2026-12-16";
const FIELDS: Field[] = ["title", "point", "audience"];
const SHAPERS = ["clio", "skeptic"];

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

const needsShaping = (g: GardenItem) => !g.title || !g.point || !g.audience;
const fromSlug = (slug: string) => {
  const w = slug.replaceAll("-", " ");
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const agentName = (id: string) =>
  id === "all" ? "Whole panel" : (agents.find((a) => a.id === id)?.name ?? id);
const emptySession = (g: GardenItem): Session => ({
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

export function StudioPage() {
  const [tab, setTab] = React.useState<"garden" | "drafts">("garden");
  const [garden, setGarden] = React.useState(initialGarden);
  const [selectedSlug, setSelectedSlug] = React.useState(
    initialGarden[0]!.slug,
  );
  const [sessions, setSessions] = React.useState<Record<string, Session>>({});
  const [panel, setPanel] = React.useState<string[]>(agents.map((a) => a.id));
  const [target, setTarget] = React.useState<Target>("all");
  const [message, setMessage] = React.useState("");
  const [withNotes, setWithNotes] = React.useState(true);
  const [listOpen, setListOpen] = React.useState(false);
  const [viewVersion, setViewVersion] = React.useState<number | null>(null);
  const [stream, setStream] = React.useState<{
    slug: string;
    roundId: number;
    tick: number;
  } | null>(null);
  const nextId = React.useRef(1);

  const selected = garden.find((g) => g.slug === selectedSlug)!;
  const session = sessions[selected.slug] ?? emptySession(selected);
  const shaping = needsShaping(selected);
  const streaming = stream?.slug === selected.slug;

  const statusOf = (g: GardenItem): Status => {
    const p = sessions[g.slug]?.phase;
    if (g.stage === "published") return "published";
    if (p === "handedOff") return "in EmDash";
    if (p === "drafting") return "drafting";
    return g.stage;
  };

  const update = (fn: (s: Session) => Session) =>
    setSessions((all) => ({
      ...all,
      [selected.slug]: fn(all[selected.slug] ?? emptySession(selected)),
    }));

  const addRound = (
    s: Session,
    round: Omit<Round, "id">,
  ): [Session, number] => {
    const id = nextId.current++;
    return [{ ...s, rounds: [...s.rounds, { ...round, id }] }, id];
  };

  // Fake streaming: reveal the newest round a few characters at a time.
  React.useEffect(() => {
    if (!stream) return;
    const round = sessions[stream.slug]?.rounds.find(
      (r) => r.id === stream.roundId,
    );
    const longest = Math.max(
      0,
      ...(round?.replies.map((r) => r.text.length) ?? [0]),
    );
    if (stream.tick * 12 >= longest) {
      setStream(null);
      return;
    }
    const t = setTimeout(
      () => setStream((s) => (s ? { ...s, tick: s.tick + 1 } : s)),
      25,
    );
    return () => clearTimeout(t);
  }, [stream, sessions]);

  const stop = () => {
    if (!stream) return;
    const cut = stream.tick * 12;
    setSessions((all) => {
      const s = all[stream.slug]!;
      return {
        ...all,
        [stream.slug]: {
          ...s,
          rounds: s.rounds.map((r) =>
            r.id === stream.roundId
              ? {
                  ...r,
                  replies: r.replies.map((x) => ({
                    ...x,
                    text:
                      x.text.slice(0, cut) +
                      (x.text.length > cut ? " [stopped]" : ""),
                  })),
                }
              : r,
          ),
        },
      };
    });
    setStream(null);
  };

  const startShaping = () => {
    const seed = shapingProposals[selected.slug] ?? {
      title: fromSlug(selected.slug),
      point: selected.seed,
      audience: "Readers of adamslaker.dev",
    };
    const fresh = emptySession(selected);
    const res = shapingRound(null, "all", fresh.proposal, selected, 0, seed);
    const proposal = { ...fresh.proposal, ...res.changes };
    const [s, id] = addRound(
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
    setStream({ slug: selected.slug, roundId: id, tick: 0 });
  };

  const startDrafting = () => {
    setViewVersion(null);
    const fresh = emptySession(selected);
    const draft = firstDraft(selected);
    const res = draftRound(null, "all", draft, 0, panel);
    const [s, id] = addRound(
      {
        ...fresh,
        phase: "drafting",
        draft,
        version: 1,
        versions: { 1: draft },
      },
      { kind: "drafting", replies: res.replies },
    );
    update(() => s);
    setTarget("all");
    setStream({ slug: selected.slug, roundId: id, tick: 0 });
  };

  const send = () => {
    const text = message.trim();
    if (!text || streaming) return;
    const seed = shapingProposals[selected.slug] ?? session.proposal;
    // Compute from the current session so the new round's id is known synchronously.
    const s = session;
    let next: Session;
    let id: number;
    if (s.phase === "shaping") {
      const res = shapingRound(
        text,
        target,
        s.proposal,
        selected,
        s.rounds.length,
        seed,
      );
      const changed = Object.keys(res.changes) as Field[];
      [next, id] = addRound(
        {
          ...s,
          proposal: { ...s.proposal, ...res.changes },
          changed,
          edited: s.edited.filter((f) => !changed.includes(f)),
        },
        { kind: "shaping", user: { text, target }, replies: res.replies },
      );
    } else {
      const res = draftRound(text, target, s.draft, s.version, panel);
      const drafterRan = res.replies.some((r) => r.agentId === "drafter");
      const version = drafterRan ? s.version + 1 : s.version;
      [next, id] = addRound(
        {
          ...s,
          draft: res.draft,
          version,
          versions: drafterRan
            ? { ...s.versions, [version]: res.draft }
            : s.versions,
        },
        { kind: "drafting", user: { text, target }, replies: res.replies },
      );
    }
    update(() => next);
    setViewVersion(null);
    setMessage("");
    setStream({ slug: selected.slug, roundId: id, tick: 0 });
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

  const writeToGarden = () => {
    const preview = gardenPreview(selected, session.proposal, null, TODAY);
    const stage = preview.text.match(/stage: (\w+)/)![1] as GardenItem["stage"];
    const notes = withNotes ? shapingNotes(session) : [];
    setGarden((gs) =>
      gs.map((g) =>
        g.slug === selected.slug
          ? {
              ...g,
              title: session.proposal.title || undefined,
              point: session.proposal.point || undefined,
              audience: session.proposal.audience || undefined,
              stage,
              tended: TODAY,
              notes: [...(g.notes ?? []), ...notes],
            }
          : g,
      ),
    );
    update(() => emptySession(selected));
  };

  const createDraft = () => update((s) => ({ ...s, phase: "handedOff" }));

  const inSession = session.phase === "shaping" || session.phase === "drafting";
  const showList = !inSession || listOpen;
  const latestRound = session.rounds[session.rounds.length - 1];
  const reveal = (roundId: number) =>
    streaming && stream!.roundId === roundId ? stream!.tick * 12 : Infinity;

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
              ? `Garden (${garden.length})`
              : `Drafts (${drafts.length})`}
          </button>
        ))}
      </div>
      <ul style={css.list}>
        {tab === "garden"
          ? garden.map((g) => (
              <li key={g.slug}>
                <button
                  style={css.row(selected.slug === g.slug)}
                  onClick={() => setSelectedSlug(g.slug)}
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
                    <StatusBadge status={statusOf(g)} />
                  </div>
                  <span style={css.rowMeta}>
                    tended {g.tended} · {g.words} words
                    {sessions[g.slug]?.phase === "shaping" ? " · shaping…" : ""}
                  </span>
                </button>
              </li>
            ))
          : drafts.map((d) => (
              <li key={d.slug}>
                <div style={css.row(false)}>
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
                    {d.updated} · {d.words} words
                  </span>
                  <span style={{ ...css.rowMeta, marginTop: 6 }}>
                    {d.where === "emdash" ? (
                      <a href="#" style={css.link}>
                        Open in editor <ArrowSquareOut size={12} />
                      </a>
                    ) : (
                      "Read only. Used by the learning loop."
                    )}
                  </span>
                </div>
              </li>
            ))}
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
              <Badge variant="outline">Prototype · synthetic agents</Badge>
            </div>
            <p style={css.subtle}>
              Shape an idea, draft it with a panel of agents in your voice, then
              finish it in the editor.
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

        {inSession ? (
          <div style={css.workspace}>
            <SessionBar
              item={selected}
              status={statusOf(selected)}
              phase={session.phase}
              listOpen={listOpen}
              onToggleList={() => setListOpen((o) => !o)}
            />
            <div style={css.panes}>
              <section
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
                    session={session}
                    viewVersion={viewVersion ?? session.version}
                    onView={setViewVersion}
                    onPin={(v) => update((s) => ({ ...s, pinned: v }))}
                    onCreate={createDraft}
                    streamingText={
                      streaming && latestRound
                        ? (() => {
                            const d = latestRound.replies.find(
                              (r) => r.agentId === "drafter",
                            );
                            return d
                              ? d.text.slice(0, reveal(latestRound.id))
                              : undefined;
                          })()
                        : undefined
                    }
                    busy={streaming}
                  />
                )}
              </section>
              <ThreadPane
                session={session}
                reveal={reveal}
                streaming={streaming}
                target={target}
                setTarget={setTarget}
                targets={session.phase === "shaping" ? SHAPERS : panel}
                message={message}
                setMessage={setMessage}
                onSend={send}
                onStop={stop}
                onView={(v) => setViewVersion(v)}
                onPin={(v) => update((s) => ({ ...s, pinned: v }))}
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
            <Steps phase={session.phase} shaping={shaping} />
            <IdeaCard item={selected} status={statusOf(selected)} />
            {session.phase === "idle" && (
              <div style={css.card}>
                {shaping ? (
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
                      . Clio and the Skeptic will help you find{" "}
                      {selected.title || selected.point || selected.audience
                        ? "the rest"
                        : "them"}{" "}
                      before anything gets drafted.
                    </p>
                    <StartRow
                      icon={<NotePencil />}
                      label="Shape this idea"
                      onClick={startShaping}
                    />
                  </>
                ) : (
                  <>
                    <PanelPicker panel={panel} setPanel={setPanel} />
                    <StartRow
                      icon={<Sparkle />}
                      label="Start drafting"
                      onClick={startDrafting}
                    />
                  </>
                )}
              </div>
            )}
            {session.phase === "handedOff" && (
              <HandOff
                slug={selected.slug}
                version={session.pinned ?? session.version}
              />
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
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <div
      style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}
    >
      <Button variant="primary" icon={icon} onClick={onClick}>
        {label}
      </Button>
      <span style={css.muted}>
        Sends this idea and your voice files to Anthropic.
      </span>
    </div>
  );
}

function PanelPicker({
  panel,
  setPanel,
}: {
  panel: string[];
  setPanel: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  return (
    <>
      <div style={css.eyebrow}>Panel</div>
      <div style={css.chips}>
        {agents.map((a) => {
          const on = panel.includes(a.id);
          const locked = a.id === "drafter";
          return (
            <button
              key={a.id}
              aria-pressed={on}
              disabled={locked}
              onClick={() =>
                setPanel((p) =>
                  on ? p.filter((x) => x !== a.id) : [...p, a.id],
                )
              }
              style={{
                ...css.chip(on, a.color),
                cursor: locked ? "default" : "pointer",
              }}
              title={a.role}
            >
              <span style={css.dot(a.color)} />
              <span style={{ fontWeight: 600 }}>{a.name}</span>
              <span style={css.muted}>
                {a.model} · {locked ? "writes" : "comments"}
              </span>
            </button>
          );
        })}
      </div>
    </>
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

function DraftPane(props: {
  session: Session;
  viewVersion: number;
  onView: (v: number) => void;
  onPin: (v: number) => void;
  onCreate: () => void;
  streamingText?: string;
  busy: boolean;
}) {
  const { session, viewVersion } = props;
  const [showChanges, setShowChanges] = React.useState(true);
  const versions = Object.keys(session.versions)
    .map(Number)
    .sort((a, b) => a - b);
  const isLatest = viewVersion === session.version;
  const text =
    isLatest && props.streamingText !== undefined
      ? props.streamingText
      : (session.versions[viewVersion] ?? "");
  const changed =
    showChanges && !props.streamingText
      ? newParas(text, session.versions[viewVersion - 1])
      : new Set<number>();
  const pinned = session.pinned === viewVersion;
  const summary = session.rounds
    .flatMap((r) => r.replies)
    .find((r) => r.agentId === "drafter" && r.version === viewVersion)?.summary;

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
            >
              v{v}
              {session.pinned === v && <PushPin size={11} weight="fill" />}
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
          <Button
            size="xs"
            variant={pinned ? "secondary" : "outline"}
            icon={<PushPin />}
            onClick={() => props.onPin(viewVersion)}
            disabled={props.busy && isLatest}
          >
            {pinned ? "Pinned" : `Pin v${viewVersion}`}
          </Button>
        </span>
      </header>
      {summary && viewVersion > 1 && (
        <div style={{ ...css.muted, padding: "8px 20px 0" }}>
          v{viewVersion}: {summary}
        </div>
      )}
      <article style={css.doc}>
        {text.split("\n\n").map((p, i) =>
          p.startsWith("## ") ? (
            <h3
              key={i}
              style={{ ...css.docH, ...(changed.has(i) ? css.changed : {}) }}
            >
              {p.slice(3)}
            </h3>
          ) : (
            <p
              key={i}
              style={{
                margin: "0 0 14px",
                ...(changed.has(i) ? css.changed : {}),
              }}
            >
              {p}
            </p>
          ),
        )}
        {props.streamingText !== undefined && isLatest && (
          <span style={css.caret}>▍</span>
        )}
      </article>
      <footer style={css.paneFoot}>
        <Button
          variant="primary"
          size="sm"
          icon={<UploadSimple />}
          disabled={!session.pinned || props.busy}
          onClick={props.onCreate}
        >
          Create EmDash draft{session.pinned ? ` from v${session.pinned}` : ""}
        </Button>
        <span style={css.muted}>
          {session.pinned
            ? "Saves the first draft, creates the post, links the idea."
            : "Pin a version first."}
        </span>
      </footer>
    </>
  );
}

function ThreadPane(props: {
  session: Session;
  reveal: (roundId: number) => number;
  streaming: boolean;
  target: Target;
  setTarget: (t: Target) => void;
  targets: string[];
  message: string;
  setMessage: (m: string) => void;
  onSend: () => void;
  onStop: () => void;
  onView: (v: number) => void;
  onPin: (v: number) => void;
}) {
  const { session } = props;
  const scroller = React.useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const shapingPhase = session.phase === "shaping";
  const lastId = session.rounds[session.rounds.length - 1]?.id;
  const tick = props.streaming ? props.reveal(lastId ?? -1) : 0;

  // Keep the newest message in view as rounds arrive and stream.
  React.useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session.rounds.length, tick, props.streaming]);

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
          const reveal = props.reveal(r.id);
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
                  const live = reveal !== Infinity && reveal < x.text.length;
                  const isDraft =
                    x.agentId === "drafter" && x.version !== undefined;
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
                          }}
                        >
                          {isDraft
                            ? `wrote v${x.version}${x.summary ? ` · ${x.summary}` : ""}`
                            : x.summary}
                        </span>
                        {!live && !isDraft && (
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
                          <Button
                            size="xs"
                            variant="ghost"
                            icon={<Eye />}
                            onClick={() => props.onView(x.version!)}
                          >
                            View
                          </Button>
                          <Button
                            size="xs"
                            variant={
                              session.pinned === x.version
                                ? "secondary"
                                : "ghost"
                            }
                            icon={<PushPin />}
                            onClick={() => props.onPin(x.version!)}
                            disabled={live}
                          >
                            {session.pinned === x.version ? "Pinned" : "Pin"}
                          </Button>
                          {live && <span style={css.muted}>writing…</span>}
                        </div>
                      ) : (
                        <>
                          <div
                            style={{
                              ...css.msgBody,
                              ...(open || live ? {} : css.clamp),
                            }}
                          >
                            {reveal === Infinity
                              ? x.text
                              : x.text.slice(0, reveal)}
                            {live && <span style={css.caret}>▍</span>}
                          </div>
                          {!live && x.text.length > 160 && (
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
                      )}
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
          >
            <option value="all">
              {shapingPhase ? "Clio and the Skeptic" : "Whole panel"}
            </option>
            {props.targets.map((id) => (
              <option key={id} value={id}>
                {agentName(id)}
              </option>
            ))}
          </select>
          <span style={{ ...css.muted, marginLeft: "auto" }}>⌘↵ to send</span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
          <textarea
            value={props.message}
            onChange={(e) => props.setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) props.onSend();
            }}
            placeholder={
              shapingPhase
                ? 'Try: "It\'s for engineering leads" · "Punchier title options" · "Tighten the point"'
                : 'Try: "Lead with the hook" · "Add a concrete example" · "Tighten it up"'
            }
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
              disabled={!props.message.trim()}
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

function HandOff({ slug, version }: { slug: string; version: number }) {
  const done = [
    `Saved draft v${version} to blog-drafts/${slug}.md as the first draft`,
    "Created the post in EmDash as a draft",
    `Linked digital-garden/${slug}.md to the post`,
  ];
  return (
    <div style={{ ...css.card, borderColor: "var(--color-kumo-success)" }}>
      <strong style={{ color: "var(--text-color-kumo-strong)" }}>
        This post now lives in EmDash.
      </strong>
      <ul
        style={{
          listStyle: "none",
          padding: 0,
          margin: "10px 0 14px",
          display: "grid",
          gap: 6,
        }}
      >
        {done.map((d) => (
          <li
            key={d}
            style={{
              display: "flex",
              gap: 8,
              alignItems: "center",
              fontSize: 14,
              color: "var(--text-color-kumo-default)",
            }}
          >
            <CheckCircle size={16} color="var(--color-kumo-success)" /> {d}
          </li>
        ))}
      </ul>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Button variant="primary" icon={<ArrowSquareOut />}>
          Open in editor
        </Button>
        <span style={css.muted}>
          Finish and publish it there. The session stays here as a record.
        </span>
      </div>
    </div>
  );
}
