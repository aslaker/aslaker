// @vitest-environment node
// The EmDash studio page, its hand-off and its garden and session routes are
// gone (REQ-102), and nothing sends anyone there anymore.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const plugin = path.resolve(import.meta.dirname, "..");
const root = path.resolve(plugin, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
/** The plugin's own code, without tests. */
const sources = readdirSync(path.join(plugin, "src"), { recursive: true, withFileTypes: true })
	.filter((e) => e.isFile() && /\.(?:ts|tsx|mjs|astro)$/.test(e.name) && !/\.test\./.test(e.name))
	.map((e) => path.relative(root, path.join(e.parentPath, e.name)));

describe("the old studio (REQ-102)", () => {
	it("has no page, descriptor, hand-off or first-draft PR left", () => {
		for (const gone of ["src/admin", "src/index.mjs", "src/server/handoff.ts", "src/server/pr.ts", "src/shared/garden.ts"]) expect(existsSync(path.join(plugin, gone)), gone).toBe(false);
		expect(sources.length).toBeGreaterThan(40);
		for (const file of sources) {
			expect(read(file), file).not.toMatch(/writingStudioPlugin|definePlugin|mcp__emdash|EMDASH_(?:TOKEN|URL)|digital-garden|blog-drafts|openDraftPr/);
			// As a route: "/garden", or a name in a route's pattern.
			expect(read(file), file).not.toMatch(/["'`]\/(?:garden|sessions|drafts|hand-off)["'`/]|\\\/(?:garden|sessions|drafts|hand-off)\b/);
		}
	});

	it("isn't registered with EmDash, and the package has only the dev integration", () => {
		expect(read("astro.config.mjs")).not.toMatch(/writingStudioPlugin|plugins:/);
		expect(read("astro.config.mjs")).toContain("writingStudioDev()");
		const { name, exports, peerDependencies } = JSON.parse(read("plugins/writing-studio/package.json")) as Record<string, unknown>;
		// check-no-studio looks for the name in the build.
		expect({ name, exports, peerDependencies }).toEqual({ name: "@local/emdash-writing-studio", exports: { "./dev": "./src/server/integration.mjs" }, peerDependencies: undefined });
		expect(read(".dev.vars.example")).not.toMatch(/EMDASH_TOKEN|EMDASH_URL|hand-off/);
	});

	it.each(["CLAUDE.md", ".claude/skills/finish-writing/SKILL.md", ".claude/skills/start-writing/SKILL.md"])("%s names no hand-off and no EmDash studio page (REQ-102.1 to REQ-102.3)", (file) => {
		expect(read(file)).not.toMatch(/hand-?off|EmDash draft|plugins\/writing-studio\/studio|_emdash\/admin\/(?:plugins|content)|old EmDash studio|garden link|first-draft PR/i);
		expect(read(file)).toContain("/studio");
	});

	it("start-writing opens no EmDash admin page (REQ-102.3)", () => {
		expect(read(".claude/skills/start-writing/SKILL.md")).not.toMatch(/dev-bypass|_emdash/);
	});
});
