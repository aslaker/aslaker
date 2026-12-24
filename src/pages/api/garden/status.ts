import type { APIRoute } from 'astro'
import { readGardenStatus } from '../../../lib/garden-read'

// Read-only: agents write status through EmDash's own REST API or MCP server
// (see digital-garden/README.md), so this route has no POST. The prerendered
// home hero and the garden's live updates poll it.
export const GET: APIRoute = async () => {
	const { statuses } = await readGardenStatus()
	return new Response(JSON.stringify({ seeds: statuses }), {
		headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30' },
	})
}
