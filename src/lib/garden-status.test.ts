import { describe, expect, it } from 'vitest'
import {
	headlineStatus,
	mergeStatus,
	parseDate,
	relativeTime,
	toStatusTimes,
	type GardenStatusEntry,
	type StatusSeed,
} from './garden-status'

const NOW = new Date('2026-12-21T18:00:00.000Z')
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString()

const seeds: StatusSeed[] = [
	{ slug: 'agent-hoarding', title: 'Agent hoarding', stage: 'seed', tended: '2026-12-21' },
	{ slug: 'two-way-doors-in-practice', title: 'Two-way doors in practice', stage: 'growing', tended: '2026-12-15' },
	{ slug: 'brand-new', title: 'Brand new', stage: 'seed', tended: '2026-12-10' },
]

const entry = (id: string, data: GardenStatusEntry['data']): GardenStatusEntry => ({ id, data })
const bySlug = (entries: GardenStatusEntry[]) => new Map(mergeStatus(seeds, entries, NOW).map((s) => [s.slug, s]))

describe('mergeStatus', () => {
	it('S-1: a ping with active_until ahead shows the seed active', () => {
		const status = bySlug([entry('agent-hoarding', { last_thought_at: minutes(0), active_until: minutes(15) })]).get('agent-hoarding')
		expect(status).toEqual({
			slug: 'agent-hoarding',
			title: 'Agent hoarding',
			stage: 'seed',
			active: true,
			lastThoughtAt: NOW.toISOString(),
		})
	})

	it('S-2: a done ping (active_until now or null) is not active and reads "just now"', () => {
		for (const active_until of [minutes(0), null]) {
			const status = bySlug([entry('agent-hoarding', { last_thought_at: minutes(0), active_until })]).get('agent-hoarding')!
			expect(status.active).toBe(false)
			expect(relativeTime(status.lastThoughtAt!, NOW)).toBe('just now')
		}
	})

	it('S-4: ignores entries whose slug is not a listed seed', () => {
		const statuses = mergeStatus(seeds, [entry('not-a-seed', { last_thought_at: minutes(0), active_until: minutes(15) })], NOW)
		expect(statuses.map((s) => s.slug)).not.toContain('not-a-seed')
		expect(statuses).toHaveLength(seeds.length)
		expect(statuses.some((s) => s.active)).toBe(false)
	})

	it('S-5: a seed with no entry falls back to its tended date, not active', () => {
		const status = bySlug([]).get('brand-new')
		expect(status).toMatchObject({ active: false, lastThoughtAt: '2026-12-10T00:00:00.000Z' })
	})

	it('S-7: an expired active_until is not active and keeps last_thought_at', () => {
		const status = bySlug([entry('agent-hoarding', { last_thought_at: minutes(-16), active_until: minutes(-1) })]).get('agent-hoarding')!
		expect(status.active).toBe(false)
		expect(relativeTime(status.lastThoughtAt!, NOW)).toBe('16 minutes ago')
	})

	it('S-8: a missing or bad active_until is not active; a bad last_thought_at falls back to tended', () => {
		const statuses = bySlug([
			entry('agent-hoarding', { last_thought_at: 'yesterday-ish', active_until: 'soon' }),
			entry('two-way-doors-in-practice', { last_thought_at: minutes(-5) }),
		])
		expect(statuses.get('agent-hoarding')).toMatchObject({ active: false, lastThoughtAt: '2026-12-21T00:00:00.000Z' })
		expect(statuses.get('two-way-doors-in-practice')).toMatchObject({ active: false, lastThoughtAt: minutes(-5) })
	})

	it('uses the file\'s tended date when it is newer than the entry\'s last_thought_at', () => {
		const status = bySlug([entry('two-way-doors-in-practice', { last_thought_at: '2026-12-01T12:00:00.000Z', active_until: null })]).get(
			'two-way-doors-in-practice',
		)
		expect(status?.lastThoughtAt).toBe('2026-12-15T00:00:00.000Z')
	})

	it('accepts Date values as well as ISO strings', () => {
		const status = bySlug([entry('agent-hoarding', { last_thought_at: NOW, active_until: new Date(minutes(10)) })]).get('agent-hoarding')
		expect(status?.active).toBe(true)
	})

	it('S-6: sorts active first, then most recently thought about', () => {
		const statuses = mergeStatus(
			seeds,
			[
				entry('agent-hoarding', { last_thought_at: minutes(-60), active_until: null }),
				entry('two-way-doors-in-practice', { last_thought_at: minutes(-120), active_until: minutes(5) }),
			],
			NOW,
		)
		expect(statuses.map((s) => s.slug)).toEqual(['two-way-doors-in-practice', 'agent-hoarding', 'brand-new'])
	})
})

describe('toStatusTimes', () => {
	it('keeps only known slugs and parses the dates', () => {
		const times = toStatusTimes(
			[entry('agent-hoarding', { last_thought_at: minutes(0), active_until: 'nope' }), entry('stray', { last_thought_at: minutes(0) })],
			['agent-hoarding'],
		)
		expect([...times.keys()]).toEqual(['agent-hoarding'])
		expect(times.get('agent-hoarding')).toEqual({ slug: 'agent-hoarding', lastThoughtAt: NOW, activeUntil: null })
	})
})

describe('parseDate', () => {
	it('returns null for anything that is not a real date', () => {
		expect(parseDate(undefined)).toBeNull()
		expect(parseDate(null)).toBeNull()
		expect(parseDate('')).toBeNull()
		expect(parseDate('not a date')).toBeNull()
		expect(parseDate(42)).toBeNull()
		expect(parseDate(new Date('nope'))).toBeNull()
		expect(parseDate('2026-12-21T18:00:00Z')).toEqual(NOW)
	})
})

describe('relativeTime', () => {
	it.each([
		[0, 'just now'],
		[-0.5, 'just now'],
		[-1, '1 minute ago'],
		[-16, '16 minutes ago'],
		[-120, '2 hours ago'],
		[-60 * 24, '1 day ago'],
		[-60 * 24 * 9, '1 week ago'],
		[-60 * 24 * 45, '1 month ago'],
		[-60 * 24 * 400, '1 year ago'],
		[5, 'just now'],
	])('%i minutes from now reads "%s"', (offset, text) => {
		expect(relativeTime(minutes(offset), NOW)).toBe(text)
	})
})

describe('headlineStatus', () => {
	it('picks the active seed, else the most recent, else nothing', () => {
		const active = mergeStatus(seeds, [entry('brand-new', { last_thought_at: minutes(-90), active_until: minutes(3) })], NOW)
		expect(headlineStatus(active)?.slug).toBe('brand-new')
		expect(headlineStatus(mergeStatus(seeds, [], NOW))?.slug).toBe('agent-hoarding')
		expect(headlineStatus([])).toBeNull()
		expect(headlineStatus([{ slug: 'x', title: 'X', stage: 'seed', active: false, lastThoughtAt: null }])).toBeNull()
	})
})
