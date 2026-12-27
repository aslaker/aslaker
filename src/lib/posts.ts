/**
 * Blog posts as files: `posts/<slug>/post.md`, read by the `posts` content
 * collection in `src/content.config.ts`. The rules for loading them live here
 * so they can be tested without Astro.
 */

import { z } from 'astro/zod'

export const POST_STAGES = ['seed', 'growing', 'ready', 'published'] as const

export type PostStage = (typeof POST_STAGES)[number]

/** Front matter of a `post.md`. Only `stage: published` posts appear on the site. */
export const postSchema = z.object({
  title: z.string().min(1),
  description: z.string(),
  stage: z.enum(POST_STAGES),
  publishedAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
  tags: z.array(z.string()).default([]),
  /** An R2 key in the media bucket, or an absolute URL. */
  hero: z.string().min(1).optional(),
  /** Alt text for the hero. Empty or missing means decorative. */
  heroAlt: z.string().optional(),
})

export type PostData = z.infer<typeof postSchema>

/** A post entry as the content collection returns it. */
export interface PostEntry {
  id: string
  body?: string
  data: PostData
}

/** `<slug>/post.md` (relative to `posts/`) to `<slug>`. */
export function postIdFromPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/post\.md$/, '')
}

/** Published posts only, newest first. */
export function publishedPosts<T extends { data: { stage: string; publishedAt: Date } }>(entries: T[]): T[] {
  return entries
    .filter((entry) => entry.data.stage === 'published')
    .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime())
}

export const SITE_ORIGIN = 'https://adamslaker.dev'

/**
 * Public URL of a post's hero. A bare R2 key is served by EmDash's media
 * route on the production site, so local dev shows the production object.
 * Absolute URLs are used as they are.
 */
export function heroUrl(hero: string | undefined): string | null {
  if (!hero) return null
  if (/^https?:\/\//i.test(hero)) return hero
  return `${SITE_ORIGIN}/_emdash/api/media/file/${hero.replace(/^\/+/, '')}`
}
