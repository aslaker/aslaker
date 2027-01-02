// What a post is busy with: a turn, a card, a step change, a publish. At most one thing
// at a time, so nothing an agent reads or writes moves underneath it.
import { StudioError } from "../files.ts";
import type { AgentId } from "../types.ts";

/** `agents` holds the ones that are replying, to stop them with. */
export type Slot = { kind: "turn" | "keep" | "step" | "ask" | "accept" | "restore" | "suggest" | "publish"; agents: Map<AgentId, AbortController> };

/** Why a save waits: the post is publishing. */
export const PUBLISHING = "The post is being published";
const REPLYING = "An agent is still replying. Stop it, or wait until it's done";
const BUSY: Record<Slot["kind"], string> = {
	turn: REPLYING,
	ask: REPLYING,
	keep: "The stopped draft is being saved",
	step: "The step is changing",
	accept: "A suggestion is being saved",
	restore: "A version is being restored",
	suggest: REPLYING,
	publish: PUBLISHING,
};

export interface Slots {
	of(slug: string): Slot | undefined;
	/** Runs `job` while the post is busy with it. 409 when it already is with something. */
	hold<T>(slug: string, kind: Slot["kind"], job: (slot: Slot) => Promise<T>): Promise<T>;
}

export function createSlots(): Slots {
	const slots = new Map<string, Slot>();
	return {
		of: (slug) => slots.get(slug),
		async hold(slug, kind, job) {
			const busy = slots.get(slug);
			if (busy) throw new StudioError(409, BUSY[busy.kind], "busy");
			const slot: Slot = { kind, agents: new Map() };
			slots.set(slug, slot);
			try {
				return await job(slot);
			} finally {
				slots.delete(slug);
			}
		},
	};
}
