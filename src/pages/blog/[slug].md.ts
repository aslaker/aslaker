import type { APIRoute } from 'astro'
import { getEntry } from 'astro:content'
import { postToMarkdown } from '../../lib/blog'
import { isPublished } from '../../lib/posts'

// A published post as plain Markdown, at /blog/<slug>.md. The "Capture Blog
// Finals" workflow reads it to compare the published post with its first
// draft. Only published posts are served, the same as the HTML page.
export const GET: APIRoute = async ({ params }) => {
	const slug = params.slug
	if (!slug) return new Response('Not found', { status: 404 })

	const post = await getEntry('posts', slug)
	if (!isPublished(post)) return new Response('Not found', { status: 404 })

	return new Response(postToMarkdown(post), {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Cache-Control': 'public, max-age=300',
			// A copy for tools to read: keep it out of search and point at the page.
			'X-Robots-Tag': 'noindex',
			Link: `<https://adamslaker.dev/blog/${encodeURIComponent(slug)}>; rel="canonical"`,
		},
	})
}
