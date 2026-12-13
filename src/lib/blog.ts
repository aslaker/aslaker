/**
 * Helpers that turn EmDash `posts` entries into the `Writing` shape the
 * existing blog components already render.
 */

import type { PortableTextBlock } from 'emdash'
import type { Writing } from '../types'

const WORDS_PER_MINUTE = 200

export type ImageValue = {
  id?: string
  src?: string
  alt?: string
  width?: number
  height?: number
  meta?: Record<string, unknown>
}

/** Minimal shape of an EmDash post entry that these helpers read. */
export interface PostEntry {
  id: string
  data: {
    id: string
    slug: string | null
    title: string
    excerpt?: string
    featured_image?: ImageValue
    content?: PortableTextBlock[]
    publishedAt: Date | null
    createdAt: Date
    updatedAt?: Date
    terms?: Record<string, { label: string }[]>
  }
}

type TextBlock = { _type: 'block'; children: { _type: string; text?: string }[] }

function isTextBlock(block: unknown): block is TextBlock {
  const candidate = block as Partial<TextBlock> | null
  return candidate?._type === 'block' && Array.isArray(candidate.children)
}

/** Plain text of the Portable Text blocks, for reading time. */
export function extractText(blocks: PortableTextBlock[] | undefined): string {
  if (!Array.isArray(blocks)) return ''
  return (blocks as unknown[])
    .filter(isTextBlock)
    .map((block) =>
      block.children
        .filter((child) => child._type === 'span' && typeof child.text === 'string')
        .map((span) => span.text)
        .join(''),
    )
    .join(' ')
}

export function readingTime(blocks: PortableTextBlock[] | undefined): number {
  const words = extractText(blocks).split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))
}

/**
 * Public URL of an EmDash image field. External images keep their own `src`;
 * images in the media library are served from EmDash's media route.
 */
export function imageUrl(image: ImageValue | undefined): string | null {
  if (!image) return null
  if (typeof image.src === 'string' && image.src) return image.src
  const storageKey =
    (typeof image.meta?.storageKey === 'string' ? image.meta.storageKey : undefined) ?? image.id
  return storageKey ? `/_emdash/api/media/file/${storageKey}` : null
}

export function toWriting(post: PostEntry): Writing {
  const { data } = post
  const image = imageUrl(data.featured_image)
  const published = data.publishedAt ?? data.createdAt
  return {
    id: data.id,
    slug: data.slug ?? post.id,
    title: data.title,
    excerpt: data.excerpt ?? '',
    // The body is rendered by Astro from Portable Text, not parsed from this.
    content: '',
    thumbnailImage: image,
    headerImage: image,
    imageAlt: data.featured_image?.alt ?? '',
    publishedAt: published.toISOString(),
    updatedAt: data.updatedAt?.toISOString(),
    readTime: readingTime(data.content),
    tags: (data.terms?.tag ?? []).map((term) => term.label),
  }
}

const DESCRIPTION_LENGTH = 160

/** One line of at most `max` characters, cut at a word boundary. */
export function summarize(text: string, max = DESCRIPTION_LENGTH): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  const cut = line.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > 0 ? space : max - 1).replace(/[\s,;:.]+$/, '')}…`
}

/** A post's meta description: the given text, or its first paragraph. */
export function postDescription(text: string | null | undefined, blocks: PortableTextBlock[] | undefined): string {
  if (text?.trim()) return summarize(text)
  const first = blocks?.find((block) => extractText([block]).trim())
  return summarize(first ? extractText([first]) : '')
}

/** Posts that share the most tags with `writing`, best match first. */
export function relatedWritings(writing: Writing, others: Writing[], limit = 3): Writing[] {
  return others
    .filter((other) => other.id !== writing.id)
    .map((other) => ({
      other,
      shared: other.tags.filter((tag) => writing.tags.includes(tag)).length,
    }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, limit)
    .map(({ other }) => other)
}

/** Every tag used by at least one post, in first-seen order. */
export function tagsInUse(writings: Writing[]): string[] {
  return [...new Set(writings.flatMap((writing) => writing.tags))]
}

/**
 * The published post as a Markdown file: a small front matter block, the
 * title as a heading, then the body. The writing-style loop compares this
 * with the first draft in `blog-drafts/`.
 */
export function postToMarkdown(post: PostEntry, toMarkdown: (blocks: PortableTextBlock[]) => string): string {
  const writing = toWriting(post)
  const frontMatter = [
    '---',
    `title: ${JSON.stringify(writing.title)}`,
    `slug: ${JSON.stringify(writing.slug)}`,
    `publishedAt: ${JSON.stringify(writing.publishedAt)}`,
    `url: ${JSON.stringify(`https://adamslaker.dev/blog/${writing.slug}`)}`,
    '---',
  ].join('\n')
  const body = toMarkdown(post.data.content ?? []).trim()
  return `${frontMatter}\n\n# ${writing.title}\n\n${body}\n`
}
