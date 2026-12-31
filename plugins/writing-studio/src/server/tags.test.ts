// @vitest-environment node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, expect, it } from "vitest";

import { readTags } from "./tags.ts";
import { makeRepo } from "./test-fixtures.ts";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

it("reads the list fresh, says when there's none, and names a file it can't use (REQ-65, REQ-66)", async () => {
	const { root, cleanup } = await makeRepo();
	cleanups.push(cleanup);
	expect(await readTags(root)).toEqual({ tags: null });
	await mkdir(path.join(root, "src/data"), { recursive: true });
	const list = (text: string) => writeFile(path.join(root, "src/data/tags.json"), text);
	await list('["ai", "writing"]');
	expect(await readTags(root)).toEqual({ tags: ["ai", "writing"] });
	for (const text of ['{"ai": true}', '["ai", 1]', "[ai"]) {
		await list(text);
		expect(await readTags(root)).toEqual({ tags: null, error: expect.stringContaining("src/data/tags.json has to be") });
	}
});
