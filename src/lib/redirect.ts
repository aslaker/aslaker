/** Sends every other host, and plain HTTP, to https://adamslaker.dev. */

const PRIMARY_DOMAIN = 'adamslaker.dev'

// Hosts routed to the Worker in wrangler.jsonc that should send visitors to
// the primary domain. Anything else (localhost, workers.dev previews) is
// served as is, so `wrangler dev` keeps working.
const REDIRECT_HOSTS = new Set(['www.adamslaker.dev', 'adamslaker.com', 'www.adamslaker.com'])

export function redirectToPrimary(request: Request): Response | null {
	const url = new URL(request.url)
	const insecurePrimary = url.hostname === PRIMARY_DOMAIN && url.protocol === 'http:'
	if (!insecurePrimary && !REDIRECT_HOSTS.has(url.hostname)) return null
	const target = new URL(url.pathname + url.search, `https://${PRIMARY_DOMAIN}`)
	return Response.redirect(target.toString(), 301)
}
