// Synthetic panel data for the prototype's shaping step (story 3 makes it
// real) and the agent roster the page shows (models match
// ../server/agent.ts). Garden ideas and drafts come from the dev-only
// /__studio middleware; their types live in ../server/types.ts.

export type { DraftItem, GardenEntry, GardenItem, Stage, Status } from "../server/types.ts";

export interface Agent {
	id: string;
	name: string;
	role: string;
	model: "Opus" | "Sonnet";
	color: string;
}

export interface AgentReply {
	agentId: string;
	text: string;
	streaming?: boolean;
	/** Drafter only: the version this reply produced. */
	version?: number;
	/** One line on what this reply changed. */
	summary?: string;
	/** Adam stopped the reply; `text` is what streamed. */
	stopped?: boolean;
	/** The reply failed with this error. */
	error?: string;
}

export const agents: Agent[] = [
	{ id: "drafter", name: "Drafter", role: "Writes the full post in your voice", model: "Opus", color: "var(--color-kumo-badge-blue)" },
	{ id: "clio", name: "Clio", role: "Hooks, titles, cuts the slop", model: "Sonnet", color: "var(--color-kumo-badge-purple)" },
	{ id: "editor", name: "Editor", role: "Checks against what you've changed before", model: "Sonnet", color: "var(--color-kumo-badge-green)" },
	{ id: "skeptic", name: "Skeptic", role: "Is the point earned? Is it for the reader?", model: "Sonnet", color: "var(--color-kumo-badge-orange)" },
];

export interface ShapingProposal {
	title: string;
	point: string;
	audience: string;
}

// One mock proposal per seed, so shaping one idea never borrows another's title.
export const shapingProposals: Record<string, ShapingProposal> = {
	"two-way-doors-in-practice": {
		title: "Who gets hurt if this merges?",
		point: "Decide what an agent may auto-merge by asking who gets hurt and whether the change can be undone, not by how small it looks.",
		audience: "Engineering leads setting merge rules for AI agents",
	},
	"what-makes-good-architecture": {
		title: "Good architects, not good architecture",
		point: "Architecture holds up because someone keeps making good calls as things change, not because the first diagram was right.",
		audience: "Senior engineers stepping into architect roles",
	},
	"from-their-site-to-your-pitch-in-an-hour": {
		title: "Pitch them their own site",
		point: "A quick redesign of a prospect's own site earns more attention than any cold email, and a skill can make one in an hour.",
		audience: "Freelancers and small agencies looking for clients",
	},
	"static-today-editable-tomorrow": {
		title: "Static today, editable tomorrow",
		point: "Wiring a static site to a shared CMS turns every paid small-edit hour into something the client does themselves.",
		audience: "Freelancers who maintain small business sites",
	},
	"teaching-an-agent-my-voice": {
		title: "Teaching an agent my voice",
		point: "An agent learns a voice from the edits you make, not from rules you write down.",
		audience: "Developers using AI to draft in their own voice",
	},
};

// Synthetic title options Clio cycles through when asked for alternatives.
export const titleOptions: Record<string, string[]> = {
	"two-way-doors-in-practice": ["Who gets hurt if this merges?", "Doors that swing both ways", "What an agent may merge on its own", "Small isn't the same as safe"],
	"what-makes-good-architecture": ["Good architects, not good architecture", "The diagram was never the point", "Architecture is a habit", "Who keeps making the calls?"],
	"from-their-site-to-your-pitch-in-an-hour": ["Pitch them their own site", "The redesign is the cold email", "An hour from their site to your pitch", "Show, don't email"],
	"static-today-editable-tomorrow": ["Static today, editable tomorrow", "Stop billing for typo fixes", "Hand the edits back", "The paid-hour problem"],
	"teaching-an-agent-my-voice": ["Teaching an agent my voice", "My voice rules made me a caricature", "Teach with edits, not rules", "The diff is the lesson"],
};
