// "Suggest with Clio" in Finish: one field at a time (REQ-62). The suggestion
// goes to the page and nowhere else; Adam's edits are committed first (INV-3).
import { STEP_NAMES, type PendingEdits } from "../../shared/post.ts";
import { isSuggestable, postFields, SUGGESTABLE, takeSuggestion, type Suggestable, type SuggestEvent, type Suggestion } from "../../shared/finish.ts";
import { splitFile } from "../../shared/front-matter.ts";
import { StudioError } from "../files.ts";
import { assertCanWrite, type GitPort } from "../git.ts";
import { assertWritable, readPost } from "../post-files.ts";
import type { Saver } from "../saver.ts";
import { suggestMessage, suggestRole } from "./roles.ts";
import type { Ran, RunAgent } from "./run.ts";
import type { Slots } from "./slots.ts";

export type SendSuggest = (event: SuggestEvent) => void;

/**
 * Asks Clio for one field, to the end. Until `open` is called nothing was sent
 * to her, and an error is thrown as any other route's. `closed` is the
 * connection going away, which counts as Stop.
 */
export type Suggest = (slug: string, edits: PendingEdits, field: Suggestable, connection: { open(): SendSuggest; closed: AbortSignal }) => Promise<void>;

export function createSuggest({ root, git, saver, slots, runAgent }: { root: string; git: GitPort; saver: Saver; slots: Slots; runAgent: RunAgent }): Suggest {
	return async (slug, edits, field, { open, closed }) => {
		let send: SendSuggest | null = null;
		await slots
			.hold(slug, "suggest", async (slot) => {
				const facts = await git.state();
				assertCanWrite(facts);
				assertWritable(slug, facts.branch);
				const before = await readPost(root, slug, git);
				if (before.frontMatterError) throw new StudioError(409, `Fix the post first: ${before.frontMatterError.field}: ${before.frontMatterError.message}`);
				if (before.step !== "finish") throw new StudioError(409, `Clio suggests fields in Finish, and this post is in ${STEP_NAMES[before.step ?? "seed"]}`);
				const controller = new AbortController();
				slot.agents.set("clio", controller);

				const gate = await saver.gate(slug, edits, "clio");
				try {
					send = open();
					const stop = () => controller.abort();
					if (closed.aborted) stop();
					else closed.addEventListener("abort", stop, { once: true });
					send({ type: "asked", data: gate.sha ? { gate: gate.sha } : {} });
					const { files, versions } = gate.view;
					const { title, point, audience, description, excerpt, tags } = postFields(files);
					const version = versions.at(-1)?.n;
					const ran = await runAgent({
						agent: "clio",
						controller,
						start(setting) {
							send!({ type: "start", data: { setting } });
							return {
								role: suggestRole(field),
								context: {
									step: "finish",
									fields: { title, point, audience },
									finish: { description, excerpt, tags },
									body: splitFile(files["post.md"] ?? "").text,
									...(version === undefined ? {} : { version }),
									seed: splitFile(files["seed.md"] ?? "").text,
									notes: files["notes.md"] ?? "",
									alongside: [],
									comments: [],
								},
								message: suggestMessage(field),
							};
						},
						onDelta() {},
						onReset() {},
					});
					send({ type: "suggestion", data: ended(field, ran) });
				} finally {
					if (gate.sha) await saver.pushAfter();
				}
			})
			.catch((err: unknown) => {
				if (!send) throw err;
				if (!(err instanceof StudioError)) console.error("[writing-studio] a suggestion failed:", err);
				send({ type: "error", data: { message: err instanceof Error ? err.message : String(err) } });
				send = null;
			});
		// After the slot is free, so the page can move on at once.
		(send as SendSuggest | null)?.({ type: "done", data: {} });
	};
}

function ended(field: Suggestable, { outcome, text, error, timedOut, setting }: Ran): Suggestion {
	const { reason, texts } = takeSuggestion(field, text);
	const ran = { field, reason, texts: [], ...(setting ? { setting } : {}) };
	if (timedOut !== undefined) return { ...ran, outcome: "error", error: timedOut };
	if (outcome !== "done") return { ...ran, outcome, ...(error === undefined ? {} : { error }) };
	if (!texts.length) return { ...ran, outcome: "error", error: "Clio's reply had no suggestion that can be used" };
	return { ...ran, outcome, texts };
}

/** `POST /suggest`'s field, from an unchecked body. */
export function fieldFrom({ field }: Record<string, unknown>): Suggestable {
	if (!isSuggestable(field)) throw new StudioError(400, `field has to be one of ${SUGGESTABLE.join(", ")}`);
	return field;
}
