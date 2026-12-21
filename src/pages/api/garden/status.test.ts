import { beforeEach, describe, expect, it, vi } from 'vitest'

const getEmDashCollection = vi.fn()
vi.mock('emdash', () => ({ getEmDashCollection: (...args: unknown[]) => getEmDashCollection(...args) }))

const route = await import('./status')
const { seeds } = await import('../../../lib/garden')

const call = async () => {
	const response = await route.GET({} as Parameters<typeof route.GET>[0])
	return { response, body: (await response.json()) as { seeds: Record<string, unknown>[] } }
}

beforeEach(() => {
	getEmDashCollection.mockReset()
})

describe('GET /api/garden/status', () => {
	it('S-6: returns every listed seed with its status, active first, with a short public cache', async () => {
		const later = new Date(Date.now() + 15 * 60_000).toISOString()
		getEmDashCollection.mockResolvedValue({
			entries: [
				{ id: seeds[seeds.length - 1].slug, data: { last_thought_at: new Date().toISOString(), active_until: later } },
				{ id: 'not-a-seed', data: { last_thought_at: new Date().toISOString(), active_until: later } },
			],
			cacheHint: {},
		})
		const { response, body } = await call()

		expect(getEmDashCollection).toHaveBeenCalledWith('garden_status', expect.anything())
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=30')
		expect(body.seeds.map((s) => s.slug).sort()).toEqual(seeds.map((s) => s.slug).sort())
		expect(Object.keys(body.seeds[0]).sort()).toEqual(['active', 'lastThoughtAt', 'slug', 'stage', 'title'])
		expect(body.seeds[0]).toMatchObject({ slug: seeds[seeds.length - 1].slug, active: true })
		expect(body.seeds.filter((s) => s.active)).toHaveLength(1)
	})

	it('S-6: an EmDash read error still returns the seeds with fallback dates, not a 500', async () => {
		getEmDashCollection.mockResolvedValue({ entries: [], error: new Error('no such collection') })
		const errorResult = await call()
		getEmDashCollection.mockRejectedValue(new Error('D1 down'))
		const thrown = await call()

		for (const { response, body } of [errorResult, thrown]) {
			expect(response.status).toBe(200)
			expect(body.seeds).toHaveLength(seeds.length)
			expect(body.seeds.every((s) => s.active === false)).toBe(true)
		}
	})

	it('S-3: the site has no write handler; writes only go through EmDash', () => {
		expect(Object.keys(route).filter((name) => /^(POST|PUT|PATCH|DELETE|ALL)$/.test(name))).toEqual([])
	})
})
