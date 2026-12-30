import type { AgentRunner } from "./runner.ts";

export const CODEX_REFUSAL = "Codex isn't connected: the secrets proof hasn't passed. Run `npm run proof:codex`";

/**
 * Codex, refused (REQ-75, INV-9). No proof stamp is read here, because none can
 * match yet: a stamp is keyed to the launch config and attack suite that ST-7
 * builds. ST-7 replaces this with the real runner. Until then nothing starts
 * `codex`, not even to ask its version.
 */
export const codexRunner: AgentRunner = {
	provider: "codex",
	run: async () => ({ text: "", outcome: "error", error: CODEX_REFUSAL }),
};
