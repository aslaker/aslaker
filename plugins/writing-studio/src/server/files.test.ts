// @vitest-environment node
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readDevVar } from "./files.ts";
import { makeRepo } from "./test-fixtures.ts";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
	await cleanup?.();
	cleanup = undefined;
});

async function repo() {
	const r = await makeRepo();
	cleanup = r.cleanup;
	return r.root;
}

describe("readDevVar", () => {
	it("reads a variable from .dev.vars, or undefined when the file or variable is missing", async () => {
		const root = await repo();
		expect(await readDevVar(root, "TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "# comment\nOTHER=1\n");
		expect(await readDevVar(root, "TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "TOKEN=\n");
		expect(await readDevVar(root, "TOKEN")).toBeUndefined();

		await writeFile(path.join(root, ".dev.vars"), "# TOKEN=commented\nTOKEN = ec_pat_abc  \r\nX=2\n");
		expect(await readDevVar(root, "TOKEN")).toBe("ec_pat_abc");

		await writeFile(path.join(root, ".dev.vars"), 'export TOKEN="ec_pat_q"\n');
		expect(await readDevVar(root, "TOKEN")).toBe("ec_pat_q");
	});

	it("drops the quotes of a quoted value with a trailing comment", async () => {
		const root = await repo();
		await writeFile(path.join(root, ".dev.vars"), 'TOKEN="abc" # note\n');
		expect(await readDevVar(root, "TOKEN")).toBe("abc");
		await writeFile(path.join(root, ".dev.vars"), "TOKEN='abc'   # note with 'quotes'\n");
		expect(await readDevVar(root, "TOKEN")).toBe("abc");
	});
});
