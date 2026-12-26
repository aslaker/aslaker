// Wire types shared by the dev middleware (Node) and the studio page
// (browser). Types and plain constants only, so the browser bundle never
// pulls in server code.

/** The panel. The Drafter writes the post; the others comment on it. */
export type AgentId = "drafter" | "clio" | "editor" | "skeptic";

/** Every panel agent, in the order the studio shows them. */
export const AGENT_IDS: readonly AgentId[] = ["drafter", "clio", "editor", "skeptic"];

/** Who a message goes to: the whole panel or one agent. */
export type Target = "all" | AgentId;

/** The agents who shape an idea before drafting: Clio and the Skeptic. */
export type ShaperId = Extract<AgentId, "clio" | "skeptic">;

/** The shapers, in the order the studio shows them. */
export const SHAPER_IDS: readonly ShaperId[] = ["clio", "skeptic"];

/** A garden file field that shaping fills in. */
export type Field = "title" | "point" | "audience";

/** The three fields shaping fills in, in the order the card shows them. */
export const FIELDS: readonly Field[] = ["title", "point", "audience"];

/** The card: a value for each field, "" when empty. */
export type ShapingFields = Record<Field, string>;

/** The fields one shaper proposed in a reply. */
export type Proposal = Partial<ShapingFields>;

/** Which fields each shaper proposes: Clio the title, the Skeptic the point and audience. */
export const SHAPER_FIELDS: Readonly<Record<ShaperId, readonly Field[]>> = {
	clio: ["title"],
	skeptic: ["point", "audience"],
};

/** The stages a garden file stores in its front matter. */
export type Stage = "seed" | "growing" | "ready" | "published";

/**
 * What the studio shows for an idea. "drafting" (a session exists) and
 * "in EmDash" (handed off) come from the studio, not the garden file.
 */
export type Status = Stage | "drafting" | "in EmDash";

/** One idea in digital-garden/. */
export interface GardenItem {
	slug: string;
	stage: Stage;
	status: Status;
	title?: string;
	/** The text of the file's `## Seed` section. */
	seed: string;
	point?: string;
	audience?: string;
	tended?: string;
	/** Words in the file's body, after the front matter. */
	words: number;
	/** The idea has a shaping session. Its status is then the file's stage. */
	shaping?: true;
	error?: undefined;
}

/** A garden file the studio couldn't read, listed so the problem shows. */
export interface GardenFileError {
	slug: string;
	error: string;
}

export type GardenEntry = GardenItem | GardenFileError;

/** A first draft in blog-drafts/. */
export interface DraftFile {
	slug: string;
	title: string;
	created?: string;
	words: number;
}

/** A row in the Drafts tab: a blog-drafts/ file or an EmDash draft. */
export interface DraftItem {
	key: string;
	title: string;
	where: "blog-drafts" | "emdash";
	date?: string;
	words?: number;
	/** The EmDash editor, for EmDash drafts. */
	href?: string;
}

/** Which EmDash the studio talks to: production (EMDASH_URL) or this dev server's own (`npm run dev:local`). */
export type TargetKind = "local" | "production";

/**
 * GET /__studio/target: the EmDash the studio targets, as the page shows it.
 * `problem` says why it can't be used yet (the hand-off and Drafts tab
 * refuse); `kind` and `origin` are there when they're known. Never a token.
 */
export interface TargetInfo {
	kind?: TargetKind;
	origin?: string;
	problem?: string;
}

/** A draft post in the target EmDash, as GET /__studio/emdash-drafts lists it. */
export interface EmDashDraft {
	id: string;
	slug?: string;
	title: string;
	updatedAt?: string;
	/** The post in the EmDash editor: absolute for production, relative for local. */
	href: string;
}

/** GET /__studio/emdash-drafts: the target and its draft posts. */
export interface EmDashDrafts {
	target: TargetInfo;
	drafts: EmDashDraft[];
}

/** A line of turns.jsonl: Adam's message, written when it arrives. */
export interface UserTurn {
	role: "user";
	text: string;
	at: string;
	/** Who it went to. Missing (story 1 sessions) means the Drafter. */
	target?: Target;
	/** Sent while shaping, to Clio and the Skeptic. Drafting ignores these lines. */
	shaping?: true;
}

