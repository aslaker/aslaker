/**
 * Reads the `garden_status` collection from EmDash on the Worker and merges
 * it with the repo's seeds. A read error (or a database where the collection
 * hasn't been added yet) falls back to the seeds' `tended` dates instead of
 * failing the page.
 */

import { getEmDashCollection } from 'emdash'
import { seeds } from './garden'
import { mergeStatus, type GardenStatusEntry, type SeedStatus } from './garden-status'

type CacheHint = Awaited<ReturnType<typeof getEmDashCollection>>['cacheHint']

export interface GardenStatusRead {
	statuses: SeedStatus[]
	/** EmDash's cache hint, for Astro.cache.set(); empty when the read failed. */
	cacheHint: CacheHint
	/** When the status was computed, as epoch ms. */
	now: number
}

export async function readGardenStatus(): Promise<GardenStatusRead> {
	const now = new Date()
	let entries: GardenStatusEntry[] = []
	let cacheHint: CacheHint = {}
	try {
		const result = await getEmDashCollection('garden_status', { limit: 500 })
		if (result.error) {
			console.error('garden: reading garden_status failed', result.error)
		} else {
			entries = result.entries as GardenStatusEntry[]
			cacheHint = result.cacheHint ?? {}
		}
	} catch (error) {
		console.error('garden: reading garden_status failed', error)
	}
	return { statuses: mergeStatus(seeds, entries, now), cacheHint, now: now.getTime() }
}
