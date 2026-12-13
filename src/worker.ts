/**
 * Cloudflare Worker entry point.
 *
 * EmDashWorker serves the Astro app (prerendered pages, the blog and the
 * EmDash admin) and runs the cron that publishes scheduled posts. This
 * subclass adds the redirect to https://adamslaker.dev on top.
 *
 * `Env` comes from worker-configuration.d.ts. Run `npm run cf-typegen`
 * after changing bindings or vars in wrangler.jsonc.
 */

import { EmDashWorker } from '@emdash-cms/cloudflare/worker';
import { redirectToPrimary } from './lib/redirect';

export default class SiteWorker extends EmDashWorker {
	override fetch(request: Request): Response | Promise<Response> {
		return redirectToPrimary(request) ?? super.fetch(request);
	}
}

// Durable Objects and RPC entrypoints EmDash needs (co-editing rooms and the
// plugin sandbox bridge).
export { EmDashRoom, EmDashRoomSite, PluginBridge } from '@emdash-cms/cloudflare/worker';
