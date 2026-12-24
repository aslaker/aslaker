import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { seeds } from '../src/lib/garden'
import { EmDashError, emdashClient, listedSeedSlugs } from './garden-emdash.mjs'
import { parseArgs, ping, pingFields } from './garden-ping.mjs'
import { plan, seedDate } from './garden-sync.mjs'

const gardenDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'digital-garden')

describe('listedSeedSlugs', () => {
	it('lists the same seeds as the site', async () => {
		expect(await listedSeedSlugs(gardenDir)).toEqual(seeds.map((s) => s.slug))
	})
})

describe('garden-ping', () => {
	it('parses its arguments', () => {
		expect(parseArgs(['agent-hoarding'])).toEqual({ slug: 'agent-hoarding', done: false, minutes: 15 })
		expect(parseArgs(['agent-hoarding', '--done'])).toEqual({ slug: 'agent-hoarding', done: true, minutes: 15 })
		expect(parseArgs(['--minutes', '30', 'x'])).toEqual({ slug: 'x', done: false, minutes: 30 })
		expect(parseArgs(['x', '--minutes=5'])).toEqual({ slug: 'x', done: false, minutes: 5 })
		expect(parseArgs([])).toHaveProperty('error')
		expect(parseArgs(['a', 'b'])).toHaveProperty('error')
		expect(parseArgs(['a', '--minutes', '0'])).toHaveProperty('error')
		expect(parseArgs(['a', '--force'])).toHaveProperty('error')
	})

	it('writes last_thought_at now and active_until ahead, or null when done', () => {
		const now = new Date('2026-12-21T18:00:00.000Z')
		expect(pingFields({ done: false, minutes: 15 }, now)).toEqual({
			last_thought_at: '2026-12-21T18:00:00.000Z',
			active_until: '2026-12-21T18:15:00.000Z',
		})
		expect(pingFields({ done: true, minutes: 15 }, now)).toEqual({ last_thought_at: '2026-12-21T18:00:00.000Z', active_until: null })
	})

	it('PUTs to the entry with its _rev, retrying once on a 409', async () => {
		const update = vi
			.fn()
			.mockRejectedValueOnce(new EmDashError('conflict', 409, null))
			.mockResolvedValueOnce({ item: { id: '01X' } })
		const get = vi.fn().mockResolvedValueOnce({ item: { id: '01X' }, _rev: 'r1' }).mockResolvedValueOnce({ item: { id: '01X' }, _rev: 'r2' })
		await ping({ get, update }, 'agent-hoarding', { active_until: null })
		expect(update).toHaveBeenLastCalledWith('01X', 'r2', { active_until: null })
		expect(update).toHaveBeenCalledTimes(2)
	})

	it('says to run garden-sync when the entry is missing', async () => {
		await expect(ping({ get: async () => null, update: vi.fn() }, 'new-seed', {})).rejects.toThrow(/garden-sync/)
	})
})

describe('emdashClient', () => {
	it('sends the bearer token and unwraps EmDash envelopes', async () => {
		const fetch = vi.fn(async () => Response.json({ success: true, data: { item: { id: '01X' }, _rev: 'r1' } }))
		const client = emdashClient({ url: 'http://localhost:4321', token: 'ec_pat_test', fetch })
		expect(await client.get('agent-hoarding')).toEqual({ item: { id: '01X' }, _rev: 'r1' })
		const [url, init] = fetch.mock.calls[0]
		expect(url).toBe('http://localhost:4321/_emdash/api/content/garden_status/agent-hoarding')
		expect(init.headers.Authorization).toBe('Bearer ec_pat_test')

		await client.update('01X', 'r1', { active_until: null })
		expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ _rev: 'r1', data: { active_until: null } }) })
	})

	it('returns null for a missing entry and throws on other errors', async () => {
		const notFound = emdashClient({
			url: 'http://x',
			token: 't',
			fetch: async () => Response.json({ error: { code: 'NOT_FOUND', message: 'nope' } }, { status: 404 }),
		})
		expect(await notFound.get('x')).toBeNull()
		const forbidden = emdashClient({
			url: 'http://x',
			token: 't',
			fetch: async () => Response.json({ error: { code: 'FORBIDDEN', message: 'no' } }, { status: 403 }),
		})
		await expect(forbidden.get('x')).rejects.toMatchObject({ status: 403 })
	})
})

describe('garden-sync', () => {
	it('plans create, publish or ok per seed', async () => {
		const entries = { a: { item: { id: '1', status: 'published' } }, b: { item: { id: '2', status: 'draft' } } }
		const steps = await plan(['a', 'b', 'c'], async (slug) => entries[slug] ?? null)
		expect(steps).toEqual([
			{ slug: 'a', action: 'ok', id: '1' },
			{ slug: 'b', action: 'publish', id: '2' },
			{ slug: 'c', action: 'create' },
		])
	})

	it('seeds last_thought_at from tended, else planted', () => {
		expect(seedDate('---\nplanted: 2026-12-01\ntended: 2026-12-08\n---\n')).toBe('2026-12-08T00:00:00.000Z')
		expect(seedDate('---\nplanted: 2026-12-01\ntended:\n---\n')).toBe('2026-12-01T00:00:00.000Z')
		expect(seedDate('# none')).toBeNull()
		expect(seedDate('\uFEFF---\ntended: "2026-12-08" # last edit\n---\n')).toBe('2026-12-08T00:00:00.000Z')
		expect(seedDate('---\nplanted: 2026-12-01\ntended: 2026-12-08T10:00\n---\n')).toBe('2026-12-01T00:00:00.000Z')
	})
})
