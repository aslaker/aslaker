#!/usr/bin/env node
// Tells the site what Adam is thinking about: updates a seed's entry in
// EmDash's `garden_status` collection. Any agent can run it; nothing runs it
// automatically.
//
// Usage:
//   EMDASH_URL=... EMDASH_TOKEN=... node scripts/garden-ping.mjs <slug>            thinking now (15 minutes)
//   EMDASH_URL=... EMDASH_TOKEN=... node scripts/garden-ping.mjs <slug> --minutes 30
//   EMDASH_URL=... EMDASH_TOKEN=... node scripts/garden-ping.mjs <slug> --done     finished: "last thinking about"
//
// Sets last_thought_at to now and active_until to now + minutes (or null with
// --done). The entry must exist; scripts/garden-sync.mjs creates missing ones.
// See digital-garden/README.md.

import { fileURLToPath } from 'node:url'
import { EmDashError, emdashClient, emdashEnv } from './garden-emdash.mjs'

export const DEFAULT_MINUTES = 15
const MAX_ATTEMPTS = 3

/**
 * @param {string[]} argv
 * @returns {{ slug: string, done: boolean, minutes: number } | { error: string }}
 */
export function parseArgs(argv) {
	let slug
	let done = false
	let minutes = DEFAULT_MINUTES
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (arg === '--done') done = true
		else if (arg === '--minutes' || arg.startsWith('--minutes=')) {
			const value = arg.includes('=') ? arg.split('=')[1] : argv[++i]
			minutes = Number(value)
			if (!Number.isFinite(minutes) || minutes <= 0) return { error: `--minutes needs a positive number, got ${value}` }
		} else if (arg.startsWith('-')) return { error: `Unknown option ${arg}` }
		else if (slug) return { error: `One slug at a time (got ${slug} and ${arg})` }
		else slug = arg
	}
	if (!slug) return { error: 'Missing the seed slug (its file name in digital-garden/, without .md)' }
	return { slug, done, minutes }
}

/**
 * The two fields a ping writes.
 * @param {{ done: boolean, minutes: number }} options
 * @param {Date} now
 */
export function pingFields({ done, minutes }, now = new Date()) {
	return {
		last_thought_at: now.toISOString(),
		active_until: done ? null : new Date(now.getTime() + minutes * 60_000).toISOString(),
	}
}

/**
 * Reads the entry's id and _rev, then PUTs the fields. A 409 (someone else
 * wrote first) re-reads and tries again; last write wins.
 * @param {ReturnType<typeof emdashClient>} client
 * @param {string} slug
 * @param {Record<string, unknown>} fields
 */
export async function ping(client, slug, fields) {
	for (let attempt = 1; ; attempt++) {
		const entry = await client.get(slug)
		if (!entry) throw new Error(`No garden_status entry for "${slug}". Run scripts/garden-sync.mjs --apply first.`)
		try {
			return await client.update(entry.item.id, entry._rev, fields)
		} catch (error) {
			if (!(error instanceof EmDashError) || error.status !== 409 || attempt >= MAX_ATTEMPTS) throw error
		}
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = parseArgs(process.argv.slice(2))
	if ('error' in args) {
		console.error(`garden-ping: ${args.error}`)
		console.error('Usage: node scripts/garden-ping.mjs <slug> [--done] [--minutes N]')
		process.exit(2)
	}
	const client = emdashClient(emdashEnv())
	const fields = pingFields(args)
	try {
		await ping(client, args.slug, fields)
	} catch (error) {
		console.error(`garden-ping: ${error instanceof Error ? error.message : error}`)
		process.exit(1)
	}
	console.log(
		args.done
			? `garden-ping: ${args.slug} is now "last thinking about" (${fields.last_thought_at}).`
			: `garden-ping: thinking about ${args.slug} until ${fields.active_until}.`,
	)
}
