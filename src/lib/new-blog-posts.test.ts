import { describe, expect, it } from 'vitest'
import { parseFeed, selectNewPosts } from '../../scripts/new-blog-posts.mjs'

const SITE = 'https://adamslaker.dev'

function feed(items: { slug: string; date?: string }[]) {
	return `<?xml version="1.0"?><rss><channel><title>Adam Slaker</title><link>${SITE}/</link>${items
		.map(
			({ slug, date }) =>
				`<item><title>${slug}</title><link>${SITE}/blog/${slug}/</link>${date ? `<pubDate>${date}</pubDate>` : ''}</item>`,
		)
		.join('')}</channel></rss>`
}

describe('new blog posts for the weekly LinkedIn draft', () => {
	const cutoff = new Date('2026-12-07T11:00:00Z')

	it('drafts only posts published after the last run', () => {
		const xml = feed([
			{ slug: 'fresh-post', date: 'Thu, 10 Dec 2026 15:00:00 GMT' },
			{ slug: 'last-weeks-post', date: 'Tue, 01 Dec 2026 15:00:00 GMT' },
		])
		const { fresh, old } = selectNewPosts(parseFeed(xml, SITE), cutoff)
		expect(fresh).toEqual(['fresh-post'])
		expect(old).toEqual(['last-weeks-post'])
	})

	it('drafts nothing in a week with no new post', () => {
		const xml = feed([{ slug: 'old-post', date: 'Mon, 30 Nov 2026 12:00:00 GMT' }])
		expect(selectNewPosts(parseFeed(xml, SITE), cutoff).fresh).toEqual([])
	})

	it('treats a post without a readable date as old', () => {
		const xml = feed([{ slug: 'no-date' }, { slug: 'bad-date', date: 'someday' }])
		expect(selectNewPosts(parseFeed(xml, SITE), cutoff).fresh).toEqual([])
	})

	it('ignores links outside the blog and unexpected slugs', () => {
		const xml =
			feed([{ slug: 'Bad Slug', date: 'Thu, 10 Dec 2026 15:00:00 GMT' }]) +
			`<item><link>https://example.com/blog/other/</link><pubDate>Thu, 10 Dec 2026 15:00:00 GMT</pubDate></item>`
		const { fresh, invalid } = selectNewPosts(parseFeed(xml, SITE), cutoff)
		expect(fresh).toEqual([])
		expect(invalid).toEqual(['Bad Slug'])
	})
})
