/**
 * The digital garden's seeds, read from the Markdown files in digital-garden/.
 *
 * The files ship with the build (a Vite glob), so seed titles and text always
 * come from the repo. EmDash's `garden_status` collection only adds when Adam
 * last thought about each seed (see garden-status.ts).
 *
 * Server-only: importing this pulls every seed file into the bundle.
 */

import { GARDEN_STAGES, type GardenStage } from './garden-stages'

export { GARDEN_STAGES, type GardenStage }

export interface GardenSeed {
	/** File name without `.md`; also the `garden_status` entry slug and the URL. */
	slug: string
	title: string
	stage: GardenStage
	/** YYYY-MM-DD, or null when the file doesn't say. */
	planted: string | null
	tended: string | null
	/** The first paragraph under `## Seed`. */
	seed: string
	/** EmDash slug of the published post, if any. */
	post: string | null
	/** The Markdown after the front matter. */
	body: string
}

type FrontMatterValue = string | boolean | null

/** Splits `---` front matter into flat `key: value` pairs and the body. */
export function parseFrontMatter(raw: string): { data: Record<string, FrontMatterValue>; body: string } {
	const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
	const match = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)
	if (!match) return { data: {}, body: text }

	const data: Record<string, FrontMatterValue> = {}
	for (const line of match[1].split('\n')) {
		const pair = line.match(/^([A-Za-z_][\w-]*):(.*)$/)
		if (!pair) continue
		let value = pair[2].trim()
		// A trailing comment, as in the README's example, isn't part of the value.
		if (!/^["']/.test(value)) value = value.replace(/\s+#.*$/, '')
		const quoted = value.match(/^(["'])(.*)\1$/)
		if (quoted) data[pair[1]] = quoted[2]
		else if (value === '' || value === '~' || value === 'null') data[pair[1]] = null
		else if (value === 'true' || value === 'false') data[pair[1]] = value === 'true'
		else data[pair[1]] = value
	}
	return { data, body: text.slice(match[0].length) }
}

/** `agent-hoarding` -> `Agent hoarding`. */
export function slugToWords(slug: string): string {
	const words = slug.replace(/[-_]+/g, ' ').trim()
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The first paragraph under `## Seed`, joined onto one line. */
export function seedSentence(body: string): string {
	const lines = body.split('\n')
	const start = lines.findIndex((line) => /^##\s+Seed\s*$/i.test(line.trim()))
	if (start === -1) return ''
	const paragraph: string[] = []
	for (const line of lines.slice(start + 1)) {
		const trimmed = line.trim()
		if (/^#{1,6}\s/.test(trimmed)) break
		if (!trimmed) {
			if (paragraph.length) break
			continue
		}
		paragraph.push(trimmed)
	}
	return paragraph.join(' ')
}

const asString = (value: FrontMatterValue | undefined): string | null =>
	typeof value === 'string' && value.trim() ? value.trim() : null

const asDate = (value: FrontMatterValue | undefined): string | null => {
	const text = asString(value)
	return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null
}

/** Files in digital-garden/ that aren't seeds. */
export function isSeedFile(slug: string): boolean {
	return !slug.startsWith('_') && slug.toLowerCase() !== 'readme'
}

/** One seed from its file, or null when it isn't one or opts out with `listed: false`. */
export function toSeed(slug: string, raw: string): GardenSeed | null {
	if (!isSeedFile(slug)) return null
	const { data, body } = parseFrontMatter(raw)
	if (data.listed === false) return null
	const stage = GARDEN_STAGES.find((s) => s === data.stage) ?? 'seed'
	return {
		slug,
		title: asString(data.title) ?? slugToWords(slug),
		stage,
		planted: asDate(data.planted),
		tended: asDate(data.tended) ?? asDate(data.planted),
		seed: seedSentence(body),
		post: asString(data.post),
		body,
	}
}

/** Seeds from a map of file path -> raw Markdown, sorted by slug. */
export function loadSeeds(files: Record<string, string>): GardenSeed[] {
	return Object.entries(files)
		.map(([path, raw]) => toSeed(path.split('/').pop()!.replace(/\.md$/, ''), raw))
		.filter((seed): seed is GardenSeed => seed !== null)
		.sort((a, b) => a.slug.localeCompare(b.slug))
}

const files = import.meta.glob<string>('/digital-garden/*.md', { eager: true, query: '?raw', import: 'default' })

/** Every listed seed in the repo. */
export const seeds: GardenSeed[] = loadSeeds(files)

export function findSeed(slug: string): GardenSeed | undefined {
	return seeds.find((seed) => seed.slug === slug)
}
