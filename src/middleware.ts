import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { DEV_TARGET_VAR, injectProdBanner, parseDevTarget, prodGuardResponse } from './lib/dev-target';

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
	const target = parseDevTarget(vars[DEV_TARGET_VAR]);
	if (target !== 'prod') return next();

	const guard = prodGuardResponse(context.url.pathname, target);
	if (guard) return guard;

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
