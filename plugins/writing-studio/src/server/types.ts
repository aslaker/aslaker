// Wire types shared by the dev middleware (Node) and the studio page
// (browser). Types only, so the browser bundle never pulls in server code.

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
}

/** A line of turns.jsonl: an agent's reply, written when it ends. */
export interface AgentTurn {
	role: "agent";
	agentId: "drafter";
	text: string;
	at: string;
	stopped?: true;
	error?: string;
}

export type TurnLine = UserTurn | AgentTurn;

/** .studio/sessions/<slug>/session.json */
export interface SessionFile {
	slug: string;
	source: { garden: string };
	agents: { drafter: { sdkSessionId?: string } };
	createdAt: string;
}

export interface SessionView {
	session: SessionFile;
	turns: TurnLine[];
}

/** How a turn ended: the last server-sent event of a turn. */
export type TurnEnd =
	| { type: "done" }
	| { type: "stopped" }
	| { type: "error"; message: string };
