// The Writing Studio EmDash plugin: the admin page. Its data comes from the
// dev-only /__studio middleware (./server/integration.mjs). See
// docs/plans/2026-12-15-writing-studio.md.
import { definePlugin } from "emdash";

const id = "writing-studio";
const version = "0.0.1";
const adminEntry = "@local/emdash-writing-studio/admin";

/** Descriptor for astro.config.mjs. Register only under `astro dev`. */
export function writingStudioPlugin() {
	return { id, version, format: /** @type {const} */ ("native"), entrypoint: "@local/emdash-writing-studio", adminEntry };
}

export function createPlugin() {
	return definePlugin({
		id,
		version,
		admin: {
			entry: adminEntry,
			pages: [{ path: "/studio", label: "Writing Studio", icon: "pen-nib" }],
		},
	});
}

export default createPlugin;
