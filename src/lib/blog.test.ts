import { describe, expect, it } from 'vitest'
import type { PortableTextBlock } from 'emdash'
import { portableTextToMarkdown } from 'emdash/client'
import { postDescription, summarize, extractText, imageUrl, postToMarkdown, readingTime, relatedWritings, tagsInUse, toWriting, type PostEntry } from './blog'

const block = (text: string): PortableTextBlock =>
  ({ _type: 'block', _key: text, style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 's', text, marks: [] }] }) as unknown as PortableTextBlock

function post(overrides: Partial<PostEntry['data']> = {}): PostEntry {
  return {
    id: 'hello-world',
    data: {
      id: '01ABC',
      slug: 'hello-world',
      title: 'Hello world',
      excerpt: 'First post',
      content: [block('one two three')],
      publishedAt: new Date('2026-12-01T12:00:00Z'),
      createdAt: new Date('2026-11-30T12:00:00Z'),
      terms: { tag: [{ label: 'Claude' }, { label: 'TypeScript' }] },
      ...overrides,
    },
  }
}

describe('blog helpers', () => {
  it('extracts text from text blocks only', () => {
    const code = { _type: 'code', _key: 'c', code: 'ignored' } as unknown as PortableTextBlock
    expect(extractText([block('hello'), code, block('world')])).toBe('hello world')
    expect(extractText(undefined)).toBe('')
  })

  it('rounds reading time up with a one minute floor', () => {
    expect(readingTime([block('short')])).toBe(1)
    expect(readingTime([block(Array(450).fill('word').join(' '))])).toBe(3)
  })

  it('builds image URLs for external and library images', () => {
    expect(imageUrl({ src: 'https://example.com/a.jpg' })).toBe('https://example.com/a.jpg')
    expect(imageUrl({ id: 'img1', meta: { storageKey: 'uploads/a.jpg' } })).toBe('/_emdash/api/media/file/uploads/a.jpg')
    expect(imageUrl({ id: 'img1' })).toBe('/_emdash/api/media/file/img1')
    expect(imageUrl(undefined)).toBeNull()
  })

  it('maps a post entry to a Writing', () => {
    const writing = toWriting(post())
    expect(writing).toMatchObject({
      id: '01ABC',
      slug: 'hello-world',
      title: 'Hello world',
      excerpt: 'First post',
      publishedAt: '2026-12-01T12:00:00.000Z',
      readTime: 1,
      tags: ['Claude', 'TypeScript'],
      headerImage: null,
      imageAlt: '',
    })
  })

  it('carries the image alt text from EmDash', () => {
    const writing = toWriting(
      post({ featured_image: { id: 'img1', alt: 'Terminal on a desk', meta: { storageKey: 'a.jpg' } } }),
    )
    expect(writing.headerImage).toBe('/_emdash/api/media/file/a.jpg')
    expect(writing.imageAlt).toBe('Terminal on a desk')
  })

  it('falls back to the entry id and created date', () => {
    const writing = toWriting(post({ slug: null, publishedAt: null, terms: undefined }))
    expect(writing.slug).toBe('hello-world')
    expect(writing.publishedAt).toBe('2026-11-30T12:00:00.000Z')
    expect(writing.tags).toEqual([])
  })

  it('ranks related posts by shared tags', () => {
    const base = toWriting(post())
    const one = { ...base, id: '2', tags: ['Claude'] }
    const two = { ...base, id: '3', tags: ['Claude', 'TypeScript'] }
    const none = { ...base, id: '4', tags: ['Zod'] }
    expect(relatedWritings(base, [base, one, two, none]).map((w) => w.id)).toEqual(['3', '2'])
    expect(tagsInUse([one, two, none])).toEqual(['Claude', 'TypeScript', 'Zod'])
  })

  it('renders a published post as Markdown with front matter', () => {
    const markdown = postToMarkdown(post({ content: [block('First paragraph.'), block('Second one.')] }), portableTextToMarkdown)
    expect(markdown).toBe(
      [
        '---',
        'title: "Hello world"',
        'slug: "hello-world"',
        'publishedAt: "2026-12-01T12:00:00.000Z"',
        'url: "https://adamslaker.dev/blog/hello-world"',
        '---',
        '',
        '# Hello world',
        '',
        'First paragraph.',
        '',
        'Second one.',
        '',
      ].join('\n'),
    )
  })
})

describe('post descriptions', () => {
  const block = (text: string) => ({ _type: 'block', _key: text, children: [{ _type: 'span', text }] })

  it('collapses a multi-line excerpt and cuts at a word', () => {
    const result = summarize(`First line.\n${'word '.repeat(80)}`)
    expect(result).not.toContain('\n')
    expect(result.length).toBeLessThanOrEqual(160)
    expect(result.endsWith('word…')).toBe(true)
  })

  it('leaves a short description alone', () => {
    expect(postDescription('Short and clear.', [])).toBe('Short and clear.')
  })

  it('falls back to the first paragraph when there is no excerpt', () => {
    expect(postDescription('  ', [block(''), block('Opening line.'), block('Second.')])).toBe('Opening line.')
  })
})
