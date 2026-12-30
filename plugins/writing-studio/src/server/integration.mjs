// @ts-check
// Dev-only Astro integration for the Writing Studio: adds the /studio page and
// serves its API at /__studio/* from the Vite dev server, which is Node, so it
// can read and write repo files and run the Claude Agent SDK. The site itself runs in workerd.
//
// Imports nothing at module scope beyond node: built-ins, so `astro build`
// never loads the server code or the SDK. The first /__studio request loads
// them. See ../../adr-dev-only-registration.md.
import { fileURLToPath } from "node:url";

const PREFIX = "/__studio";

// Bundled before the page asks for them. Found late, Vite would bundle them on
// the spot and reload the page to use them.
const PAGE_PACKAGES = [
	"@codemirror/commands",
	"@codemirror/lang-markdown",
	"@codemirror/language",
	"@codemirror/state",
	"@codemirror/view",
	"@lezer/highlight",
	// Through src/lib/posts.ts, for heroUrl().
	"astro/zod",
	"diff",
	"yaml",
];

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
				updateConfig({
					vite: {
						plugins: [studioVitePlugin(fileURLToPath(config.root))],
						optimizeDeps: { include: PAGE_PACKAGES },
					},
				});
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
	/** @param {import("./saver.ts").Watcher} watcher */
	const load = (watcher) =>
		(handler ??= Promise.all([import("./middleware.ts"), import("@anthropic-ai/claude-agent-sdk")]).then(
			([{ createStudioMiddleware }, { query }]) => createStudioMiddleware({ root, query, watcher }),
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
				load(server.watcher).then(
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
