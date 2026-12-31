// Codex, on the local Codex login: toolless, in the jail codex-launch.ts
// builds, and only while a secrets proof matches (AD-14, AD-15, INV-9).
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { READ_ONLY, VOICE } from "../agent.ts";
import { cleanReason } from "../upload.ts";
import { codexBinary, createCodexCheck, eventReader, launchHash, makeRunFolder, modelProblem, startCodex, type CodexCheck, type Env, type Spawn, type Where } from "./codex-launch.ts";
import { macosVersion, mismatch, readProofs, suiteHash } from "./codex-proof.ts";
import { turnPrompt } from "./roles.ts";
import type { AgentRunner, TurnInput } from "./runner.ts";

type RunResult = Awaited<ReturnType<AgentRunner["run"]>>;

/** The most a prompt may hold, in bytes (REQ-98.6). */
const MAX_PROMPT = 200 * 1024;
const VOICE_FOLDER = ".claude/skills/writing-style";
const VOICE_FILES = ["VOICE.md", "LEARNED.md", "SAMPLES.md"];

export const NOT_MACOS = "Codex runs on macOS only, because its sandbox does. Set this agent to claude.";
/** `differs` names what the closest proof got wrong; empty when there's no proof at all. */
export const notProven = (version: string, differs: readonly string[] = []) =>
	`Codex isn't connected: the secrets proof hasn't passed for ${version}${differs.length ? ` (the closest proof differs in ${differs.join(", ")})` : ""}. Run \`npm run proof:codex\``;

/** How much of Codex's stderr a failed turn logs. */
const STDERR_LINES = 20;

const INLINE_VOICE = `Adam's voice is in three files at the end of these instructions: VOICE.md for how he writes, LEARNED.md for what his edits have taught, and SAMPLES.md for examples. Follow them.`;
const NO_FILES = "You have no tools: everything you need is in this message.";

/** The voice files as one text, for an agent that can't load them. A missing one is an error, never a prompt without it. */
export async function readVoice(root: string): Promise<string> {
	const texts = await Promise.all(
		VOICE_FILES.map(async (name) => {
			const file = `${VOICE_FOLDER}/${name}`;
			try {
				return `<file name="${name}">\n${(await readFile(path.join(root, file), "utf8")).trim()}\n</file>`;
			} catch (err) {
				throw new Error(`Can't read \`${file}\` (${(err as NodeJS.ErrnoException).code ?? "unknown error"}), so nothing was sent to Codex`);
			}
		}),
	);
	return texts.join("\n\n");
}

/** Everything Codex gets: the role as a toolless agent can follow it, the voice, and the turn. */
export const codexPrompt = (input: Pick<TurnInput, "agent" | "role" | "context" | "message">, voice: string) =>
	[input.role.replaceAll(VOICE, INLINE_VOICE).replaceAll(READ_ONLY, NO_FILES), voice, turnPrompt(input)].join("\n\n");

export const isLoginProblem = (text: string) => /\b401\b|unauthorized|not logged in|log ?in again|refresh token/i.test(text);

/** Links, keys and e-mail addresses out of Codex's own words. */
const scrub = (text: string) =>
	text
		.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[link removed]")
		.replace(/\b(?:sk|sess|rt)[-_]\S+|\bBearer\s+\S+/gi, "[token removed]")
		.replace(/\S+@\S+/g, "[email removed]");

/** Codex's own reason, fit for the page: no path, address, URL or key (INV-7). */
function failure(text: string): string {
	if (isLoginProblem(text)) return "Codex isn't logged in. Run `codex login`.";
	const clean = scrub(text);
	return clean.trim() ? `Codex failed: ${cleanReason(clean)}` : "Codex failed without saying why";
}

export interface CodexOptions {
	root: string;
	home?: string;
	env?: Env;
	platform?: NodeJS.Platform;
	spawn?: Spawn;
	/** Codex's version and models. */
	check?: CodexCheck;
	voice?: () => Promise<string>;
	macos?: () => Promise<string>;
	/** Where a failed turn's stderr goes: the dev server's console, never the page. */
	log?: (text: string) => void;
}

