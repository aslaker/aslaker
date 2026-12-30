// One agent's run, for a turn and for a card: its setting, its provider, the
// time limit and Stop. It never throws for the agent's own failure.
import type { AgentSetting, Provider, SettingResult } from "../../shared/agents.ts";
import type { AgentId } from "../types.ts";
import type { ClaudeInfo } from "./claude.ts";
import { timeoutText } from "./roles.ts";
import type { AgentRunner, TurnInput } from "./runner.ts";
import { settingFor } from "./settings.ts";

const MINUTE = 60_000;
/** How long a reply may take, in ms. */
export type Limits = Record<"drafter" | "others", number>;
export const LIMITS: Limits = { drafter: 10 * MINUTE, others: 3 * MINUTE };

type RunResult = Awaited<ReturnType<AgentRunner["run"]>>;
export type Ran = RunResult & {
	/** What it ran on. Missing when the setting was the error, or it was stopped before it had one. */
	setting?: AgentSetting;
	/** It was stopped because it took too long, and this says so. */
	timedOut?: string;
};

export interface AgentJob {
	agent: AgentId;
	controller: AbortController;
	/** The setting is good, and the agent starts. Gives the rest of what it needs, which can depend on the setting. */
	start(setting: AgentSetting): Pick<TurnInput, "role" | "context" | "message" | "conversation">;
	onDelta(text: string): void;
	onReset(): void;
}

export type RunAgent = (job: AgentJob) => Promise<Ran>;

export function createRunAgent({
	root,
	claude,
	runners,
	limits = LIMITS,
}: {
	root: string;
	/** Claude Code's login and models. */
	claude: () => Promise<ClaudeInfo>;
	runners: Record<Provider, AgentRunner>;
	limits?: Limits;
}): RunAgent {
	return async ({ agent, controller, start, onDelta, onReset }) => {
		const { signal } = controller;
		const limit = limits[agent === "drafter" ? "drafter" : "others"];
		let late = false;
		const timer = setTimeout(() => {
			late = true;
			controller.abort();
		}, limit);
		const stopped = new Promise<null>((done) => {
			if (signal.aborted) done(null);
			else signal.addEventListener("abort", () => done(null), { once: true });
		});
		const run = async (): Promise<Ran> => {
			const checked: SettingResult | null = signal.aborted ? null : await Promise.race([settingFor(root, agent, claude), stopped]);
			if (!checked) return { text: "", outcome: "stopped" };
			if ("error" in checked) return { text: "", outcome: "error", error: checked.error.message };
			const { setting } = checked;
			const input = start(setting);
			try {
				return { ...(await runners[setting.provider].run({ agent, setting, ...input, abort: signal, onDelta, onReset })), setting };
			} catch (err) {
				return { text: "", outcome: "error", error: err instanceof Error ? err.message : String(err), setting };
			}
		};
		try {
			const ran = await run();
			return late && ran.outcome === "stopped" ? { ...ran, timedOut: timeoutText(agent, limit) } : ran;
		} finally {
			clearTimeout(timer);
		}
	};
}
