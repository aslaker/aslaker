/**
 * Renders a seed's Markdown notes to HTML for /garden/<slug>.
 *
 * Seed files link to each other by file name (`agent-hoarding.md`); those
 * become /garden/<slug>. Other relative links (`_guiding-idea.md`,
 * `../blog-drafts/...`) point at files that aren't pages, so they go to the
 * file on GitHub. The content comes from the repo, not from visitors.
 */

import { Marked } from 'marked'

export const GARDEN_SOURCE = 'https://github.com/aslaker/aslaker/blob/main/digital-garden/'

/** Where a link in a seed file should point on the site. */
export function gardenHref(href: string, seedSlugs: ReadonlySet<string>): string {
	if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/|#|\/)/i.test(href)) return href
	const [path, hash = ''] = href.split('#')
	const name = path.replace(/^\.\//, '')
	if (!name.includes('/') && name.endsWith('.md')) {
		const slug = name.slice(0, -3)
		if (seedSlugs.has(slug)) return `/garden/${slug}${hash ? `#${hash}` : ''}`
	}
	return new URL(href, GARDEN_SOURCE).toString()
}

export function renderSeedMarkdown(body: string, seedSlugs: ReadonlySet<string>): string {
	const marked = new Marked({
		gfm: true,
		walkTokens(token) {
			if (token.type === 'link') token.href = gardenHref(token.href, seedSlugs)
		},
	})
	return marked.parse(body, { async: false })
}
