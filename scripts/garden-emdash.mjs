// Shared by scripts/garden-ping.mjs and scripts/garden-sync.mjs: the listed
// digital-garden seeds, and a small client for EmDash's REST content API
// on the `garden_status` collection.
//
// Auth is EmDash's own: a personal access token with content:read and
// content:write, on a user whose role can edit published content (Editor).
// Never hard-code a token; pass EMDASH_URL and EMDASH_TOKEN in the environment.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

export const COLLECTION = 'garden_status'

/**
 * Slugs of the seeds shown at /garden: every digital-garden/*.md except
 * README, files starting with `_`, and files with `listed: false` in their
 * front matter. Matches src/lib/garden.ts (garden-scripts.test.mjs checks).
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function listedSeedSlugs(dir) {
	const slugs = []
	for (const name of await readdir(dir)) {
		if (!name.endsWith('.md')) continue
		const slug = name.slice(0, -3)
		if (slug.startsWith('_') || slug.toLowerCase() === 'readme') continue
		const raw = (await readFile(path.join(dir, name), 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
		const frontMatter = raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ''
		if (/^listed:\s*false\s*(?:#.*)?$/m.test(frontMatter)) continue
		slugs.push(slug)
	}
	return slugs.sort((a, b) => a.localeCompare(b))
}

/**
 * EMDASH_URL and EMDASH_TOKEN from the environment, or exits with a hint.
 * @param {NodeJS.ProcessEnv} env
 */
export function emdashEnv(env = process.env) {
	const url = env.EMDASH_URL?.trim()
	const token = env.EMDASH_TOKEN?.trim()
	if (!url || !token) {
		console.error('Set EMDASH_URL (like http://localhost:4321) and EMDASH_TOKEN (an EmDash personal access token')
		console.error('with content:read and content:write). See digital-garden/README.md.')
		process.exit(2)
	}
	return { url: url.replace(/\/+$/, ''), token }
}

export class EmDashError extends Error {
	/** @param {string} message @param {number} status @param {unknown} body */
	constructor(message, status, body) {
		super(message)
		this.status = status
		this.body = body
	}
}

/**
 * @param {{ url: string, token: string, fetch?: typeof fetch }} options
 */
export function emdashClient({ url, token, fetch: fetchImpl = fetch }) {
	const base = `${url}/_emdash/api/content/${COLLECTION}`

	/** @param {string} method @param {string} pathname @param {unknown} [body] */
	async function call(method, pathname, body) {
		const response = await fetchImpl(`${base}${pathname}`, {
			method,
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/json',
				'X-EmDash-Request': '1',
				...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		})
		const text = await response.text()
		let json
		try {
			json = text ? JSON.parse(text) : null
		} catch {
			json = text
		}
		if (!response.ok) {
			const message = json?.error?.message ?? (typeof json === 'string' ? json.slice(0, 200) : response.statusText)
			throw new EmDashError(`${method} ${COLLECTION}${pathname}: ${response.status} ${message}`, response.status, json)
		}
		return json?.data ?? json
	}

	return {
		/**
		 * The entry for a seed slug, or null when there isn't one.
		 * @param {string} slug
		 * @returns {Promise<{ item: { id: string, slug: string, status: string, data?: Record<string, unknown> }, _rev?: string } | null>}
		 */
		async get(slug) {
			try {
				return await call('GET', `/${encodeURIComponent(slug)}`)
			} catch (error) {
				if (error instanceof EmDashError && error.status === 404) return null
				throw error
			}
		},
		/** @param {string} id @param {string | undefined} rev @param {Record<string, unknown>} data */
		update(id, rev, data) {
			return call('PUT', `/${encodeURIComponent(id)}`, { ...(rev ? { _rev: rev } : {}), data })
		},
		/** @param {string} slug @param {Record<string, unknown>} data */
		create(slug, data) {
			return call('POST', '', { slug, data })
		},
		/** @param {string} id */
		publish(id) {
			return call('POST', `/${encodeURIComponent(id)}/publish`, {})
		},
	}
}
