import rss from '@astrojs/rss'
import type { APIRoute } from 'astro'
import { getEmDashCollection } from 'emdash'
import { toWriting } from '../lib/blog'

// Served by the Worker so new posts show up without a rebuild.
export const GET: APIRoute = async (context) => {
	const { entries, error } = await getEmDashCollection('posts', {
		orderBy: { published_at: 'desc' },
		limit: 20,
	})
	if (error) throw error

	const response = await rss({
		title: 'Adam Slaker',
		description: 'Building intelligent systems that think, adapt, and ship.',
		site: context.site ?? context.url.origin,
		trailingSlash: false,
		items: entries.map(toWriting).map((writing) => ({
			title: writing.title,
			pubDate: new Date(writing.publishedAt),
			description: writing.excerpt,
			link: `/blog/${writing.slug}`,
			categories: writing.tags,
		})),
	})
	response.headers.set('Cache-Control', 'public, max-age=3600')
	return response
}
