#!/usr/bin/env node
// Trailer coverage for blog posts (REQ-89, KR-2, KR-3). Reads only
// `git log --no-merges` over `posts/`, so merge commits never count.
//
// For each post folder (`posts/<slug>/`): its non-merge commits, how many
// carry a `Studio-Author` trailer, and how many are a `human` commit whose
// previous commit for that post was `agent` (History's "your edit" marker).
// The totals count each commit once, even when it touches two posts.
//
// Usage: node scripts/trailer-report.mjs [repo root]   (defaults to the cwd)
// Prints a Markdown table. `learn-blog-finals` appends it to its summary.

import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)

/** The main commit the git-backed studio epic started from. KR-2 counts commits after it. */
export const EPIC_BASE = 'e02234f2a70aea99e21db112460eec1a81a44ffc'

const RECORD = '\x1e'
const FIELD = '\x1f'

/**
 * @typedef {{ slug: string, commits: number, labeled: number, humanAfterAgent: number }} PostRow
 * @typedef {{ posts: PostRow[], totals: { commits: number, labeled: number, humanAfterAgent: number } }} TrailerReport
 */

/** @param {string} root @param {string[]} args */
async function git(root, args) {
	const { stdout } = await run('git', ['-C', root, ...args], { maxBuffer: 64 * 1024 * 1024 })
	return stdout
}

/** True when `root` has at least one commit. */
async function hasCommits(root) {
	try {
		await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])
		return true
	} catch {
		return false
	}
}

/** `EPIC_BASE..HEAD` when the epic base is in this repo, else the whole history. */
async function range(root) {
	try {
		await git(root, ['cat-file', '-e', `${EPIC_BASE}^{commit}`])
		return [`${EPIC_BASE}..HEAD`]
	} catch {
		return []
	}
}

/** Post folders on disk, so a post with no commits still shows as zeros. */
async function postFolders(root) {
	try {
		const entries = await readdir(path.join(root, 'posts'), { withFileTypes: true })
		return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
	} catch {
		return []
	}
}

/**
 * Non-merge commits touching a post folder since the epic began, oldest first, with their
 * `Studio-Author` value (lowercase, '' when missing) and the posts they touch.
 * @param {string} root
 * @returns {Promise<{ sha: string, author: string, slugs: string[] }[]>}
 */
async function postCommits(root) {
	if (!(await hasCommits(root))) return []
	const format = `${RECORD}%H${FIELD}%(trailers:key=Studio-Author,valueonly,separator=%x2C)${FIELD}`
	const out = await git(root, [
		'-c',
		'core.quotePath=false',
		'log',
		'--no-merges',
		...(await range(root)),
		'--reverse',
		// Parents before children, even when commits share a timestamp.
		'--topo-order',
		'--no-renames',
		'--name-only',
		`--format=${format}`,
		'--',
		'posts/',
	])
	return out
		.split(RECORD)
		.filter((record) => record.trim())
		.map((record) => {
			const [sha, authors, files = ''] = record.split(FIELD)
			// The last Studio-Author trailer wins, as git's own trailer parsing does.
			const author = (authors.split(',').map((value) => value.trim()).filter(Boolean).pop() ?? '').toLowerCase()
			const slugs = new Set()
			for (const file of files.split('\n')) {
				const match = /^posts\/([^/]+)\//.exec(file.trim())
				if (match) slugs.add(match[1])
			}
			return { sha, author, slugs: [...slugs] }
		})
}

/**
 * Trailer coverage for every post folder on disk. Totals count every commit
 * once, including commits to folders that no longer exist (a renamed post).
 * @param {string} root
 * @returns {Promise<TrailerReport>}
 */
export async function trailerReport(root) {
	const commits = await postCommits(root)
	/** @type {Map<string, PostRow & { last: string }>} */
	const rows = new Map()
	const row = (/** @type {string} */ slug) => {
		let r = rows.get(slug)
		if (!r) rows.set(slug, (r = { slug, commits: 0, labeled: 0, humanAfterAgent: 0, last: '' }))
		return r
	}
	const onDisk = new Set(await postFolders(root))

	const totals = { commits: 0, labeled: 0, humanAfterAgent: 0 }
	for (const commit of commits) {
		if (!commit.slugs.length) continue
		totals.commits++
		if (commit.author) totals.labeled++
		let humanAfterAgent = false
		for (const slug of commit.slugs) {
			const r = row(slug)
			r.commits++
			if (commit.author) r.labeled++
			if (commit.author === 'human' && r.last === 'agent') {
				r.humanAfterAgent++
				humanAfterAgent = true
			}
			r.last = commit.author
		}
		if (humanAfterAgent) totals.humanAfterAgent++
	}

	const posts = [...onDisk]
		.map((slug) => row(slug))
		.map(({ last: _last, ...r }) => r)
		.sort((a, b) => a.slug.localeCompare(b.slug))
	return { posts, totals }
}

/** @param {number} part @param {number} whole */
function share(part, whole) {
	return `${whole ? Math.round((part / whole) * 100) : 0}%`
}

/**
 * The report as a Markdown section.
 * @param {TrailerReport} report
 */
export function formatReport({ posts, totals }) {
	const line = (/** @type {string} */ name, /** @type {{ commits: number, labeled: number, humanAfterAgent: number }} */ r) =>
		`| ${name} | ${r.commits} | ${r.labeled} (${share(r.labeled, r.commits)}) | ${r.humanAfterAgent} |`
	return [
		'## Trailer report',
		'',
		`Labeled history: ${totals.labeled} of ${totals.commits} non-merge commits touching a post folder since the epic began carry a \`Studio-Author\` trailer (${share(totals.labeled, totals.commits)}).`,
		'',
		'| Post | Commits | Labeled | Human after agent |',
		'| --- | --- | --- | --- |',
		...posts.map((r) => line(`\`${r.slug}\``, r)),
		line('**Total**', totals),
		'',
	].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = process.argv[2] ?? process.cwd()
	try {
		process.stdout.write(formatReport(await trailerReport(root)))
	} catch (err) {
		console.error(`trailer-report: can't read git history in ${root}: ${err instanceof Error ? err.message : err}`)
		process.exit(1)
	}
}
