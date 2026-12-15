import type { APIRoute } from 'astro'
import { decodeSlug, getEmDashEntry } from 'emdash'
import { portableTextToMarkdown } from 'emdash/client'
import { postToMarkdown } from '../../lib/blog'

// A published post as plain Markdown, at /blog/<slug>.md. The "Capture Blog
// Finals" workflow reads it to compare the published post with its first
// draft. Only published posts are served, the same as the HTML page.
export const GET: APIRoute = async ({ params }) => {
	const slug = decodeSlug(params.slug)
	if (!slug) return new Response('Not found', { status: 404 })

	const { entry: post, error } = await getEmDashEntry('posts', slug)
	if (error) throw error
	if (!post) return new Response('Not found', { status: 404 })

	return new Response(postToMarkdown(post, portableTextToMarkdown), {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Cache-Control': 'public, max-age=300',
			// A copy for tools to read: keep it out of search and point at the page.
			'X-Robots-Tag': 'noindex',
			Link: `<https://adamslaker.dev/blog/${encodeURIComponent(slug)}>; rel="canonical"`,
		},
	})
}
