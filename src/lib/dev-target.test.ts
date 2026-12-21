import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
	buildRemoteConfig,
	guardVarsInDevVars,
	injectProdBanner,
	isDevBypassPath,
	parseDevTarget,
	parseJsonc,
	PROD_BANNER_HTML,
	prodGuardResponse,
} from './dev-target'

const wranglerJsonc = readFileSync(join(process.cwd(), 'wrangler.jsonc'), 'utf8')

describe('parseDevTarget', () => {
	it.each([undefined, '', 'local'])('treats %j as local', (value) => {
		expect(parseDevTarget(value)).toBe('local')
	})

	it('accepts prod', () => {
		expect(parseDevTarget('prod')).toBe('prod')
	})

	it.each(['production', 'PROD', 'remote'])('rejects unknown target %j', (value) => {
		expect(() => parseDevTarget(value)).toThrow(/Unknown EMDASH_DEV_TARGET/)
	})
})

describe('parseJsonc', () => {
	it('drops comments and trailing commas but keeps comment-like text in strings', () => {
		const text = `{
			// line comment
			"url": "https://example.com/a//b", /* block */
			"list": [1, 2,],
			"quote": "say \\"hi\\" // not a comment",
		}`
		expect(parseJsonc(text)).toEqual({
			url: 'https://example.com/a//b',
			list: [1, 2],
			quote: 'say "hi" // not a comment',
		})
	})
})

describe('buildRemoteConfig', () => {
	const original = parseJsonc(wranglerJsonc) as Record<string, any>
	const remote = buildRemoteConfig(wranglerJsonc) as Record<string, any>

	it('marks only DB and MEDIA as remote', () => {
		expect(remote.d1_databases).toEqual([{ ...original.d1_databases[0], remote: true }])
		expect(remote.r2_buckets).toEqual([{ ...original.r2_buckets[0], remote: true }])
	})

	it('leaves the session KV, Durable Objects, cron and routes untouched', () => {
		expect(remote.kv_namespaces).toEqual(original.kv_namespaces)
		expect(JSON.stringify(remote.kv_namespaces)).not.toContain('remote')
		expect(remote.durable_objects).toEqual(original.durable_objects)
		expect(remote.exports).toEqual(original.exports)
		expect(remote.triggers).toEqual(original.triggers)
		expect(remote.routes).toEqual(original.routes)
		expect(remote.name).toBe(original.name)
	})

	it('turns on the guards and keeps existing vars', () => {
		expect(remote.vars).toEqual({ ...original.vars, EMDASH_DEV_TARGET: 'prod', EMDASH_MIGRATIONS_MODE: 'check' })
	})

	it('rebases main onto .wrangler/ and drops $schema', () => {
		expect(original.main).toBe('./src/worker.ts')
		expect(remote.main).toBe('../src/worker.ts')
		expect(remote).not.toHaveProperty('$schema')
	})

	it('fails when a remote binding is missing', () => {
		const noMedia = JSON.stringify({ ...original, r2_buckets: [] })
		expect(() => buildRemoteConfig(noMedia)).toThrow(/no R2 binding named MEDIA/)
	})

	it('does not change other bindings that share a list', () => {
		const extra = JSON.stringify({
			...original,
			d1_databases: [...original.d1_databases, { binding: 'OTHER', database_name: 'x', database_id: 'y' }],
		})
		expect(buildRemoteConfig(extra).d1_databases?.[1]).toEqual({ binding: 'OTHER', database_name: 'x', database_id: 'y' })
	})
})

describe('isDevBypassPath', () => {
	it.each(['/_emdash/api/setup/dev-bypass', '/_emdash/api/auth/dev-bypass', '/_emdash/api/auth/dev-bypass/'])('matches %s', (p) => {
		expect(isDevBypassPath(p)).toBe(true)
	})

	it.each(['/_emdash/api/auth/passkey/options', '/_emdash/admin', '/blog/dev-bypass'])('ignores %s', (p) => {
		expect(isDevBypassPath(p)).toBe(false)
	})
})

describe('injectProdBanner', () => {
	it('puts the banner right after the body tag', () => {
		expect(injectProdBanner('<html><body class="x"><main></main></body></html>')).toBe(
			`<html><body class="x">${PROD_BANNER_HTML}<main></main></body></html>`,
		)
	})

	it('appends when there is no body tag', () => {
		expect(injectProdBanner('<p>hi</p>')).toBe(`<p>hi</p>${PROD_BANNER_HTML}`)
	})
})

describe('prodGuardResponse', () => {
	it.each(['/_emdash/api/setup/dev-bypass', '/_emdash/api/auth/dev-bypass'])('returns 403 for %s', async (p) => {
		const res = prodGuardResponse(p, 'prod')
		expect(res?.status).toBe(403)
		expect(await res?.text()).toContain('docs/dev-against-production.md')
	})

	it('returns 204 for the dev scheduler', () => {
		expect(prodGuardResponse('/_emdash/api/dev/scheduled-tasks', 'prod')?.status).toBe(204)
	})

	it.each(['/', '/blog/a-post', '/_emdash/admin', '/_emdash/api/auth/passkey/options'])('lets %s through', (p) => {
		expect(prodGuardResponse(p, 'prod')).toBeNull()
	})

	it.each(['/_emdash/api/setup/dev-bypass', '/_emdash/api/auth/dev-bypass', '/_emdash/api/dev/scheduled-tasks'])(
		'blocks nothing under the local target (%s)',
		(p) => {
			expect(prodGuardResponse(p, 'local')).toBeNull()
		},
	)
})

describe('guardVarsInDevVars', () => {
	it('finds guard vars, with or without export', () => {
		const text = 'EMDASH_TOKEN=abc\nexport EMDASH_MIGRATIONS_MODE=auto\n  EMDASH_DEV_TARGET = local\r\n'
		expect(guardVarsInDevVars(text)).toEqual(['EMDASH_DEV_TARGET', 'EMDASH_MIGRATIONS_MODE'])
	})

	it('ignores comments, other keys and values that mention the names', () => {
		const text = '# EMDASH_MIGRATIONS_MODE=auto\nEMDASH_TOKEN=EMDASH_DEV_TARGET=prod\nEMDASH_ENCRYPTION_KEY=x\n'
		expect(guardVarsInDevVars(text)).toEqual([])
	})
})
