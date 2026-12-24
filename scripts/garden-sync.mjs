#!/usr/bin/env node
// Makes sure every listed digital-garden seed has a published entry in
// EmDash's `garden_status` collection, so garden-ping (and MCP
// content_update) can update it. Run it after a deploy that adds seeds.
//
// Usage:
//   EMDASH_URL=... EMDASH_TOKEN=... node scripts/garden-sync.mjs           dry run: lists what it would do
//   EMDASH_URL=... EMDASH_TOKEN=... node scripts/garden-sync.mjs --apply   creates and publishes missing entries
//
// New entries get last_thought_at = the seed's `tended` date (else `planted`)
// and no active_until. Existing entries keep their values; a draft-only one
// gets published. Entries for slugs that aren't seeds are left alone (the
// site ignores them). See digital-garden/README.md.

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { emdashClient, emdashEnv, listedSeedSlugs } from './garden-emdash.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gardenDir = path.join(root, 'digital-garden')

/**
 * `tended` (else `planted`) from a seed file, as an ISO timestamp, or null.
 * @param {string} raw
 */
export function seedDate(raw) {
	const frontMatter = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ''
	for (const key of ['tended', 'planted']) {
		const value = frontMatter.match(new RegExp(`^${key}:[ \\t]*(["']?)(\\d{4}-\\d{2}-\\d{2})\\1[ \\t]*(?:#.*)?$`, 'm'))?.[2]
		if (value) return `${value}T00:00:00.000Z`
	}
	return null
}

/**
 * What sync does for each seed, given the existing entries.
 * @param {string[]} slugs
 * @param {(slug: string) => Promise<{ item: { id: string, status: string } } | null>} getEntry
 * @returns {Promise<{ slug: string, action: 'ok' | 'create' | 'publish', id?: string }[]>}
 */
export async function plan(slugs, getEntry) {
	const steps = []
	for (const slug of slugs) {
		const entry = await getEntry(slug)
		if (!entry) steps.push({ slug, action: 'create' })
		else if (entry.item.status !== 'published') steps.push({ slug, action: 'publish', id: entry.item.id })
		else steps.push({ slug, action: 'ok', id: entry.item.id })
	}
	return steps
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2)
	const unknown = args.filter((a) => a !== '--apply')
	if (unknown.length) {
		console.error(`garden-sync: unknown argument ${unknown[0]}`)
		console.error('Usage: node scripts/garden-sync.mjs [--apply]')
		process.exit(2)
	}
	const apply = args.includes('--apply')
	const env = emdashEnv()
	const client = emdashClient(env)

	try {
		const slugs = await listedSeedSlugs(gardenDir)
		const steps = await plan(slugs, (slug) => client.get(slug))
		console.log(`garden-sync: ${slugs.length} listed seeds on ${env.url}${apply ? '' : ' (dry run; --apply to write)'}`)

		for (const step of steps) {
			if (step.action === 'ok') {
				console.log(`  ok       ${step.slug}`)
				continue
			}
			if (!apply) {
				console.log(`  would ${step.action.padEnd(7)} ${step.slug}`)
				continue
			}
			let id = step.id
			if (step.action === 'create') {
				const raw = await readFile(path.join(gardenDir, `${step.slug}.md`), 'utf8')
				const created = await client.create(step.slug, {
					seed: step.slug,
					last_thought_at: seedDate(raw),
					active_until: null,
				})
				id = created.item.id
			}
			await client.publish(/** @type {string} */ (id))
			console.log(`  ${step.action === 'create' ? 'created' : 'published'}  ${step.slug}`)
		}
	} catch (error) {
		console.error(`garden-sync: ${error instanceof Error ? error.message : error}`)
		process.exit(1)
	}
}
