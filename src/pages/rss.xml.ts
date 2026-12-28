import rss from '@astrojs/rss'
import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { toWriting } from '../lib/blog'
import { publishedPosts } from '../lib/posts'

// The 20 newest published posts from posts/.
export const GET: APIRoute = async (context) => {
	const entries = publishedPosts(await getCollection('posts')).slice(0, 20)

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
