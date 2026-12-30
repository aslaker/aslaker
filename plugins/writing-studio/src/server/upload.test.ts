// @vitest-environment node
// Uploads through the route, with a stand-in for wrangler: no bucket, no login.
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { BUCKET, MAX_BYTES } from "../shared/image.ts";
import { fakeClaude, serveAgents } from "./agents/agent-fixtures.ts";
import { draftPost, makeStudioRepo } from "./git-fixtures.ts";
import { cleanReason } from "./upload.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("pixels")]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

async function setup() {
	const repo = await makeStudioRepo({ files: { "posts/a/post.md": draftPost(), "posts/b/post.md": draftPost() } });
	cleanups.push(repo.cleanup);
	const studio = await serveAgents(repo, fakeClaude());
	cleanups.push(studio.close);
	const upload = async (body: Buffer, { slug = "a", name = "My Héro (1).PNG", signal }: { slug?: string; name?: string; signal?: AbortSignal } = {}) => {
		const res = await fetch(`${studio.base}/upload?${new URLSearchParams({ slug, name })}`, { method: "POST", body: new Uint8Array(body), signal });
		return { status: res.status, body: (await res.json()) as { key?: string; error?: string } };
	};
	return { repo, upload, calls: () => repo.commands.filter(([file]) => file === "wrangler") };
}

describe("POST /upload", () => {
	it("puts a PNG in the bucket through the guard and answers only its key (REQ-67, REQ-67.1, INV-7)", async () => {
		const { repo, upload, calls } = await setup();
		const answer = repo.wrangler.answer;
		let file = "";
		repo.wrangler.answer = async (args, options) => {
			if (args[0] !== "whoami") {
				file = args[args.indexOf("--file") + 1]!;
				expect(await readFile(file)).toEqual(PNG);
				expect((await stat(file)).mode & 0o777).toBe(0o600);
			}
			return answer(args, options);
		};
		const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
		const { status, body } = await upload(PNG);
		expect(status).toBe(200);
		expect(body).toEqual({ key: expect.stringMatching(/^blog\/a\/[0-9a-f]{12}-my-hero-1\.png$/) });
		expect(calls()).toEqual([
			["wrangler", "whoami", "--json"],
			["wrangler", "r2", "object", "put", `adamslaker-dev-media/${body.key}`, "--file", file, "--content-type", "image/png", "--remote"],
		]);
		expect(existsSync(path.dirname(file))).toBe(false);
		for (const log of logs) expect(log).not.toHaveBeenCalled();
		// The same bytes get the same key.
		expect((await upload(PNG)).body.key).toBe(body.key);
	});

	it("goes by the first bytes, not the name, and never starts wrangler for a wrong one (REQ-68)", async () => {
		const { upload, calls } = await setup();
		for (const body of [Buffer.from("GIF89a..."), Buffer.from("<svg/>"), Buffer.alloc(0)]) {
			expect(await upload(body, { name: "x.png" })).toEqual({ status: 415, body: { error: "Only JPEG, PNG and WebP images work, up to 20 MB" } });
		}
		expect(await upload(Buffer.concat([JPEG, Buffer.alloc(24 * 1024 * 1024 - 4)]))).toEqual({ status: 413, body: { error: "Too large (24 MB, limit 20 MB)" } });
		expect(calls()).toEqual([]);
		expect((await upload(Buffer.concat([JPEG, Buffer.alloc(MAX_BYTES - 4)]), { name: "x.png" })).body.key).toMatch(/-x\.jpg$/);
	});

	it("refuses another worktree's post", async () => {
		const { upload, calls } = await setup();
		for (const slug of ["b", "", "../a"]) expect((await upload(PNG, { slug })).status).toBe(403);
		expect(calls()).toEqual([]);
	});

	it("says how to log in, and puts nothing (REQ-70)", async () => {
		const { repo, upload, calls } = await setup();
		repo.wrangler.answer = async () => ({ code: 1, stdout: '{\n  "loggedIn": false\n}', stderr: "" });
		expect(await upload(PNG)).toMatchObject({ body: { error: "Image upload isn't set up: run `npx wrangler login`" } });
		expect(calls()).toHaveLength(1);
	});

	it("gives another reason in one clean line, and removes the temp file (INV-7)", async () => {
		const { repo, upload } = await setup();
		const answer = repo.wrangler.answer;
		let file = "";
		repo.wrangler.answer = async (args, options) => {
			if (args[0] === "whoami") return answer(args, options);
			file = args[args.indexOf("--file") + 1]!;
			return { code: 1, stdout: "", stderr: `\u001b[31m✘ \u001b[41;31m[\u001b[41;97mERROR\u001b[41;31m]\u001b[0m Can't send ${file} for adam@example.com (0123456789abcdef0123456789abcdef)\n\nmore` };
		};
		const { status, body } = await upload(PNG);
		expect(status).toBe(502);
		expect(body.error).toBe("Upload failed: Can't send [path removed] for [email removed] ([id removed])");
		expect(existsSync(file)).toBe(false);

		repo.wrangler.answer = async () => {
			throw Object.assign(new Error("spawn wrangler ENOENT"), { code: "ENOENT" });
		};
		expect((await upload(PNG)).body.error).toBe("Upload failed: wrangler isn't installed or isn't on PATH");
		repo.wrangler.answer = async () => ({ code: 1, stdout: '{"email":"adam@example.com"}', stderr: "adam@example.com" });
		expect((await upload(PNG)).body.error).toBe("Upload failed: wrangler couldn't check its login");
	});

	it("says a temp file couldn't be written, without its path (INV-7)", async () => {
		const { upload, calls } = await setup();
		const log = vi.spyOn(console, "error");
		vi.stubEnv("TMPDIR", "/nowhere/secret-temp");
		const { status, body } = await upload(PNG);
		expect(status).toBe(500);
		expect(body.error).toBe("Upload failed: the image couldn't be written to a temporary file. Is the disk full?");
		expect(log).not.toHaveBeenCalled();
		expect(calls()).toHaveLength(1);
	});

	it("stops wrangler when the page cancels or goes away (REQ-67.2)", async () => {
		const { repo, upload } = await setup();
		const answer = repo.wrangler.answer;
		let file = "";
		let stopped = false;
		repo.wrangler.answer = async (args, options) => {
			if (args[0] === "whoami") return answer(args, options);
			file = args[args.indexOf("--file") + 1]!;
			return new Promise((_, reject) => options.signal!.addEventListener("abort", () => ((stopped = true), reject(new Error("aborted")))));
		};
		const cancel = new AbortController();
		const sending = upload(PNG, { signal: cancel.signal }).catch((err: Error) => err.name);
		await vi.waitFor(() => expect(file).not.toBe(""));
		cancel.abort();
		expect(await sending).toBe("AbortError");
		await vi.waitFor(() => expect(stopped && !existsSync(file)).toBe(true));
	});
});

it("cleans a command line out of an error", () => {
	expect(cleanReason("Command failed: wrangler r2 object put adamslaker-dev-media/blog/a/x.png --file /private/var/folders/x/image --remote")).not.toMatch(/private|folders/);
	expect(cleanReason("⛅️ wrangler 4.171.1\n───────\nfetch failed")).toBe("fetch failed");
	expect(cleanReason("")).toBe("wrangler didn't say why");
});

it("uploads to the bucket the site reads (wrangler.jsonc)", async () => {
	const config = await readFile(path.resolve(import.meta.dirname, "../../../../wrangler.jsonc"), "utf8");
	expect(/"binding": "MEDIA",\s*"bucket_name": "([^"]+)"/.exec(config)![1]).toBe(BUCKET);
});
