import type { APIRoute } from 'astro'
import { getEmDashCollection } from 'emdash'
import { aboutPage, consultingPage } from '../data/pages'
import { postDescription, toWriting } from '../lib/blog'

// Rendered on the Worker so new posts appear without a rebuild.
export const GET: APIRoute = async () => {
	const { entries, error } = await getEmDashCollection('posts', { orderBy: { published_at: 'desc' } })
	if (error) throw error

	const site = 'https://adamslaker.dev'
	const posts = entries.map((entry) => {
		const writing = toWriting(entry)
		return `- [${writing.title}](${site}/blog/${writing.slug}.md): ${postDescription(writing.excerpt, entry.data.content)}`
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
