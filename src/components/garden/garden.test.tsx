import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeedStatus } from '../../lib/garden-status'
import { GardenStrip } from './GardenStrip'
import { ThinkingLine } from './ThinkingLine'

const NOW = Date.parse('2026-12-21T18:00:00.000Z')

const statuses = (active: boolean): SeedStatus[] => [
	{ slug: 'agent-hoarding', title: 'Agent hoarding', stage: 'seed', active, lastThoughtAt: new Date(NOW - 2 * 3600_000).toISOString() },
	{ slug: 'two-way-doors-in-practice', title: 'Two-way doors', stage: 'growing', active: false, lastThoughtAt: '2026-12-15T00:00:00.000Z' },
]

function mockStatus(seeds: SeedStatus[]) {
	const fetch = vi.fn(async () => Response.json({ seeds }))
	vi.stubGlobal('fetch', fetch)
	return fetch
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] })
	vi.setSystemTime(NOW)
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe('ThinkingLine', () => {
	it('says what Adam is actively thinking about and links to it', async () => {
		const fetch = mockStatus(statuses(true))
		render(<ThinkingLine />)
		const link = await screen.findByRole('link')
		expect(link).toHaveTextContent("Adam's actively thinking about Agent hoarding")
		expect(link).toHaveAttribute('href', '/garden/agent-hoarding')
		expect(fetch).toHaveBeenCalledWith('/api/garden/status', expect.anything())
	})

	it('falls back to what he was last thinking about, with how long ago', async () => {
		mockStatus(statuses(false))
		render(<ThinkingLine />)
		expect(await screen.findByRole('link')).toHaveTextContent('Adam was last thinking about Agent hoarding 2 hours ago')
	})

	it('shows nothing when the status cannot be read', async () => {
		const fetch = vi.fn(async () => new Response('nope', { status: 500 }))
		vi.stubGlobal('fetch', fetch)
		render(<ThinkingLine />)
		await waitFor(() => expect(fetch).toHaveBeenCalled())
		expect(screen.queryByRole('link')).toBeNull()
	})
})

describe('GardenStrip', () => {
	it('links to the garden with the seed count, from the server status before any fetch', () => {
		vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
		render(<GardenStrip statuses={statuses(true)} now={NOW} />)
		const link = screen.getByRole('link')
		expect(link).toHaveAttribute('href', '/garden')
		expect(link).toHaveTextContent('Growing in the garden · 2 ideas')
		expect(link).toHaveTextContent('thinking now')
	})
})
