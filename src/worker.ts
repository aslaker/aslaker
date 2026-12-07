/**
 * Cloudflare Worker entry point.
 *
 * EmDashWorker serves the Astro app (prerendered pages, the blog and the
 * EmDash admin) and runs the cron that publishes scheduled posts. This
 * subclass adds the old domain redirect on top.
 *
 * `Env` comes from worker-configuration.d.ts. Run `npm run cf-typegen`
 * after changing bindings or vars in wrangler.jsonc.
 */

import { EmDashWorker } from '@emdash-cms/cloudflare/worker';

const PRIMARY_DOMAIN = 'adamslaker.dev';

// Hosts routed to this Worker in wrangler.jsonc that should send visitors to
// the primary domain. Anything else (localhost, workers.dev previews) is
// served as is, so `wrangler dev` keeps working.
const REDIRECT_HOSTS = new Set(['www.adamslaker.dev', 'adamslaker.com', 'www.adamslaker.com']);

export function redirectToPrimary(request: Request): Response | null {
	const url = new URL(request.url);
	if (!REDIRECT_HOSTS.has(url.hostname)) return null;
	const target = new URL(url.pathname + url.search, `https://${PRIMARY_DOMAIN}`);
	return Response.redirect(target.toString(), 301);
}

export default class SiteWorker extends EmDashWorker {
	override fetch(request: Request): Response | Promise<Response> {
		return redirectToPrimary(request) ?? super.fetch(request);
	}
}

// Durable Objects and RPC entrypoints EmDash needs (co-editing rooms and the
// plugin sandbox bridge).
export { EmDashRoom, EmDashRoomSite, PluginBridge } from '@emdash-cms/cloudflare/worker';