export function createCodexRunner({
	root,
	home = homedir(),
	env = process.env,
	platform = process.platform,
	spawn,
	check = createCodexCheck({ worktree: root, home, env }, spawn),
	voice = () => readVoice(root),
	macos = macosVersion,
	log = (text) => console.warn(text),
}: CodexOptions): AgentRunner {
	const where: Where = { worktree: root, home, env };

	/** Null when a proof covers this turn. Asked before every one. */
	async function unproven(model: string): Promise<string | null> {
		const [codexVersion, macosNow, suite, proofs] = await Promise.all([check.version(), macos(), suiteHash(), readProofs(home)]);
		const differs = mismatch(proofs, { codexVersion, codexPath: codexBinary(where.env), macos: macosNow, launchHash: launchHash(where), suiteHash: suite, model });
		return differs ? notProven(codexVersion, differs) : null;
	}

	async function reply(input: TurnInput, soFar: { text: string }): Promise<RunResult> {
		const { setting, abort, onDelta, onReset } = input;
		const failed = (error: string): RunResult => ({ text: soFar.text, outcome: "error", error });
		const prompt = codexPrompt(input, await voice());
		const size = Buffer.byteLength(prompt);
		if (size > MAX_PROMPT) return failed(`This turn is ${Math.ceil(size / 1024)} KB, over Codex's cap of ${MAX_PROMPT / 1024} KB, so nothing was sent`);
		if (abort.aborted) return failed("stopped");
		const refusal = await unproven(setting.model);
		if (refusal) return failed(refusal);
		const models = await check.models();
		const unknown = modelProblem(models, setting);
		if (unknown) return failed(`${unknown} Nothing was sent.`);

		const folder = await makeRunFolder(where, models.find((m) => m.slug === setting.model));
		try {
			const controller = new AbortController();
			let refused: string | undefined;
			let turnError: string | undefined;
			let complete = false;
			/** What came can't be used, and nothing more should. */
			const refuse = (why: string) => {
				refused = why;
				controller.abort();
				if (soFar.text && !abort.aborted) onReset();
				soFar.text = "";
			};
			const events = eventReader((event) => {
				if (refused !== undefined || abort.aborted) return;
				if (event.kind === "message") {
					// Only the last message is the reply.
					soFar.text = event.text;
					onReset();
					onDelta(event.text);
				} else if (event.kind === "tool") refuse(`Codex used something other than text (${event.type}), so it was stopped and its reply wasn't used`);
				else if (event.kind === "reroute") refuse(`Codex switched to ${event.to} instead of ${setting.model}, so its reply wasn't used`);
				else if (event.kind === "failed") turnError = event.text;
				else if (event.kind === "done") complete = true;
			});
			let stderr = "";
			const onStderr = (text: string) => {
				stderr = (stderr + text).slice(-64 * 1024);
			};
			const code = await startCodex(setting, { where, folder, stdin: prompt, spawn, signal: AbortSignal.any([abort, controller.signal]), onStdout: events.push, onStderr });
			events.end();
			const why =
				refused ??
				(turnError !== undefined
					? failure(turnError)
					: code !== 0
						? `Codex ended with exit code ${code ?? "unknown"} before the reply was complete`
						: !complete
							? "Codex ended before the reply was complete"
							: undefined);
			if (why === undefined) return { text: soFar.text, outcome: "done" };
			const tail = stderr.trim().split(/\r?\n/).slice(-STDERR_LINES).join("\n");
			if (tail && !abort.aborted) log(`[studio] ${input.agent}'s Codex turn failed (${why}). Codex's stderr, last lines:\n${scrub(tail)}`);
			return failed(why);
		} finally {
			await folder.remove();
		}
	}

	return {
		provider: "codex",
		async run(input) {
			const { abort } = input;
			if (platform !== "darwin") return { text: "", outcome: "error", error: NOT_MACOS };
			if (abort.aborted) return { text: "", outcome: "stopped" };
			const soFar = { text: "" };
			// Stop answers at once. Codex goes away and its folder is removed behind it.
			const stopped = new Promise<RunResult>((done) => abort.addEventListener("abort", () => done({ text: soFar.text, outcome: "stopped" }), { once: true }));
			const replied = reply(input, soFar).catch((err: unknown): RunResult => ({ text: "", outcome: "error", error: err instanceof Error ? err.message : String(err) }));
			return Promise.race([stopped, replied]);
		},
	};
}
