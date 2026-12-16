// PROTOTYPE: synthetic shaping agents. Simple rules that react to what you
// type, so the shaping flow works without calling a model. Drafting is real
// (the Drafter behind /__studio); story 3 replaces this file.
import { titleOptions, type AgentReply, type GardenItem, type ShapingProposal } from "./mock";

export type Field = keyof ShapingProposal;
export type Target = "all" | string;

export interface ShapingResult {
	replies: AgentReply[];
	changes: Partial<ShapingProposal>;
}

const quoted = (msg: string) => msg.match(/["“]([^"”]{3,})["”]/)?.[1]?.trim();
const has = (msg: string, ...words: string[]) => words.some((w) => new RegExp(`\\b${w}`, "i").test(msg));
const sentence = (s: string) => {
	const t = s.trim().replace(/\s+/g, " ");
	return t.charAt(0).toUpperCase() + t.slice(1).replace(/[.!?]?$/, ".");
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "It's for engineering leads, not solo devs" -> "Engineering leads" */
const audienceFrom = (msg: string) => {
	const m = msg.match(/\b(?:it'?s for|for|audience is|aimed at|written for)\s+([^.,;!?]+)/i);
	return m ? cap(m[1]!.replace(/\b(not|rather than)\b.*$/i, "").trim()) : undefined;
};

const titleAlts = (p: ShapingProposal, item: GardenItem) => {
	const opts = titleOptions[item.slug] ?? [p.title, item.title ?? cap(item.slug.replaceAll("-", " "))];
	return opts.filter((t) => t !== p.title);
};

/** One round of shaping with Clio (title) and the Skeptic (point, audience). */
export function shapingRound(
	msg: string | null,
	target: Target,
	current: ShapingProposal,
	item: GardenItem,
	round: number,
	seedProposal: ShapingProposal,
): ShapingResult {
	const askClio = target === "all" || target === "clio";
	const askSkeptic = target === "all" || target === "skeptic";
	const changes: Partial<ShapingProposal> = {};
	const replies: AgentReply[] = [];

	// Opening round: both propose from the seed.
	if (msg === null) {
		Object.assign(changes, seedProposal);
		replies.push({
			agentId: "skeptic",
			summary: "Proposed point and audience",
			text: `Before anyone drafts: who is this for, and what's the one claim?\n\nMy read on the reader: ${seedProposal.audience.toLowerCase()}.\nMy read on the claim: ${seedProposal.point}\n\nPush back on either. I'd rather we argue now than in draft three.`,
		});
		replies.push({
			agentId: "clio",
			summary: "Proposed a title",
			text: `Working title: "${seedProposal.title}"\n\nIt names the tension the post resolves. Ask me for options if it doesn't land.`,
		});
		return { replies, changes };
	}

	const q = quoted(msg);
	const aboutTitle = has(msg, "title", "headline", "name it", "call it");
	const aboutPoint = has(msg, "point", "claim", "thesis", "argument", "idea is");
	const aboutAudience = has(msg, "audience", "reader", "who", "for ") || /\bit'?s for\b/i.test(msg);

	if (askClio) {
		if (q && (aboutTitle || (!aboutPoint && !aboutAudience))) {
			changes.title = q;
			replies.push({ agentId: "clio", summary: "Took your title", text: `"${q}" works. It's plainer than mine, and plain is your voice. Updated.` });
		} else if (aboutTitle || has(msg, "options", "punchier", "shorter", "different")) {
			const alts = titleAlts(current, item);
			const pick = alts[round % alts.length] ?? current.title;
			changes.title = pick;
			replies.push({
				agentId: "clio",
				summary: "Suggested a new title",
				text: `Three more:\n1. ${alts[0]}\n2. ${alts[1] ?? alts[0]}\n3. ${alts[2] ?? alts[0]}\n\nI've put "${pick}" in the card. Edit it if you like a different one.`,
			});
		} else if (target === "clio") {
			replies.push({ agentId: "clio", summary: "No change", text: `Nothing in that changes the title for me. "${current.title}" still fits. Tell me what's bothering you about it.` });
		}
	}

	if (askSkeptic) {
		const aud = aboutAudience ? audienceFrom(msg) : undefined;
		if (aud) {
			changes.audience = aud;
			replies.push({ agentId: "skeptic", summary: "Narrowed the audience", text: `Fine: ${aud.toLowerCase()}. That's one reader, which is what we want. Updated the audience.\n\nNow make sure the point is something they'd argue with.` });
		} else if (q && aboutPoint) {
			changes.point = sentence(q);
			replies.push({ agentId: "skeptic", summary: "Took your point", text: `Better. "${sentence(q)}" is a claim someone could disagree with, so it's worth a post. Updated.` });
		} else if (aboutPoint || has(msg, "sharper", "tighten", "weak", "vague")) {
			const tightened = sentence(current.point.split(/,| and | because /)[0]!);
			changes.point = tightened;
			replies.push({ agentId: "skeptic", summary: "Tightened the point", text: `Cut it to the claim:\n\n"${tightened}"\n\nEverything after the first clause was support, and support belongs in the post, not the point.` });
		} else if (aboutAudience) {
			replies.push({ agentId: "skeptic", summary: "Asked about the audience", text: `Say who it's for in a phrase, like "it's for engineering leads", and I'll update the card.` });
		} else if (target === "skeptic" || replies.length === 0) {
			replies.push({ agentId: "skeptic", summary: "No change", text: `Noted, but it doesn't change the point or the audience. If you want either changed, say which and how.` });
		}
	}

	return { replies, changes };
}

/** The front matter the hand-off to the garden file would write. */
export function gardenPreview(item: GardenItem, p: ShapingProposal, notes: string[] | null, today: string) {
	const complete = Boolean(p.title && p.point && p.audience);
	const lines = [
		"---",
		`stage: ${complete ? "ready" : item.stage === "seed" ? (p.title || p.point ? "growing" : "seed") : item.stage}`,
		`planted: …`,
		`tended: ${today}`,
		`title: ${p.title}`,
		`point: ${p.point}`,
		`audience: ${p.audience}`,
		"post:",
		"---",
	];
	if (notes?.length) lines.push("", "## Shaping notes", ...notes.map((n) => `- ${n}`));
	return { text: lines.join("\n"), complete };
}
