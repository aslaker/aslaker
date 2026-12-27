/**
 * Content collections built from files in the repo. Blog posts live in
 * `posts/<slug>/post.md`; see `src/lib/posts.ts` for the front matter.
 * EmDash's live collection is separate, in `src/live.config.ts`.
 */

import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { postIdFromPath, postSchema } from './lib/posts'

export const collections = {
	posts: defineCollection({
		loader: glob({
			pattern: '*/post.md',
			base: './posts',
			generateId: ({ entry }) => postIdFromPath(entry),
		}),
		schema: postSchema,
	}),
}
