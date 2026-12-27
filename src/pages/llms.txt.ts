import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { aboutPage, consultingPage } from '../data/pages'
import { postDescription, toWriting } from '../lib/blog'
import { publishedPosts } from '../lib/posts'

// Lists every published post from posts/.
export const GET: APIRoute = async () => {
	const entries = publishedPosts(await getCollection('posts'))

	const site = 'https://adamslaker.dev'
	const posts = entries.map((entry) => {
		const writing = toWriting(entry)
		return `- [${writing.title}](${site}/blog/${writing.slug}.md): ${postDescription(writing.excerpt, entry.body)}`
	})
	const body = [
		'# Adam Slaker',
		`> ${aboutPage.description}`,
		'## Pages',
		[aboutPage, consultingPage].map((page) => `- [${page.heading}](${site}${page.path}): ${page.description}`).join('\n'),
		'## Writing',
		posts.join('\n') || 'No posts yet.',
	].join('\n\n')

	return new Response(`${body}\n`, {
		headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
	})
}
