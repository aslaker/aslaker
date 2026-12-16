// PROTOTYPE mock data. The real studio reads digital-garden/, blog-drafts/
// and EmDash drafts through the dev-only /__studio middleware.

export type Stage = "seed" | "growing" | "ready" | "published";

export interface GardenItem {
	slug: string;
	stage: Stage;
	title?: string;
	seed: string;
	point?: string;
	audience?: string;
	tended: string;
	words: number;
	notes?: string[];
}

export interface DraftItem {
	slug: string;
	title: string;
	where: "blog-drafts" | "emdash";
	updated: string;
	words: number;
}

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
}

export const garden: GardenItem[] = [
	{
		slug: "teaching-an-agent-my-voice",
		stage: "growing",
		title: "Teaching an agent my voice",
		seed: "Voice rules turn me into a caricature of myself, so my bet is that an agent learns my voice better from the edits I make to its drafts than from a list of rules about how I write.",
		point: "An agent learns a voice from the edits you make, not from rules you write down.",
		audience: "Developers and writers using AI to draft in their own voice",
		tended: "2026-12-11",
		words: 362,
	},
	{
		slug: "two-way-doors-in-practice",
		stage: "seed",
		seed: "Auto-merge whatever is low risk and easy to roll back, and decide what counts as \"low risk\" by asking who gets hurt and whether the door swings both ways.",
		tended: "2026-12-11",
		words: 1056,
	},
	{
		slug: "what-makes-good-architecture",
		stage: "seed",
		seed: "\"It's not about good architecture, it's about a good architect.\"",
		tended: "2026-12-14",
		words: 488,
	},
	{
		slug: "from-their-site-to-your-pitch-in-an-hour",
		stage: "seed",
		seed: "A redesign of a prospect's own site gets their attention in a way a cold email never will, and a skill can take it from their live site to a mailer with a QR code in about an hour.",
		tended: "2026-12-10",
		words: 226,
	},
	{
		slug: "static-today-editable-tomorrow",
		stage: "seed",
		seed: "A static site turns every small edit into a paid hour of someone's time, so a skill that wires the site to a shared CMS lets the client make those edits themselves.",
		tended: "2026-12-10",
		words: 232,
	},
];

export const drafts: DraftItem[] = [
	{ slug: "attention-is-the-currency-now", title: "Attention is the currency now", where: "blog-drafts", updated: "2026-12-10", words: 1175 },
	{ slug: "the-patterns-didnt-change-the-speed-did", title: "The patterns didn't change. The speed did.", where: "blog-drafts", updated: "2026-12-08", words: 989 },
	{ slug: "why-i-moved-the-blog-to-emdash", title: "Why I moved the blog to EmDash", where: "emdash", updated: "2026-12-14", words: 640 },
];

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
