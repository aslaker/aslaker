// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { writingStudioDev } from "./integration.mjs";

/** Runs the integration's config hook as Astro would for `command`. */
function setup(command: "dev" | "build" | "preview" | "sync") {
	const updateConfig = vi.fn();
	const hook = writingStudioDev().hooks["astro:config:setup"]!;
	hook({ command, config: { root: new URL("file:///repo/") }, updateConfig } as never);
	return updateConfig;
}

describe("writingStudioDev", () => {
	it.each(["build", "preview", "sync"] as const)("adds nothing under astro %s", (command) => {
		expect(setup(command)).not.toHaveBeenCalled();
	});

	it("adds one serve-only Vite plugin that runs before the others under astro dev", () => {
		const updateConfig = setup("dev");

		expect(updateConfig).toHaveBeenCalledTimes(1);
		const plugins = updateConfig.mock.calls[0]![0].vite.plugins;
		expect(plugins).toHaveLength(1);
		expect(plugins[0]).toMatchObject({ apply: "serve", enforce: "pre" });
		expect(plugins[0].configureServer).toBeTypeOf("function");
	});
});
