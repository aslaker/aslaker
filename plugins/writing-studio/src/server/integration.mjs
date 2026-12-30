// @ts-check
// Dev-only Astro integration for the Writing Studio: adds the /studio page and
// serves its API at /__studio/* from the Vite dev server, which is Node, so it can read and write repo files and
// run the Claude Agent SDK. The site itself runs in workerd.
//
// Imports nothing at module scope beyond node: built-ins, so `astro build`
// never loads the server code or the SDK. The first /__studio request loads
// them. See docs/plans/2026-12-15-writing-studio.md.
import { fileURLToPath } from "node:url";

const PREFIX = "/__studio";

/** @returns {import("astro").AstroIntegration} */
export function writingStudioDev() {
	return {
		name: "writing-studio-dev",
		hooks: {
			"astro:config:setup": ({ command, config, updateConfig, injectRoute }) => {
				if (command !== "dev") return;
				injectRoute({
					pattern: "/studio",
					entrypoint: fileURLToPath(new URL("../app/studio.astro", import.meta.url)),
					prerender: false,
				});
				updateConfig({ vite: { plugins: [studioVitePlugin(fileURLToPath(config.root))] } });
			},
		},
	};
}

/**
 * @param {string} root the repo root
 * @returns {import("vite").Plugin}
 */
function studioVitePlugin(root) {
	/** @type {Promise<import("./middleware.ts").StudioHandler> | undefined} */
	let handler;
	const load = () =>
		(handler ??= Promise.all([import("./middleware.ts"), import("@anthropic-ai/claude-agent-sdk")]).then(
			([{ createStudioMiddleware }, { query }]) => createStudioMiddleware({ root, query }),
		));

	return {
		name: "writing-studio-dev",
		apply: "serve",
		// Before the Cloudflare plugin, which forwards everything else to workerd.
		enforce: "pre",
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const path = (req.url ?? "").split("?")[0] ?? "";
				if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return next();
				load().then(
					(handle) => handle(req, res, next),
					(err) => {
						handler = undefined;
						next(err);
					},
				);
			});
		},
	};
}
