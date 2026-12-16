// Wire types shared by the dev middleware (Node) and the studio page
// (browser). Types and plain constants only, so the browser bundle never
// pulls in server code.

/** The panel. The Drafter writes the post; the others comment on it. */
export type AgentId = "drafter" | "clio" | "editor" | "skeptic";

/** Every panel agent, in the order the studio shows them. */
export const AGENT_IDS: readonly AgentId[] = ["drafter", "clio", "editor", "skeptic"];

/** Who a message goes to: the whole panel or one agent. */
export type Target = "all" | AgentId;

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
	/** Shaping notes. Only the synthetic shaping sets these, for now. */
	notes?: string[];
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

/** A line of turns.jsonl: Adam's message, written when it arrives. */
export interface UserTurn {
	role: "user";
	text: string;
	at: string;
	/** Who it went to. Missing (story 1 sessions) means the Drafter. */
	target?: Target;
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
}

/** .studio/sessions/<slug>/session.json */
export interface SessionFile {
	slug: string;
	source: { garden: string };
	agents: Partial<Record<AgentId, { sdkSessionId?: string }>>;
	createdAt: string;
	/** The pinned version, also written to current.md. */
	pinned?: number;
	handoff?: Handoff;
}

export interface SessionView {
	session: SessionFile;
	turns: TurnLine[];
}

/** The `reply` server-sent event: one agent's reply ended and was saved. */
export interface ReplyEvent {
	agent: AgentId;
	outcome: "done" | "stopped" | "error";
	error?: string;
	version?: number;
	summary?: string;
}

/** How a turn ended: the last server-sent event of a turn. */
export type TurnEnd =
	| { type: "done" }
	| { type: "stopped" }
	| { type: "error"; message: string };
