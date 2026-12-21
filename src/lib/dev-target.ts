/**
 * Which data the dev server runs against.
 *
 * - `local` (`npm run dev`): D1 and R2 in .wrangler/state, the default.
 * - `prod` (`npm run dev:prod`): the DB (D1) and MEDIA (R2) bindings connect
 *   to production through Cloudflare remote bindings. Everything else (the
 *   SESSION KV, the EMDASH_ROOMS Durable Object, cron) stays local.
 *
 * scripts/dev-prod.mjs builds the remote config from wrangler.jsonc on every
 * start, astro.config.mjs points the Cloudflare adapter at it, and
 * src/middleware.ts adds the guards. See docs/dev-against-production.md.
 *
 * Node runs this file directly (type stripping), so it uses erasable syntax
 * only and imports nothing.
 */

export type DevTarget = 'local' | 'prod'

/** Env var that selects the target, on the host and inside the Worker. */
export const DEV_TARGET_VAR = 'EMDASH_DEV_TARGET'

/** Generated remote variant of wrangler.jsonc. Gitignored, never hand-edited. */
export const DEV_PROD_CONFIG_PATH = '.wrangler/dev-prod.wrangler.jsonc'

/** The only bindings that go remote. */
export const REMOTE_BINDINGS = { d1: ['DB'], r2: ['MEDIA'] } as const

/** EmDash routes that apply seed.json and create the dev@emdash.local admin. */
export const DEV_BYPASS_PATHS = ['/_emdash/api/setup/dev-bypass', '/_emdash/api/auth/dev-bypass'] as const

/**
 * EmDash's dev stand-in for the cron trigger. The dev server POSTs it every
 * minute; against production it would run maintenance and publish scheduled
 * posts from the laptop, so prod mode answers it without running anything.
 */
export const DEV_SCHEDULER_PATH = '/_emdash/api/dev/scheduled-tasks'

/** Unset or empty means local; anything other than `local` or `prod` throws. */
export function parseDevTarget(value: string | undefined): DevTarget {
	if (value === undefined || value === '' || value === 'local') return 'local'
	if (value === 'prod') return 'prod'
	throw new Error(`Unknown ${DEV_TARGET_VAR} value ${JSON.stringify(value)}; expected "local" or "prod"`)
}

/**
 * Parse JSONC (the wrangler.jsonc dialect): `//` and `/* *\/` comments and
 * trailing commas, with comment-like text inside strings left alone.
 */
export function parseJsonc(text: string): unknown {
	let out = ''
	let i = 0
	while (i < text.length) {
		const ch = text[i]
		const next = text[i + 1]
		if (ch === '"') {
			let j = i + 1
			while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
			out += text.slice(i, j + 1)
			i = j + 1
		} else if (ch === '/' && next === '/') {
			while (i < text.length && text[i] !== '\n') i++
		} else if (ch === '/' && next === '*') {
			const end = text.indexOf('*/', i + 2)
			if (end === -1) throw new Error('Unterminated block comment in JSONC')
			i = end + 2
		} else {
			out += ch
			i++
		}
	}
	// Trailing commas. Strings are intact here, so skip over them again.
	const cleaned = out.replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (_m, str: string | undefined, close: string | undefined) => str ?? close ?? '')
	return JSON.parse(cleaned)
}

type Binding = Record<string, unknown> & { binding?: string }
type WranglerConfig = Record<string, unknown> & {
	main?: string
	d1_databases?: Binding[]
	r2_buckets?: Binding[]
	vars?: Record<string, unknown>
}

function markRemote(bindings: Binding[] | undefined, names: readonly string[], kind: string): Binding[] {
	const found = new Set<string>()
	const result = (bindings ?? []).map((b) => {
		if (b.binding && names.includes(b.binding)) {
			found.add(b.binding)
			return { ...b, remote: true }
		}
		return b
	})
	const missing = names.filter((n) => !found.has(n))
	if (missing.length) throw new Error(`wrangler.jsonc has no ${kind} binding named ${missing.join(', ')}`)
	return result
}

/**
 * The dev:prod variant of wrangler.jsonc: `remote: true` on the DB and MEDIA
 * bindings only, plus vars that turn on the prod-mode guards inside the
 * Worker. `main` is rewritten because Wrangler resolves it relative to the
 * config file, which lives one level down in .wrangler/.
 */
export function buildRemoteConfig(wranglerJsonc: string): WranglerConfig {
	const config = parseJsonc(wranglerJsonc) as WranglerConfig
	const { $schema: _schema, ...rest } = config
	return {
		...rest,
		...(typeof config.main === 'string' && { main: rebaseToWranglerDir(config.main) }),
		d1_databases: markRemote(config.d1_databases, REMOTE_BINDINGS.d1, 'D1'),
		r2_buckets: markRemote(config.r2_buckets, REMOTE_BINDINGS.r2, 'R2'),
		vars: {
			...config.vars,
			[DEV_TARGET_VAR]: 'prod',
			// EmDash reads this inside the Worker: pending migrations stop
			// requests with an error instead of migrating production.
			EMDASH_MIGRATIONS_MODE: 'check',
		},
	}
}

/** A path relative to the project root, made relative to .wrangler/. */
function rebaseToWranglerDir(p: string): string {
	if (p.startsWith('/')) return p
	return `../${p.replace(/^\.\//, '')}`
}

export function isDevBypassPath(pathname: string): boolean {
	const path = pathname.replace(/\/+$/, '')
	return (DEV_BYPASS_PATHS as readonly string[]).includes(path)
}

/**
 * The prod-mode guard for a request, or null to let it through. Under the
 * local target nothing is blocked.
 */
export function prodGuardResponse(pathname: string, target: DevTarget): Response | null {
	if (target !== 'prod') return null
	if (isDevBypassPath(pathname)) {
		return new Response(
			'Dev bypass is disabled under npm run dev:prod: it would apply seed.json and create an admin user in the production database.\n' +
				'Sign in as your local admin instead. One-time setup: docs/dev-against-production.md\n',
			{ status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } },
		)
	}
	// The dev server's stand-in for cron. Answer it without running
	// maintenance against production; production's own cron does that.
	if (pathname === DEV_SCHEDULER_PATH) return new Response(null, { status: 204 })
	return null
}

/** Vars the generated config sets that .dev.vars must not override. */
export const GUARD_VARS = [DEV_TARGET_VAR, 'EMDASH_MIGRATIONS_MODE'] as const

/**
 * Guard vars a .dev.vars file defines. Wrangler lets .dev.vars override
 * config vars, so any hit would silently turn a guard off.
 */
export function guardVarsInDevVars(devVars: string): string[] {
	const keys = new Set<string>()
	for (const line of devVars.split(/\r?\n/)) {
		const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)
		if (match) keys.add(match[1])
	}
	return GUARD_VARS.filter((k) => keys.has(k))
}

export const PROD_BANNER_HTML =
	'<div role="status" style="position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;' +
	'padding:6px 10px;border-radius:6px;background:#b91c1c;color:#fff;font:700 12px/1.2 system-ui,sans-serif;' +
	'letter-spacing:.06em;box-shadow:0 2px 8px rgba(0,0,0,.35)">PRODUCTION DATA</div>'

/** Insert the banner right after `<body ...>`, or at the end if there is none. */
export function injectProdBanner(html: string): string {
	const match = /<body[^>]*>/i.exec(html)
	if (!match) return html + PROD_BANNER_HTML
	const at = match.index + match[0].length
	return html.slice(0, at) + PROD_BANNER_HTML + html.slice(at)
}
