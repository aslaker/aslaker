/**
 * Blog posts as files: `posts/<slug>/post.md`, read by the `posts` content
 * collection in `src/content.config.ts`. The rules for loading them live here
 * so they can be tested without Astro.
 */

import { z } from 'astro/zod'

export const POST_STAGES = ['seed', 'growing', 'ready', 'draft', 'published'] as const

export type PostStage = (typeof POST_STAGES)[number]

/**
 * Front matter of a `post.md`. Only `stage: published` posts appear on the
 * site, and only they need `publishedAt`. A studio post can sit at `draft`
 * with no description yet.
 */
export const postSchema = z
  .object({
    title: z.string().min(1),
    /** The meta description. Empty falls back to the body's first paragraph. */
    description: z.string().default(''),
    stage: z.enum(POST_STAGES),
    publishedAt: z.coerce.date().optional(),
    updatedAt: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    /** An R2 key in the media bucket, or an absolute URL. */
    hero: z.string().min(1).optional(),
    /** Alt text for the hero. Empty or missing means decorative. */
    heroAlt: z.string().optional(),
    /** The blog list, RSS and `llms.txt` text. Empty falls back to `description`. */
    excerpt: z.string().optional(),
    /** The main point, in one sentence (set in Shape). */
    point: z.string().optional(),
    /** Who the post is for (set in Shape). */
    audience: z.string().optional(),
  })
  .refine((d) => d.stage !== 'published' || d.publishedAt, {
    path: ['publishedAt'],
    message: 'A published post needs publishedAt',
  })

export type PostData = z.infer<typeof postSchema>

/** A post entry as the content collection returns it. */
export interface PostEntry {
  id: string
  body?: string
  data: PostData
}

type StagedEntry = { data: { stage: string; publishedAt?: Date } }

/** `T` narrowed to a published, dated post. */
export type Published<T extends StagedEntry> = T & { data: { stage: 'published'; publishedAt: Date } }

/** A published post: the only kind the site renders, and always dated. */
export type PublishedPostEntry = Published<PostEntry>

/** `<slug>/post.md` (relative to `posts/`) to `<slug>`. */
export function postIdFromPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/post\.md$/, '')
}

/** True when the site shows this post (INV-10): `stage: published` with a date. */
export function isPublished<T extends StagedEntry>(
  entry: T | null | undefined,
): entry is Published<T> {
  return entry?.data.stage === 'published' && entry.data.publishedAt instanceof Date
}

/** Published posts only, newest first. */
export function publishedPosts<T extends StagedEntry>(entries: T[]): Published<T>[] {
  return entries
    .filter((entry): entry is Published<T> => isPublished(entry))
    .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime())
}

interface EntryStore {
  set(entry: { id: string; data: Record<string, unknown> }): boolean
  delete(id: string): void
}

/**
 * Wraps a content store so it keeps only published posts. Anything else is
 * never stored, so a draft's text can't reach the built Worker's data chunk
 * (INV-10), and a post that goes back from published is dropped in dev.
 */
export function publishedOnlyStore<S extends EntryStore>(store: S): S {
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (prop === 'set') {
        return (entry: Parameters<S['set']>[0]) => {
          if (isPublished(entry as unknown as StagedEntry)) return target.set(entry)
          target.delete(entry.id)
          return false
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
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
