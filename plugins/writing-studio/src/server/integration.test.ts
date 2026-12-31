// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { writingStudioDev } from "./integration.mjs";

const createStudioMiddleware = vi.hoisted(() => vi.fn(() => vi.fn()));
vi.mock("./middleware.ts", () => ({ createStudioMiddleware }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({ query: vi.fn() }));

/** Runs the integration's config hook as Astro would for `command`. */
function setup(command: "dev" | "build" | "preview" | "sync") {
	const updateConfig = vi.fn();
	const injectRoute = vi.fn();
	const hook = writingStudioDev().hooks["astro:config:setup"]!;
	hook({ command, config: { root: new URL("file:///repo/") }, updateConfig, injectRoute } as never);
	return { updateConfig, injectRoute };
}

describe("writingStudioDev", () => {
	it.each(["build", "preview", "sync"] as const)("adds nothing under astro %s", (command) => {
		const { updateConfig, injectRoute } = setup(command);
		expect(updateConfig).not.toHaveBeenCalled();
		expect(injectRoute).not.toHaveBeenCalled();
	});

	it("adds one serve-only Vite plugin that runs before the others under astro dev", () => {
		const { updateConfig } = setup("dev");

		expect(updateConfig).toHaveBeenCalledTimes(1);
		const plugins = updateConfig.mock.calls[0]![0].vite.plugins;
		expect(plugins).toHaveLength(1);
		expect(plugins[0]).toMatchObject({ apply: "serve", enforce: "pre" });
		expect(plugins[0].configureServer).toBeTypeOf("function");
	});

	it("gives the middleware Vite's file watcher on the first request", async () => {
		const watcher = { on: vi.fn() };
		const use = vi.fn();
		setup("dev").updateConfig.mock.calls[0]![0].vite.plugins[0].configureServer({ watcher, middlewares: { use } });
		const next = vi.fn();
		use.mock.calls[0]![0]({ url: "/__studio/state" }, {}, next);
		await vi.waitFor(() => expect(createStudioMiddleware.mock.results[0]?.value).toHaveBeenCalledTimes(1));
		expect(createStudioMiddleware).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ watcher }));
		expect(next).not.toHaveBeenCalled();
	});

	it("bundles the page's packages up front, so Vite never reloads the page for one it finds late", () => {
		const { include } = setup("dev").updateConfig.mock.calls[0]![0].vite.optimizeDeps;
		const app = new URL("../app/", import.meta.url);
		const imports = readdirSync(app)
			.filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
			.flatMap((name) => [...readFileSync(new URL(name, app), "utf8").matchAll(/from "((?:@codemirror|@lezer)\/[^"]+)"/g)].map((m) => m[1]!));
		expect(new Set(imports).size).toBeGreaterThan(3);
		expect(include).toEqual(expect.arrayContaining([...new Set(imports)]));
	});

	it("adds the /studio page under astro dev, from a file that exists", () => {
		const { injectRoute } = setup("dev");

		expect(injectRoute).toHaveBeenCalledTimes(1);
		const route = injectRoute.mock.calls[0]![0];
		expect(route).toMatchObject({ pattern: "/studio", prerender: false });
		expect(existsSync(route.entrypoint)).toBe(true);
	});
});
