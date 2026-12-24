import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findSeed, loadSeeds, parseFrontMatter, seedSentence, seeds, slugToWords, toSeed } from './garden'
import { gardenHref, renderSeedMarkdown } from './garden-markdown'

const file = (front: string, body = '## Seed\n\nOne sentence.\n') => `---\n${front}\n---\n\n${body}`

describe('parseFrontMatter', () => {
	it('reads flat key: value pairs', () => {
		const { data, body } = parseFrontMatter(
			file('stage: growing # seed, growing, ready or published\nplanted: 2026-12-08\ntitle: "Colons: fine"\npoint:\nlisted: false'),
		)
		expect(data).toEqual({ stage: 'growing', planted: '2026-12-08', title: 'Colons: fine', point: null, listed: false })
		expect(body.trim()).toBe('## Seed\n\nOne sentence.')
	})

	it('handles a file with no front matter or a closing --- at the end', () => {
		expect(parseFrontMatter('# Hi').data).toEqual({})
		expect(parseFrontMatter('---\nstage: ready\n---').data).toEqual({ stage: 'ready' })
	})
})

describe('seedSentence', () => {
	it('takes the first paragraph under ## Seed', () => {
		expect(seedSentence('## Seed\n\nFirst line\nwraps here.\n\nSecond paragraph.\n\n## Notes\n')).toBe('First line wraps here.')
		expect(seedSentence('## Seed\n## Notes\nnot it')).toBe('')
		expect(seedSentence('## Notes\n\nNo seed here.')).toBe('')
	})
})

describe('toSeed', () => {
	it('uses the front matter title, else the slug in words', () => {
		expect(toSeed('agent-hoarding', file('stage: seed\ntitle:'))?.title).toBe('Agent hoarding')
		expect(toSeed('agent-hoarding', file('stage: seed\ntitle: Your agent has blind spots'))?.title).toBe('Your agent has blind spots')
	})

	it('skips README, _ files and listed: false', () => {
		expect(toSeed('README', file('stage: seed'))).toBeNull()
		expect(toSeed('_template', file('stage: seed'))).toBeNull()
		expect(toSeed('hidden', file('stage: ready\nlisted: false'))).toBeNull()
		expect(toSeed('shown', file('stage: ready\nlisted: true'))).not.toBeNull()
	})

	it('defaults an unknown stage to seed and tended to planted', () => {
		const seed = toSeed('x', file('stage: someday\nplanted: 2026-12-01\ntended: YYYY-MM-DD'))
		expect(seed).toMatchObject({ stage: 'seed', planted: '2026-12-01', tended: '2026-12-01', seed: 'One sentence.', post: null })
	})

	it('slugToWords', () => {
		expect(slugToWords('two-way-doors-in-practice')).toBe('Two way doors in practice')
	})
})

describe('loadSeeds', () => {
	it('names seeds by file and sorts them', () => {
		const loaded = loadSeeds({
			'/digital-garden/zeta.md': file('stage: seed'),
			'/digital-garden/alpha.md': file('stage: ready'),
			'/digital-garden/README.md': '# Digital garden',
		})
		expect(loaded.map((s) => s.slug)).toEqual(['alpha', 'zeta'])
	})
})

describe('the repo seeds', () => {
	const dir = join(process.cwd(), 'digital-garden')
	const files = readdirSync(dir).filter((name) => name.endsWith('.md'))

	it('lists every seed file and nothing else', () => {
		const expected = files
			.map((name) => name.replace(/\.md$/, ''))
			.filter((slug) => !slug.startsWith('_') && slug !== 'README' && slug !== 'studio-smoke-test')
			.sort()
		expect(seeds.map((s) => s.slug)).toEqual(expected)
		expect(seeds.length).toBeGreaterThan(0)
	})

	it('gives every seed a title and its seed sentence', () => {
		for (const seed of seeds) {
			expect(seed.title).toBeTruthy()
			expect(seed.seed, seed.slug).toBeTruthy()
		}
		expect(findSeed('agent-hoarding')?.seed).toMatch(/^Agents hoard/)
		expect(findSeed('studio-smoke-test')).toBeUndefined()
	})
})

describe('seed Markdown', () => {
	const slugs = new Set(['agent-hoarding', 'two-way-doors-in-practice'])

	it('links other seeds to /garden and other files to GitHub', () => {
		expect(gardenHref('agent-hoarding.md', slugs)).toBe('/garden/agent-hoarding')
		expect(gardenHref('./agent-hoarding.md#notes', slugs)).toBe('/garden/agent-hoarding#notes')
		expect(gardenHref('_guiding-idea.md', slugs)).toBe('https://github.com/aslaker/aslaker/blob/main/digital-garden/_guiding-idea.md')
		expect(gardenHref('studio-smoke-test.md', slugs)).toBe(
			'https://github.com/aslaker/aslaker/blob/main/digital-garden/studio-smoke-test.md',
		)
		expect(gardenHref('../blog-drafts/x.md', slugs)).toBe('https://github.com/aslaker/aslaker/blob/main/blog-drafts/x.md')
		expect(gardenHref('https://vercel.com/blog', slugs)).toBe('https://vercel.com/blog')
		expect(gardenHref('/blog/post', slugs)).toBe('/blog/post')
		expect(gardenHref('#notes', slugs)).toBe('#notes')
		expect(gardenHref('mailto:a@b.c', slugs)).toBe('mailto:a@b.c')
	})

	it('renders the notes with links rewritten', () => {
		const html = renderSeedMarkdown('## Notes\n\n- [Doors](two-way-doors-in-practice.md) and [idea](_guiding-idea.md)\n', slugs)
		expect(html).toContain('<h2>Notes</h2>')
		expect(html).toContain('href="/garden/two-way-doors-in-practice"')
		expect(html).toContain('href="https://github.com/aslaker/aslaker/blob/main/digital-garden/_guiding-idea.md"')
	})
})
