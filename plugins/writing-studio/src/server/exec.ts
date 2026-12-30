// Runs git, gh and wrangler: the one place the studio starts a command. What
// may run is the guard's to say (git.ts); tests pass their own Runner.
import { execFile } from "node:child_process";
import path from "node:path";

/** How a command ended. A command that couldn't start (ENOENT) or was stopped rejects instead. */
export interface RunResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface RunOptions {
	cwd: string;
	/** Stops the command, which then rejects with an AbortError. */
	signal?: AbortSignal;
	/** How long it may take. Two minutes when it isn't given. */
	timeoutMs?: number;
}

export type Runner = (file: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

const TIMEOUT_MS = 120_000;

/** `PATH` with the repo's own commands first: wrangler is only in node_modules/.bin. */
const pathIn = (cwd: string) => [path.join(cwd, "node_modules", ".bin"), process.env.PATH].filter(Boolean).join(path.delimiter);

/**
 * Runs a command with no shell, prompts turned off, so a push or gh that
 * wants credentials fails instead of waiting for input.
 */
export const defaultRun: Runner = (file, args, { cwd, signal, timeoutMs = TIMEOUT_MS }) =>
	new Promise((resolve, reject) => {
		execFile(
			file,
			[...args],
			{
				cwd,
				signal,
				timeout: timeoutMs,
				maxBuffer: 4 * 1024 * 1024,
				env: { ...process.env, PATH: pathIn(cwd), GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
			},
			(err, stdout, stderr) => {
				if (!err) return resolve({ code: 0, stdout, stderr });
				const code = (err as { code?: unknown }).code;
				if (typeof code === "number") return resolve({ code, stdout, stderr });
				if (!signal?.aborted && (err as { killed?: boolean }).killed) {
					return reject(new Error(`${file} took longer than ${timeoutMs / 1000}s and was stopped`));
				}
				reject(err);
			},
		);
	});
