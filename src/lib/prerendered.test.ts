import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A prerendered page is a static file; it only gets the host redirect if the
// Worker runs first for its path (assets.run_worker_first in wrangler.jsonc).
describe('prerendered pages', () => {
	const pagesDir = join(process.cwd(), 'src/pages')
	const wrangler = readFileSync(join(process.cwd(), 'wrangler.jsonc'), 'utf8')
	const listed = JSON.parse(wrangler.match(/"run_worker_first":\s*(\[[^\]]*\])/)![1]) as string[]

	const prerendered = readdirSync(pagesDir)
		.filter((file) => file.endsWith('.astro') && file !== '404.astro')
		.filter((file) => /export const prerender = true/.test(readFileSync(join(pagesDir, file), 'utf8')))
		.map((file) => (file === 'index.astro' ? '/' : `/${file.replace('.astro', '')}`))

	it('finds the pages', () => {
		expect(prerendered).toEqual(expect.arrayContaining(['/', '/about', '/consulting']))
	})

	it('runs the Worker first for every one of them', () => {
		expect(listed.sort()).toEqual(prerendered.sort())
	})
})
