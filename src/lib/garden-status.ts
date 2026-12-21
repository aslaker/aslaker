/**
 * Live "thinking about" status for digital-garden seeds.
 *
 * Agents write two datetimes per seed to EmDash's hidden `garden_status`
 * collection (entry slug = seed slug): `last_thought_at` and `active_until`.
 * This file merges those with the seeds from the repo. It is pure, so the
 * pages, the status route and the browser can all use it.
 *
 * Only the two dates are read from EmDash; titles and text come from the repo.
 * Entries for slugs that aren't listed seeds are ignored, and "active" fades on
 * its own once `active_until` passes.
 */

import type { GardenStage } from './garden-stages'

/** The part of a seed the status needs. */
export interface StatusSeed {
	slug: string
	title: string
	stage: GardenStage
	tended: string | null
}

/** A `garden_status` entry as getEmDashCollection returns it (`id` is the entry slug). */
export interface GardenStatusEntry {
	id: string
	data: { last_thought_at?: unknown; active_until?: unknown }
}

export interface StatusTimes {
	slug: string
	lastThoughtAt: Date | null
	activeUntil: Date | null
}

/** What `GET /api/garden/status` returns per seed. */
export interface SeedStatus {
	slug: string
	title: string
	stage: GardenStage
	active: boolean
	/** ISO timestamp, or null when neither EmDash nor the file has a date. */
	lastThoughtAt: string | null
}

/** A Date from an ISO string or Date, or null when it isn't a real date. */
export function parseDate(value: unknown): Date | null {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
	if (typeof value !== 'string' || !value.trim()) return null
	const date = new Date(value)
	return Number.isNaN(date.getTime()) ? null : date
}

/** Status times by seed slug, dropping entries for slugs that aren't listed seeds. */
export function toStatusTimes(entries: GardenStatusEntry[], knownSlugs: Iterable<string>): Map<string, StatusTimes> {
	const known = new Set(knownSlugs)
	const times = new Map<string, StatusTimes>()
	for (const entry of entries) {
		if (!known.has(entry.id)) continue
		times.set(entry.id, {
			slug: entry.id,
			lastThoughtAt: parseDate(entry.data?.last_thought_at),
			activeUntil: parseDate(entry.data?.active_until),
		})
	}
	return times
}

/** `2026-12-21` -> midnight UTC that day. */
function tendedDate(tended: string | null): Date | null {
	return tended ? parseDate(`${tended}T00:00:00Z`) : null
}

/** Active seeds first, then the most recently thought about; ties by title. */
export function compareStatus(a: SeedStatus, b: SeedStatus): number {
	if (a.active !== b.active) return a.active ? -1 : 1
	const at = a.lastThoughtAt ? Date.parse(a.lastThoughtAt) : -Infinity
	const bt = b.lastThoughtAt ? Date.parse(b.lastThoughtAt) : -Infinity
	if (at !== bt) return bt - at
	return a.title.localeCompare(b.title)
}

/** Every seed with its status, sorted (see compareStatus). */
export function mergeStatus(seeds: StatusSeed[], entries: GardenStatusEntry[], now: Date = new Date()): SeedStatus[] {
	const times = toStatusTimes(entries, seeds.map((seed) => seed.slug))
	return seeds
		.map((seed) => {
			const entry = times.get(seed.slug)
			// The later of the entry's date and the file's `tended` date, so a newer edit to the file shows.
			const tended = tendedDate(seed.tended)
			const thought = entry?.lastThoughtAt ?? null
			const lastThoughtAt = thought && tended ? (thought > tended ? thought : tended) : (thought ?? tended)
			return {
				slug: seed.slug,
				title: seed.title,
				stage: seed.stage,
				active: entry?.activeUntil ? entry.activeUntil.getTime() > now.getTime() : false,
				lastThoughtAt: lastThoughtAt ? lastThoughtAt.toISOString() : null,
			}
		})
		.sort(compareStatus)
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 60 * 60],
	['month', 30 * 24 * 60 * 60],
	['week', 7 * 24 * 60 * 60],
	['day', 24 * 60 * 60],
	['hour', 60 * 60],
	['minute', 60],
]

/** "just now", "16 minutes ago", "2 hours ago", "3 days ago". */
export function relativeTime(iso: string, now: Date | number = Date.now()): string {
	const seconds = Math.max(0, ((typeof now === 'number' ? now : now.getTime()) - Date.parse(iso)) / 1000)
	if (!Number.isFinite(seconds) || seconds < 60) return 'just now'
	for (const [unit, size] of UNITS) {
		if (seconds >= size) {
			const count = Math.floor(seconds / size)
			return `${count} ${unit}${count === 1 ? '' : 's'} ago`
		}
	}
	return 'just now'
}

/** The seed the home line talks about: the active one, else the most recent. */
export function headlineStatus(statuses: SeedStatus[]): SeedStatus | null {
	return [...statuses].sort(compareStatus).find((status) => status.active || status.lastThoughtAt) ?? null
}
