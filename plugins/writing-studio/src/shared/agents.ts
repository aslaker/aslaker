// The /studio agents as the page and its server both see them: settings, the
// thread, and the pure rules about who works where and what a reply proposes.
import { AGENT_IDS, FIELDS, SHAPER_FIELDS, SHAPER_IDS, type AgentId, type Field, type Target } from "../server/types.ts";
import { cleanField, takeProposal } from "./front-matter.ts";
import type { Step } from "./post.ts";

export const PROVIDERS = ["claude", "codex"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface AgentSetting {
	provider: Provider;
	model: string;
	effort: Effort;
}

/** "claude/opus · high": on the roster, on every reply and in `Studio-Setting`. */
export const settingText = ({ provider, model, effort }: AgentSetting) => `${provider}/${model} · ${effort}`;

/** An agent's setting and the file it came from, or why it has none. Never a fallback (INV-8). */
export type SettingResult = { setting: AgentSetting; file: string } | { error: { file: string; message: string } };

export const AGENT_NAMES: Record<AgentId, string> = { drafter: "Drafter", clio: "Clio", editor: "Editor", skeptic: "Skeptic" };
/** The name inside a sentence: "the Skeptic", but "Clio". */
export const inText = (id: AgentId) => (id === "clio" ? "Clio" : `the ${AGENT_NAMES[id]}`);
export const startOfText = (id: AgentId) => inText(id).replace(/^t/, "T");

export const isAgent = (id: unknown): id is AgentId => (AGENT_IDS as readonly unknown[]).includes(id);

/** The agents that work in a step. */
export const agentsOf = (step: Step | null): readonly AgentId[] => (step === "shape" ? SHAPER_IDS : step === "draft" ? AGENT_IDS : []);
export const NO_AGENTS = "Agents work in Shape and Draft";

/** Who a message goes to. */
export const addressees = (target: Target, step: Step | null) => agentsOf(step).filter((id) => target === "all" || target === id);

const COMPANY: Record<Provider, { company: string; login: string }> = {
	claude: { company: "Anthropic", login: "Claude Code" },
	codex: { company: "OpenAI", login: "Codex" },
};

/** The line by Send (REQ-54). An agent with a broken setting gets nothing sent, so it isn't counted. */
export function sendNotice(agents: readonly AgentId[], settings: Record<AgentId, SettingResult>): string {
	const used = PROVIDERS.filter((p) =>
		agents.some((id) => {
			const s = settings[id];
			return "setting" in s && s.setting.provider === p;
		}),
	).map((p) => COMPANY[p]);
	if (!used.length) return "Sends nothing: fix the agent settings first";
	const companies = used.map((u) => u.company).join(" and ");
	const logins = used.map((u) => u.login).join(" and ");
	return `Sends this post to ${companies} with your ${logins} login${used.length > 1 ? "s" : ""}`;
}

// --- The thread --------------------------------------------------------------

/** What a finished Shape reply proposes, by field. Clio gives several titles. */
export type Proposals = Partial<Record<Field, string[]>>;

/** A message of Adam's, or his entering Shape. Every agent asked has a copy in its own file. */
export interface UserLine {
	role: "user";
	/** The same in every file the message went to. */
	round: string;
	/** ISO date. */
	at: string;
	step: Step;
	text: string;
	target: Target;
	/** Asked by entering Shape, not by a message. */
	opening?: true;
	/** The commit the human-first gate made for it (REQ-43). */
	gate?: string;
}

export interface AgentLine {
	role: "agent";
	round: string;
	/** When the turn started, and when it ended. */
	started: string;
	at: string;
	/** The reply. A finished Drafter turn that was committed has none: git has the text. */
	text: string;
	outcome: "done" | "stopped" | "error";
	error?: string;
	/** What it ran on (REQ-51). Missing when the setting was the error. */
	setting?: AgentSetting;
	/** The gate's commit for a retry, or for keeping this stopped draft. */
	gate?: string;
	/** The Drafter version a comment is about. Missing: there was none yet. */
	on?: number;
	proposals?: Proposals;
	/** The Drafter commit this turn made. */
	version?: { n: number; note: string; sha: string };
	/** The Drafter gave back the text the post already has. */
	same?: true;
	/** Adam kept this stopped draft, or it held nothing new. */
	kept?: true;
	costUsd?: number;
}

export type ThreadLine = UserLine | AgentLine;

/** `.studio/threads/<slug>/<agent>.json` */
export interface ThreadFile {
	/** The provider's conversation, for the step's role it was started with. */
	conversation: { provider: Provider; id: string; step: Step } | null;
	turns: ThreadLine[];
}

export type Reply = Omit<AgentLine, "role" | "round"> & { agent: AgentId };

export interface Round extends Omit<UserLine, "role" | "round"> {
	id: string;
	/** The agents asked, in the studio's order. */
	asked: AgentId[];
	/** Each one's last turn. */
	replies: Partial<Record<AgentId, Reply>>;
}

export interface ThreadView {
	rounds: Round[];
	settings: Record<AgentId, SettingResult>;
	/** A turn is running, in this tab or another. */
	running: boolean;
}

export const replyOf = (agent: AgentId, { role: _role, round: _round, ...line }: AgentLine): Reply => ({ ...line, agent });

/** The agents' files as one thread, oldest round first. */
export function joinThreads(files: Record<AgentId, ThreadFile>): Round[] {
	const rounds = new Map<string, Round>();
	for (const agent of AGENT_IDS) {
		for (const line of files[agent].turns) {
			if (line.role === "user") {
				const { role: _role, round: id, ...rest } = line;
				const round = rounds.get(id) ?? { id, ...rest, asked: [], replies: {} };
				round.asked.push(agent);
				rounds.set(id, round);
			} else {
				const round = rounds.get(line.round);
				if (round) round.replies[agent] = replyOf(agent, line);
			}
		}
	}
	return [...rounds.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** The latest Drafter turn, when it's a stopped draft Adam can still keep (REQ-39.1). */
export function keepable(turns: readonly ThreadLine[]): AgentLine | null {
	const last = turns.findLast((t) => t.role === "agent");
	return last?.outcome === "stopped" && !last.kept && last.text.trim() ? last : null;
}

/** Whether Retry does anything for a turn: it failed, or it was stopped with nothing worth keeping. */
export const canRetry = (agent: AgentId, { outcome, text }: Pick<AgentLine, "outcome" | "text">) =>
	outcome === "error" || (outcome === "stopped" && (agent !== "drafter" || !text.trim()));

const MAX_TITLES = 3;

/** Splits a Shape reply's proposal block off, and takes the fields that are the agent's own. */
export function splitProposals(agent: AgentId, text: string): { reply: string; proposals?: Proposals } {
	const { reply, data } = takeProposal(text);
	const proposals: Proposals = {};
	for (const f of (SHAPER_FIELDS as Partial<Record<AgentId, readonly Field[]>>)[agent] ?? []) {
		const given = f === "title" ? (data?.titles ?? data?.title) : data?.[f];
		const texts = (Array.isArray(given) ? given : [given]).flatMap((v) => (typeof v === "string" && cleanField(v) ? [cleanField(v)] : []));
		if (texts.length) proposals[f] = [...new Set(texts)].slice(0, f === "title" ? MAX_TITLES : 1);
	}
	return Object.keys(proposals).length ? { reply, proposals } : { reply };
}

export interface FieldProposal {
	agent: AgentId;
	setting?: AgentSetting;
	texts: string[];
}

/** The latest proposals for each field, from finished replies only. */
export function latestProposals(rounds: readonly Round[]): Partial<Record<Field, FieldProposal>> {
	const latest: Partial<Record<Field, FieldProposal & { at: string }>> = {};
	for (const reply of rounds.flatMap((r) => Object.values(r.replies))) {
		if (reply.outcome !== "done") continue;
		for (const f of FIELDS) {
			const texts = reply.proposals?.[f];
			if (texts && !(latest[f] && latest[f].at > reply.at)) {
				latest[f] = { agent: reply.agent, texts, at: reply.at, ...(reply.setting ? { setting: reply.setting } : {}) };
			}
		}
	}
	return latest;
}

// --- The wire ----------------------------------------------------------------

/** What `POST /turn` asks for, beside the edits. */
export type TurnRequest = { message: string; target: Target } | { retry: { round: string; agent: AgentId } } | { opening: true };

/** `POST /turn`'s server-sent events, in order: one `round`, then each agent's own, then `done` or `error`. */
export type TurnEvent =
	/** The message is stored and the edits are committed. `gate` is this turn's commit, for a retry too. */
	| { type: "round"; data: { round: Round; agents: AgentId[]; gate?: string } }
	| { type: "start"; data: { agent: AgentId; setting: AgentSetting } }
	| { type: "delta"; data: { agent: AgentId; text: string } }
	/** The agent started a new message: what streamed so far isn't the reply. */
	| { type: "reset"; data: { agent: AgentId } }
	| { type: "reply"; data: { round: string; reply: Reply } }
	| { type: "done"; data: object }
	| { type: "error"; data: { message: string } };