/** A line of turns.jsonl: an agent's reply, written when it ends. */
export interface AgentTurn {
	role: "agent";
	agentId: AgentId;
	/** The reply. For a Drafter version, the post without its change note. */
	text: string;
	at: string;
	stopped?: true;
	error?: string;
	/** Finished Drafter replies only: the version number this reply is. */
	version?: number;
	/** Finished Drafter replies only: what changed from the previous version. */
	summary?: string;
	/** A shaping reply. Drafting ignores these lines. */
	shaping?: true;
	/** Finished shaping replies only: the agent's own fields from its `<proposal>` block. */
	proposal?: Proposal;
	/**
	 * The SDK's `total_cost_usd` for the query. A resumed session reports the
	 * running total of that agent's session, so one turn's cost is the
	 * difference from the agent's previous line.
	 */
	costUsd?: number;
}

export type TurnLine = UserTurn | AgentTurn;

/** The EmDash draft a session was handed off to. Its presence locks the session. */
export interface Handoff {
	postId: string;
	slug: string;
	status?: string;
	at: string;
	/** Whether the hand-off wrote blog-drafts/<slug>.md or found it there and kept it. */
	firstDraft: "written" | "kept";
	/**
	 * The origin of the production EmDash the post is in, from EMDASH_URL.
	 * Missing means the dev server's own EmDash (`npm run dev:local`, or a
	 * hand-off from before production was the default), so the editor link
	 * stays relative.
	 */
	emdashUrl?: string;
	/** Set when the post already existed and the hand-off was finished from it. */
	recovered?: true;
	/**
	 * The first-draft PR the studio opened (or found open) after the hand-off,
	 * or why it couldn't. Missing on hand-offs from before the studio opened PRs.
	 */
	pr?: HandoffPr;
}

/** The first-draft PR: its URL (`existing` when it was already open), or why it wasn't opened. */
export type HandoffPr = { url: string; existing?: true; at: string } | { error: string; at: string };

/** .studio/sessions/<slug>/session.json */
export interface SessionFile {
	slug: string;
	source: { garden: string };
	agents: Partial<Record<AgentId, { sdkSessionId?: string }>>;
	createdAt: string;
	/** The pinned version, also written to current.md. */
	pinned?: number;
	handoff?: Handoff;
	/** Shaping, then drafting. Missing (story 1 and 2 sessions) means drafting. */
	phase?: "shaping" | "drafting";
	/** The last shaping write: turns before index `through` are in the garden file. */
	shaped?: { through: number; at: string };
}

export interface SessionView {
	session: SessionFile;
	turns: TurnLine[];
}

/** What a shaping write answers: the session, the idea as /garden lists it, and the file as written. */
export interface ShapeResult {
	view: SessionView;
	item: GardenEntry;
	text: string;
}

/** The `reply` server-sent event: one agent's reply ended and was saved. */
export interface ReplyEvent {
	agent: AgentId;
	outcome: "done" | "stopped" | "error";
	error?: string;
	version?: number;
	summary?: string;
	/** Finished shaping replies only. */
	proposal?: Proposal;
}

/** How a turn ended: the last server-sent event of a turn. */
export type TurnEnd =
	| { type: "done" }
	| { type: "stopped" }
	| { type: "error"; message: string };

/** One step of a running hand-off or PR retry, as GET /sessions/:slug/progress reports it. */
export type HandoffStepId = "lookup" | "create" | "save" | "commit" | "push" | "pr";
export type HandoffStepState = "pending" | "running" | "done" | "skipped" | "failed";
export interface HandoffStep {
	id: HandoffStepId;
	label: string;
	state: HandoffStepState;
}

/** Each step's label. A PR step that links an open PR reports "Link the open PR" instead. */
export const STEP_LABELS: Record<HandoffStepId, string> = {
	lookup: "Check EmDash for this post",
	create: "Create the EmDash draft",
	save: "Save the first draft and link the idea",
	commit: "Commit the first draft",
	push: "Push the branch",
	pr: "Open the PR",
};
/** The hand-off's steps, in order; a PR retry runs only PR_STEPS. */
export const HANDOFF_STEPS: readonly HandoffStepId[] = ["lookup", "create", "save", "commit", "push", "pr"];
export const PR_STEPS: readonly HandoffStepId[] = ["commit", "push", "pr"];

/** GET /sessions/:slug/progress: the running hand-off's or retry's steps; none when idle. */
export interface HandoffProgress {
	steps: HandoffStep[];
}
