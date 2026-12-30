// @vitest-environment node
import { existsSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { writingStudioDev } from "./integration.mjs";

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

	it("adds the /studio page under astro dev, from a file that exists", () => {
		const { injectRoute } = setup("dev");

		expect(injectRoute).toHaveBeenCalledTimes(1);
		const route = injectRoute.mock.calls[0]![0];
		expect(route).toMatchObject({ pattern: "/studio", prerender: false });
		expect(existsSync(route.entrypoint)).toBe(true);
	});
});
