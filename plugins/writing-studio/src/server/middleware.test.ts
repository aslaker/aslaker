// @vitest-environment node
// The /__studio handler: who may ask, and one post from Finish to Publish
// through the routes. Each route's own cases are beside its module.
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseFrontMatter } from "../shared/front-matter.ts";
import type { PostView } from "../shared/post.ts";
import type { Preflight } from "../shared/preflight.ts";
import { withPostFields, type SuggestEvent } from "../shared/finish.ts";
import { fakeClaude, serveAgents } from "./agents/agent-fixtures.ts";
import { draftPost, makeStudioRepo } from "./git-fixtures.ts";
import type { PublishResult } from "./publish.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup() {
	const repo = await makeStudioRepo({ files: { "posts/a/post.md": draftPost(), "src/data/tags.json": '["ai"]\n' } });
	cleanups.push(repo.cleanup);
	const claude = fakeClaude();
	const studio = await serveAgents(repo, claude, { fetch: (async () => new Response(null, { status: 200 })) as never, lookup: async () => [{ address: "93.184.216.34" }] });
	cleanups.push(studio.close, studio.settle);
	return { repo, claude, studio };
}

describe("origin check", () => {
	it("refuses a request from another origin with 403", async () => {
		const { repo, studio } = await setup();
		for (const Origin of ["https://evil.example", "null"]) {
			for (const [method, route] of [["GET", "/posts"], ["POST", "/posts/a/save"], ["POST", "/posts/a/publish"], ["POST", "/upload?slug=a&name=x.png"]] as const) {
				expect((await fetch(`${studio.base}${route}`, { method, headers: { Origin } })).status, route).toBe(403);
			}
		}
		expect(repo.commands).toEqual([]);
	});

	it("allows the dev server's own origin and requests with no Origin", async () => {
		const { studio } = await setup();
		expect((await fetch(`${studio.base}/posts`, { headers: { Origin: new URL(studio.base).origin } })).status).toBe(200);
		expect((await fetch(`${studio.base}/posts`)).status).toBe(200);
	});

	it("passes everything outside /__studio on, and answers unknown routes with 404", async () => {
		const { studio } = await setup();
		const { origin } = new URL(studio.base);
		for (const route of ["/blog", "/_emdash/admin", "/__studiox"]) expect(await (await fetch(`${origin}${route}`)).text()).toBe("");
		for (const [method, route] of [["GET", "/nope"], ["GET", "/garden"], ["GET", "/drafts"], ["POST", "/sessions"], ["GET", "/sessions/a"], ["GET", "/posts/a/publish"], ["POST", "/posts/a/preflight"], ["GET", "/upload"]] as const) {
			expect((await studio.call(method, route, method === "POST" ? {} : undefined)).status, route).toBe(404);
		}
	});
});

it("takes a drafted post through Finish and Publish (REQ-73)", async () => {
	const { repo, claude, studio } = await setup();
	const answers: string[] = [];
	const call = async <T>(method: string, route: string, body?: unknown) => {
		const { status, body: answer } = await studio.call<T>(method, `/posts/a${route}`, body);
		expect(status, `${route}: ${JSON.stringify(answer)}`).toBe(200);
		answers.push(JSON.stringify(answer));
		return answer;
	};
	const edits = async (typed: Parameters<typeof withPostFields>[1]) => {
		const { files, contentHash } = await call<PostView>("GET", "");
		return { base: contentHash, files: withPostFields(files, typed) };
	};
	await call("POST", "/step", { ...(await edits({})), to: "finish" });
	expect((await studio.call("GET", "/tags")).body).toEqual({ tags: ["ai"] });

	claude.state.scripts.clio = 'Plain.\n<proposal>{"description": "From Clio."}</proposal>';
	const asked = await studio.begin<SuggestEvent>({ field: "description" }, {}, { route: "suggest" });
	await asked.done;
	const suggested = asked.events.flatMap((e) => (e.type === "suggestion" ? e.data.texts : []));

	const upload = await fetch(`${studio.base}/upload?slug=a&name=hero.png`, { method: "POST", body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
	const { key: hero } = (await upload.json()) as { key: string };
	const fields = { title: "Final title", description: suggested[0]!, excerpt: "In the list.", tags: ["ai", "agents"], hero, heroAlt: "A stack of paper" };

	// Not before every row passes.
	expect((await studio.call("POST", "/posts/a/step", { ...(await edits({ ...fields, heroAlt: null })), to: "publish" })).body).toMatchObject({ code: "preflight" });
	// The step change's own push goes on after its answer.
	await studio.settle();
	const pushes = repo.pushes();
	await call("POST", "/step", { ...(await edits(fields)), to: "publish" });
	const { rows } = await call<Preflight>("GET", "/preflight");
	expect(rows.map((r) => [r.id, r.result])).toEqual([["title", "pass"], ["description", "pass"], ["excerpt", "pass"], ["tags", "pass"], ["tag-list", "warn"], ["hero", "pass"], ["todos", "pass"], ["links", "pass"]]);
	expect(repo.pushes()).toBe(pushes);

	const result = await call<PublishResult>("POST", "/publish", await edits({}));
	expect(result.rows.map((r) => r.state)).toEqual(["done", "done", "done", "running", "pending"]);
	const log = await repo.log();
	expect(log.filter((c) => c.subject === "Publish a")).toEqual([{ subject: "Publish a", trailers: ["Studio-Author: human", "Studio-Step: publish", "Studio-Post: a"], paths: ["posts/a/post.md"] }]);
	expect(log.every((c) => c.paths.every((p) => p.startsWith("posts/a/")))).toBe(true);
	expect(repo.pushes()).toBe(pushes + 1);
	expect((await repo.git("ls-remote", "origin", "refs/heads/blog/a")).split("\t")[0]).toBe(result.sha);
	expect(await repo.gh.calls("pr ready")).toEqual([["pr", "ready", "97"]]);
	const { publishedAt, ...data } = parseFrontMatter(await repo.read("posts/a/post.md")).data;
	expect(data).toEqual({ ...fields, stage: "published" });
	expect(publishedAt).toEqual(expect.any(String));

	// INV-7: wrangler said an e-mail address, and the upload had a temp file.
	for (const answer of answers) expect(answer).not.toMatch(/adam@example|studio-upload-|loggedIn/);
});
