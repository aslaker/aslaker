/**
 * Helpers that turn `posts` collection entries (`posts/<slug>/post.md`) into
 * the `Writing` shape the blog components render.
 */

import type { Writing } from '../types'
import { heroUrl, type PublishedPostEntry } from './posts'

export type { PostEntry, PublishedPostEntry } from './posts'

const WORDS_PER_MINUTE = 200

/** Words in a Markdown body. Tokens with no letter or digit (`#`, `-`, `\`) don't count. */
export function countWords(markdown: string | undefined): number {
  if (!markdown) return 0
  return markdown.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length
}

export function readingTime(markdown: string | undefined): number {
  return Math.max(1, Math.ceil(countWords(markdown) / WORDS_PER_MINUTE))
}

/** A published post as a `Writing`. Hidden posts never reach the site, so this takes only published ones. */
export function toWriting(post: PublishedPostEntry): Writing {
  const { data } = post
  const image = heroUrl(data.hero)
  return {
    id: post.id,
    slug: post.id,
    title: data.title,
    // The list, RSS and llms.txt text: the excerpt, or the description when it's empty.
    excerpt: data.excerpt?.trim() || data.description,
    // The body is rendered by Astro from the Markdown file, not parsed from this.
    content: '',
    thumbnailImage: image,
    headerImage: image,
    imageAlt: data.heroAlt ?? '',
    publishedAt: data.publishedAt.toISOString(),
    updatedAt: data.updatedAt?.toISOString(),
    readTime: readingTime(post.body),
    tags: data.tags,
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

/** Plain text of a Markdown paragraph: hard-break backslashes and line breaks become spaces. */
function paragraphText(paragraph: string): string {
  return paragraph
    .replace(/\\$/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A post's meta description: the given text, or the first paragraph of its Markdown body. */
export function postDescription(text: string | null | undefined, markdown: string | undefined): string {
  if (text?.trim()) return summarize(text)
  const first = (markdown ?? '')
    .split(/\n\s*\n/)
    .map(paragraphText)
    .find((paragraph) => paragraph && !paragraph.startsWith('#'))
  return summarize(first ?? '')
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
 * title as a heading, then the body as written in `post.md`. The
 * writing-style loop compares this with the first draft in `blog-drafts/`.
 */
export function postToMarkdown(post: PublishedPostEntry): string {
  const writing = toWriting(post)
  const frontMatter = [
    '---',
    `title: ${JSON.stringify(writing.title)}`,
    `slug: ${JSON.stringify(writing.slug)}`,
    `publishedAt: ${JSON.stringify(writing.publishedAt)}`,
    `url: ${JSON.stringify(`https://adamslaker.dev/blog/${writing.slug}`)}`,
    '---',
  ].join('\n')
  const body = (post.body ?? '').trim()
  return `${frontMatter}\n\n# ${writing.title}\n\n${body}\n`
}
