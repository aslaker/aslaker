// The agent roster the studio page shows (models match ../server/agent.ts),
// and the reply shape its thread renders.
import type { AgentId, Proposal } from "../server/types.ts";

export interface Agent {
	id: AgentId;
	name: string;
	role: string;
	model: "Opus" | "Sonnet";
	color: string;
}

export interface AgentReply {
	agentId: AgentId;
	text: string;
	/** Drafter only: the version this reply produced. */
	version?: number;
	/** One line on what this reply changed or proposed. */
	summary?: string;
	/** Adam stopped the reply; `text` is what streamed. */
	stopped?: boolean;
	/** The reply failed with this error. */
	error?: string;
	/** Shaping only: the fields this reply proposed. */
	proposal?: Proposal;
}

export const agents: Agent[] = [
	{ id: "drafter", name: "Drafter", role: "Writes the full post in your voice", model: "Opus", color: "var(--color-kumo-badge-blue)" },
	{ id: "clio", name: "Clio", role: "Hooks, titles, cuts the slop", model: "Sonnet", color: "var(--color-kumo-badge-purple)" },
	{ id: "editor", name: "Editor", role: "Checks against what you've changed before", model: "Sonnet", color: "var(--color-kumo-badge-green)" },
	{ id: "skeptic", name: "Skeptic", role: "Is the point earned? Is it for the reader?", model: "Sonnet", color: "var(--color-kumo-badge-orange)" },
];
