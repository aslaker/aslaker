/**
 * Content collections built from files in the repo. Blog posts live in
 * `posts/<slug>/post.md`; see `src/lib/posts.ts` for the front matter. The
 * collection holds only `stage: published` posts.
 * EmDash's live collection is separate, in `src/live.config.ts`.
 */

import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import type { Loader } from 'astro/loaders'
import { postIdFromPath, postSchema, publishedOnlyStore } from './lib/posts'

const postFiles = glob({
	pattern: '*/post.md',
	base: './posts',
	generateId: ({ entry }) => postIdFromPath(entry),
})

// Every post.md is still validated against the schema, but only published
// posts are stored, so drafts and other hidden stages never reach `dist/`.
const publishedPostFiles: Loader = {
	...postFiles,
	name: 'published-posts',
	load: (context) => postFiles.load({ ...context, store: publishedOnlyStore(context.store) }),
}

export const collections = {
	posts: defineCollection({
		loader: publishedPostFiles,
		schema: postSchema,
	}),
}
