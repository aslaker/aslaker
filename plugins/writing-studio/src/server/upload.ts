// Uploads an image to the site's media bucket with Adam's own wrangler login
// (AD-13). The answer is the key and nothing else: no output of wrangler
// reaches the page but one cleaned line (INV-7).
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BUCKET, imageKey, imageType, MAX_BYTES, tooLarge, WRONG_TYPE } from "../shared/image.ts";
import type { RunResult, Runner } from "./exec.ts";
import { StudioError } from "./files.ts";
import { guardedRun, redact, type GitReader } from "./git.ts";
import { assertWritable } from "./post-files.ts";

export const NOT_SET_UP = "Image upload isn't set up: run `npx wrangler login`";
const CANCELED = "The upload was canceled";
/** 20 MB over a slow line. */
const PUT_MS = 10 * 60_000;

/** One line of a message without colors, paths, e-mail addresses, account ids or tokens. */
export function cleanReason(text: string): string {
	const lines = text
		.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		// wrangler's banner.
		.filter((line) => line && !/^(?:⛅|─|-{3})/u.test(line));
	const line = lines.find((l) => /\[ERROR\]/.test(l)) ?? lines.find((l) => /error|failed/i.test(l)) ?? lines[0] ?? "wrangler didn't say why";
	return redact(line)
		.replace(/^.*\[ERROR\]\s*/, "")
		.replace(/\S+@\S+/g, "[email removed]")
		.replace(/(?<![\w/])~?\/(?:[^\s"'`]*\/)?[^\s"'`]*/g, "[path removed]")
		.replace(/\b[0-9a-f]{32}\b/gi, "[id removed]")
		.replace(/\b[\w-]{40,}\b/g, "[token removed]")
		.slice(0, 200);
}

/** A stream's bytes. Past the limit it reads on without keeping any, so that the answer can say the size. */
async function readImage(body: AsyncIterable<Buffer>): Promise<Buffer> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of body) {
		size += chunk.length;
		if (size <= MAX_BYTES) chunks.push(chunk);
		else chunks.length = 0;
	}
	const problem = tooLarge(size);
	if (problem) throw new StudioError(413, problem);
	return Buffer.concat(chunks);
}

const unwritable = () => {
	// The error names the path.
	throw new StudioError(500, "Upload failed: the image couldn't be written to a temporary file. Is the disk full?");
};

export type Upload = (image: { slug: string; name: string; body: AsyncIterable<Buffer>; signal: AbortSignal }) => Promise<{ key: string }>;

export function createUpload({ root, run, git }: { root: string; run: Runner; git: GitReader }): Upload {
	async function wrangler(args: readonly string[], signal: AbortSignal): Promise<RunResult> {
		try {
			return await guardedRun(root, run, "wrangler", args, { signal, timeoutMs: PUT_MS });
		} catch (err) {
			if (signal.aborted) throw new StudioError(499, CANCELED);
			throw new StudioError(502, `Upload failed: ${cleanReason(err instanceof Error ? err.message : String(err))}`);
		}
	}

	return async ({ slug, name, body, signal }) => {
		const bytes = await readImage(body).catch((err: unknown) => {
			// The page went away halfway through the file.
			throw signal.aborted ? new StudioError(499, CANCELED) : err;
		});
		const type = imageType(bytes);
		if (!type) throw new StudioError(415, WRONG_TYPE);
		assertWritable(slug, await git.currentBranch());

		const who = await wrangler(["whoami", "--json"], signal);
		if (who.code !== 0) {
			// Its output has Adam's e-mail address when he is logged in, so none of it goes on as it is.
			const said = `${who.stdout}\n${who.stderr}`;
			if (/"loggedIn"\s*:\s*false|not (?:logged in|authenticated)|wrangler login/i.test(said)) throw new StudioError(503, NOT_SET_UP);
			throw new StudioError(502, `Upload failed: ${/\[ERROR\]/.test(who.stderr) ? cleanReason(who.stderr) : "wrangler couldn't check its login"}`);
		}

		const key = imageKey(slug, createHash("sha256").update(bytes).digest("hex").slice(0, 12), name, type);
		const dir = await mkdtemp(path.join(tmpdir(), "studio-upload-")).catch(unwritable);
		try {
			const file = path.join(dir, "image");
			await writeFile(file, bytes, { mode: 0o600 }).catch(unwritable);
			const put = await wrangler(["r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--content-type", type, "--remote"], signal);
			if (put.code !== 0) throw new StudioError(502, `Upload failed: ${cleanReason(`${put.stderr}\n${put.stdout}`)}`);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
		return { key };
	};
}
