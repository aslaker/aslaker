// Wire types shared by the dev server (Node) and the studio page
// (browser). Types and plain constants only, so the browser bundle never
// pulls in server code.

/** The panel. The Drafter writes the post; the others comment on it. */
export type AgentId = "drafter" | "clio" | "editor" | "skeptic";

/** Every panel agent, in the order the studio shows them. */
export const AGENT_IDS: readonly AgentId[] = ["drafter", "clio", "editor", "skeptic"];

/** Who a message goes to: the whole panel or one agent. */
export type Target = "all" | AgentId;

/** The agents who shape a seed before drafting: Clio and the Skeptic. */
export type ShaperId = Extract<AgentId, "clio" | "skeptic">;

/** The shapers, in the order the studio shows them. */
export const SHAPER_IDS: readonly ShaperId[] = ["clio", "skeptic"];

/** A front matter field that shaping fills in. */
export type Field = "title" | "point" | "audience";

/** The three fields shaping fills in, in the order the card shows them. */
export const FIELDS: readonly Field[] = ["title", "point", "audience"];

/** The card: a value for each field, "" when empty. */
export type ShapingFields = Record<Field, string>;

/** Which fields each shaper proposes: Clio the title, the Skeptic the point and audience. */
export const SHAPER_FIELDS: Readonly<Record<ShaperId, readonly Field[]>> = {
	clio: ["title"],
	skeptic: ["point", "audience"],
};
