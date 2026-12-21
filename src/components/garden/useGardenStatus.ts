import { useEffect, useState } from 'react'
import type { SeedStatus } from '../../lib/garden-status'

export const GARDEN_STATUS_URL = '/api/garden/status'
export const POLL_MS = 60_000

export interface GardenStatusState {
	/** Null until the first fetch, unless the page passed a server-read status. */
	statuses: SeedStatus[] | null
	/** The time relative labels are measured from, as epoch ms. */
	now: number
}

/**
 * Live garden status: fetches on mount, then every minute while the tab is
 * visible (and right away when it becomes visible again). Starts from the
 * server's status, when the page has one, so the first render matches the HTML.
 */
export function useGardenStatus(initial: SeedStatus[] | null = null, initialNow?: number): GardenStatusState {
	const [state, setState] = useState<GardenStatusState>(() => ({ statuses: initial, now: initialNow ?? Date.now() }))

	useEffect(() => {
		let cancelled = false
		let timer: ReturnType<typeof setTimeout> | undefined

		const load = async () => {
			try {
				const response = await fetch(GARDEN_STATUS_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' })
				if (!response.ok) throw new Error(`status ${response.status}`)
				const body = (await response.json()) as { seeds?: SeedStatus[] }
				if (!cancelled && Array.isArray(body.seeds)) setState({ statuses: body.seeds, now: Date.now() })
			} catch {
				// Keep what we have; the next poll tries again.
				if (!cancelled) setState((s) => ({ ...s, now: Date.now() }))
			}
		}

		const schedule = () => {
			clearTimeout(timer)
			if (document.visibilityState === 'hidden') return
			timer = setTimeout(async () => {
				await load()
				if (!cancelled) schedule()
			}, POLL_MS)
		}

		const onVisibility = () => {
			if (document.visibilityState === 'visible') {
				void load()
				schedule()
			} else {
				clearTimeout(timer)
			}
		}

		void load()
		schedule()
		document.addEventListener('visibilitychange', onVisibility)
		return () => {
			cancelled = true
			clearTimeout(timer)
			document.removeEventListener('visibilitychange', onVisibility)
		}
	}, [])

	return state
}
