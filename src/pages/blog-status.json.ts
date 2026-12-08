import type { APIRoute } from 'astro'
import { getEmDashCollection } from 'emdash'

// The home page is prerendered, so it asks here whether any post is
// published and shows the Blog nav link once one is. Drafts don't count.
export const GET: APIRoute = async () => {
	const { entries, error } = await getEmDashCollection('posts', { limit: 1 })
	if (error) throw error

	return new Response(JSON.stringify({ hasPosts: entries.length > 0 }), {
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'public, max-age=300',
		},
	})
}
