#!/usr/bin/env node
// Lists blog posts in the RSS feed that were published after a cutoff, so the
// weekly LinkedIn draft only covers posts that are new since the last run and
// never redrafts an old one.
//
// Usage: node scripts/new-blog-posts.mjs <rss-file> <site-url> <cutoff-iso>
// Prints one slug per line on stdout and a short log on stderr.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SLUG = /^[a-z0-9][a-z0-9-]*$/

/**
 * Reads each item's slug and publish date from an RSS feed.
 * @param {string} xml
 * @param {string} site e.g. https://adamslaker.dev
 * @returns {{ slug: string, publishedAt: Date | null }[]}
 */
export function parseFeed(xml, site) {
	const base = site.replace(/\/+$/, '')
	const items = []
	for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
		const link = item.match(/<link>\s*([^<]+?)\s*<\/link>/)?.[1]
		if (!link || !link.startsWith(`${base}/blog/`)) continue
		const slug = link.slice(`${base}/blog/`.length).replace(/\/+$/, '')
		const date = item.match(/<pubDate>\s*([^<]+?)\s*<\/pubDate>/)?.[1]
		const publishedAt = date ? new Date(date) : null
		items.push({
			slug,
			publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
		})
	}
	return items
}

/**
 * Splits feed items into posts published after the cutoff and the rest.
 * A post with no readable date counts as old, so it's never drafted by accident.
 * @param {{ slug: string, publishedAt: Date | null }[]} items
 * @param {Date} cutoff
 */
export function selectNewPosts(items, cutoff) {
	const fresh = []
	const old = []
	const invalid = []
	for (const item of items) {
		if (!SLUG.test(item.slug)) invalid.push(item.slug)
		else if (item.publishedAt && item.publishedAt > cutoff) fresh.push(item.slug)
		else old.push(item.slug)
	}
	return { fresh: [...new Set(fresh)], old: [...new Set(old)], invalid }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [file, site, cutoffIso] = process.argv.slice(2)
	const cutoff = new Date(cutoffIso ?? '')
	if (!file || !site || Number.isNaN(cutoff.getTime())) {
		console.error('Usage: new-blog-posts.mjs <rss-file> <site-url> <cutoff-iso>')
		process.exit(2)
	}
	const { fresh, old, invalid } = selectNewPosts(parseFeed(readFileSync(file, 'utf8'), site), cutoff)
	for (const slug of invalid) console.error(`Skipping unexpected slug: ${slug}`)
	console.error(
		`Published since ${cutoff.toISOString()}: ${fresh.length}. Older posts skipped: ${old.length}.`,
	)
	if (fresh.length) console.log(fresh.join('\n'))
}
