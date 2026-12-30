// What a provider has to do to run a /studio agent (the architecture's agent
// runner). Only a runner talks to a model.
import type { TurnResult } from "../agent.ts";
import type { AgentId, ShapingFields } from "../types.ts";
import type { AgentSetting, Provider } from "../../shared/agents.ts";
import type { FinishFields } from "../../shared/finish.ts";
import type { Step } from "../../shared/post.ts";

/** The post as one turn sees it, read after the human-first gate. */
export interface ContextPack {
	step: Step;
	fields: ShapingFields;
	/** Finish only. */
	finish?: Pick<FinishFields, "description" | "excerpt" | "tags">;
	/** post.md's text, "" when there's no draft. */
	body: string;
	/** The newest Drafter version, which `body` started from. */
	version?: number;
	seed: string;
	notes: string;
	/** The others who got the same message, and answer at the same time. */
	alongside: AgentId[];
	/** Drafter only: what the panel said since its last finished turn. */
	comments: { agent: AgentId; text: string; on?: number }[];
	/** Codex only, which keeps no conversation to go on with: this agent's last exchanges in this step, oldest first. */
	earlier?: { message: string; reply: string }[];
}

export interface TurnInput {
	agent: AgentId;
	setting: AgentSetting;
	role: string;
	context: ContextPack;
	message: string;
	conversation?: { provider: Provider; id: string };
	abort: AbortSignal;
	onDelta(text: string): void;
	onReset(): void;
}

export interface AgentRunner {
	provider: Provider;
	/** Runs on exactly `setting`, or answers with an error (INV-8). */
	run(input: TurnInput): Promise<Omit<TurnResult, "sdkSessionId"> & { conversationId?: string }>;
}
