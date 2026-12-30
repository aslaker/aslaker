// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { formatReport, trailerReport } from './trailer-report.mjs'

const script = fileURLToPath(new URL('./trailer-report.mjs', import.meta.url))
const run = promisify(execFile)

/** @type {string[]} */
const dirs = []
afterEach(async () => {
	while (dirs.length) await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true })
})

/** @param {string} dir @param {string[]} args */
const git = (dir, ...args) => run('git', ['-C', dir, ...args])

async function repo() {
	const dir = await mkdtemp(path.join(tmpdir(), 'trailer-report-'))
	dirs.push(dir)
	await git(dir, 'init', '-q', '-b', 'main')
	await git(dir, 'config', 'user.name', 'Test')
	await git(dir, 'config', 'user.email', 'test@example.com')
	await git(dir, 'config', 'commit.gpgsign', 'false')
	return dir
}

/**
 * Writes `files` and commits them, with optional trailers.
 * @param {string} dir @param {Record<string, string>} files @param {string[]} [trailers]
 */
async function commit(dir, files, trailers = []) {
	for (const [name, text] of Object.entries(files)) {
		await mkdir(path.dirname(path.join(dir, name)), { recursive: true })
		await writeFile(path.join(dir, name), text)
	}
	await git(dir, 'add', '-A')
	await git(dir, 'commit', '-q', '-m', `change ${Object.keys(files).join(' ')}`, ...trailers.flatMap((t) => ['--trailer', t]))
}

const agent = (slug, name = 'duet') => [`Studio-Author: agent`, `Studio-Agent: ${name}`, `Studio-Post: ${slug}`]
const human = (slug) => [`Studio-Author: human`, `Studio-Post: ${slug}`]

describe('trailerReport', () => {
	it('is zeros for a repo with no commits', async () => {
		const dir = await repo()
		expect(await trailerReport(dir)).toEqual({ posts: [], totals: { commits: 0, labeled: 0, humanAfterAgent: 0 } })
	})

	it('counts labeled and human-after-agent commits per post, skipping merges and other paths', async () => {
		const dir = await repo()
		await commit(dir, { 'README.md': 'root' }, agent('none'))
		await commit(dir, { 'posts/alpha/seed.md': 'seed' }, agent('alpha'))
		await commit(dir, { 'posts/alpha/post.md': 'v1' }, agent('alpha', 'drafter'))
		await commit(dir, { 'posts/alpha/post.md': 'v1 edited' }, human('alpha'))
		await commit(dir, { 'posts/alpha/post.md': 'v1 edited again' }, human('alpha'))
		await commit(dir, { 'posts/beta/post.md': 'outside edit' })

		// A merge commit that touches posts/ must not count.
		await git(dir, 'checkout', '-q', '-b', 'side')
		await commit(dir, { 'posts/beta/post.md': 'side edit' }, human('beta'))
		await git(dir, 'checkout', '-q', 'main')
		await commit(dir, { 'other.txt': 'main moves' })
		await git(dir, 'merge', '-q', '--no-ff', '--no-edit', 'side')

		const report = await trailerReport(dir)
		expect(report.posts).toEqual([
			{ slug: 'alpha', commits: 4, labeled: 4, humanAfterAgent: 1 },
			// The untrailered commit breaks the chain: human after unlabeled is not "your edit".
			{ slug: 'beta', commits: 2, labeled: 1, humanAfterAgent: 0 },
		])
		expect(report.totals).toEqual({ commits: 6, labeled: 5, humanAfterAgent: 1 })
	})

	it('counts a commit touching two posts once in the totals', async () => {
		const dir = await repo()
		await commit(dir, { 'posts/a/post.md': 'a', 'posts/b/post.md': 'b' }, agent('a'))
		await commit(dir, { 'posts/a/post.md': 'a2', 'posts/b/post.md': 'b2' }, human('a'))
		const report = await trailerReport(dir)
		expect(report.posts.map((r) => r.humanAfterAgent)).toEqual([1, 1])
		expect(report.totals).toEqual({ commits: 2, labeled: 2, humanAfterAgent: 1 })
	})

	it('drops the row of a renamed post but still counts its commits in the totals', async () => {
		const dir = await repo()
		await commit(dir, { 'posts/old/post.md': 'a' }, agent('old'))
		await git(dir, 'mv', 'posts/old', 'posts/new')
		await git(dir, 'commit', '-q', '-m', 'rename', ...agent('new').flatMap((t) => ['--trailer', t]))
		const report = await trailerReport(dir)
		expect(report.posts.map((r) => r.slug)).toEqual(['new'])
		expect(report.totals).toEqual({ commits: 2, labeled: 2, humanAfterAgent: 0 })
	})

	it('lists a post folder with no commits as zeros', async () => {
		const dir = await repo()
		await commit(dir, { 'posts/a/post.md': 'a' })
		await mkdir(path.join(dir, 'posts', 'fresh'))
		const report = await trailerReport(dir)
		expect(report.posts).toContainEqual({ slug: 'fresh', commits: 0, labeled: 0, humanAfterAgent: 0 })
	})
})

describe('formatReport', () => {
	it('prints a Markdown table with the labeled share', () => {
		const text = formatReport({
			posts: [{ slug: 'alpha', commits: 4, labeled: 3, humanAfterAgent: 1 }],
			totals: { commits: 4, labeled: 3, humanAfterAgent: 1 },
		})
		expect(text).toContain('3 of 4 non-merge commits touching a post folder since the epic began')
		expect(text).toContain('(75%)')
		expect(text).toContain('| `alpha` | 4 | 3 (75%) | 1 |')
		expect(text).toContain('| **Total** | 4 | 3 (75%) | 1 |')
	})

	it('shows zeros with no commits', () => {
		const text = formatReport({ posts: [], totals: { commits: 0, labeled: 0, humanAfterAgent: 0 } })
		expect(text).toContain('| **Total** | 0 | 0 (0%) | 0 |')
	})
})

describe('CLI', () => {
	it('prints the report for the given repo', async () => {
		const dir = await repo()
		await commit(dir, { 'posts/a/post.md': 'a' }, agent('a'))
		const { stdout } = await run(process.execPath, [script, dir])
		expect(stdout).toContain('## Trailer report')
		expect(stdout).toContain('| `a` | 1 | 1 (100%) | 0 |')
	})
})
