// @vitest-environment node
// The real runner, for what an upload needs: wrangler is only in node_modules/.bin, and Cancel has to stop it.
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { defaultRun } from "./exec.ts";

const dirs: string[] = [];
afterEach(async () => {
	for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A folder with one command of its own. */
async function withCommand(script: string) {
	const cwd = await realpath(await mkdtemp(path.join(tmpdir(), "studio-exec-")));
	dirs.push(cwd);
	const bin = path.join(cwd, "node_modules", ".bin");
	await mkdir(bin, { recursive: true });
	await writeFile(path.join(bin, "studio-only-here"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
	return cwd;
}

it("starts a command that's only in the folder's node_modules/.bin", async () => {
	const cwd = await withCommand('echo "$PWD $1"; exit 3');
	expect(await defaultRun("studio-only-here", ["a b"], { cwd })).toEqual({ code: 3, stdout: `${cwd} a b\n`, stderr: "" });
});

it("rejects and ends the process when it's aborted", async () => {
	const cwd = await withCommand("echo $$ > pid; exec sleep 30");
	const abort = new AbortController();
	const running = defaultRun("studio-only-here", [], { cwd, signal: abort.signal }).then(() => "ended", (err: Error) => err.name);
	const pid = await vi.waitFor(async () => {
		const n = Number(await readFile(path.join(cwd, "pid"), "utf8"));
		expect(n).toBeGreaterThan(0);
		return n;
	}, { timeout: 5000 });
	abort.abort();
	expect(await running).toBe("AbortError");
	await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow("ESRCH"), { timeout: 5000 });
});
