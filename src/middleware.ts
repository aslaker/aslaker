import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { DEV_SCHEDULER_PATH, DEV_TARGET_VAR, injectProdBanner, isDevBypassPath, parseDevTarget } from './lib/dev-target';

// Redirects are handled by the Cloudflare Worker (src/worker.ts).
//
// `npm run dev:prod` (docs/dev-against-production.md) runs the dev server
// against the production D1 and R2. Its generated wrangler config sets
// EMDASH_DEV_TARGET=prod; wrangler.jsonc never does, so none of this runs
// under `npm run dev` or in production. EmDash's middleware runs before this
// one, but its routes run after, so the blocks below stop them.
export const onRequest = defineMiddleware(async (context, next) => {
	if (!import.meta.env.DEV) return next();
	const vars = env as unknown as Record<string, string | undefined>;
	if (parseDevTarget(vars[DEV_TARGET_VAR]) !== 'prod') return next();

	const { pathname } = context.url;
	if (isDevBypassPath(pathname)) {
		return new Response(
			'Dev bypass is disabled under npm run dev:prod: it would apply seed.json and create an admin user in the production database.\n' +
				'Sign in as your local admin instead. One-time setup: docs/dev-against-production.md\n',
			{ status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } },
		);
	}
	// The dev server's stand-in for cron. Answer it without running
	// maintenance against production; production's own cron does that.
	if (pathname === DEV_SCHEDULER_PATH) {
		return new Response(null, { status: 204 });
	}

	const response = await next();
	if (!response.headers.get('content-type')?.includes('text/html')) return response;
	const headers = new Headers(response.headers);
	headers.delete('content-length');
	return new Response(injectProdBanner(await response.text()), {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
});
