import { describe, expect, it } from 'vitest'
import { countWords, postDescription, postToMarkdown, readingTime, relatedWritings, summarize, tagsInUse, toWriting, type PublishedPostEntry } from './blog'

function post(overrides: Partial<PublishedPostEntry['data']> = {}, body = 'one two three'): PublishedPostEntry {
  return {
    id: 'hello-world',
    body,
    data: {
      title: 'Hello world',
      description: 'First post',
      stage: 'published',
      publishedAt: new Date('2026-12-01T12:00:00Z'),
      tags: ['Claude', 'TypeScript'],
      ...overrides,
    },
  }
}

describe('blog helpers', () => {
  it('counts words in Markdown, skipping bare syntax', () => {
    expect(countWords('## Heading\n\n- **one** two\\\n\\\nthree')).toBe(4)
    expect(countWords(undefined)).toBe(0)
  })

  it('rounds reading time up with a one minute floor', () => {
    expect(readingTime('short')).toBe(1)
    expect(readingTime(Array(450).fill('word').join(' '))).toBe(3)
  })

  it('maps a post entry to a Writing', () => {
    const writing = toWriting(post())
    expect(writing).toMatchObject({
      id: 'hello-world',
      slug: 'hello-world',
      title: 'Hello world',
      excerpt: 'First post',
      publishedAt: '2026-12-01T12:00:00.000Z',
      updatedAt: undefined,
      readTime: 1,
      tags: ['Claude', 'TypeScript'],
      headerImage: null,
      thumbnailImage: null,
      imageAlt: '',
    })
  })

  it('uses the excerpt when set, and the description when it is missing or blank', () => {
    expect(toWriting(post({ excerpt: 'The short version' })).excerpt).toBe('The short version')
    expect(toWriting(post({ excerpt: '' })).excerpt).toBe('First post')
    expect(toWriting(post({ excerpt: '   ' })).excerpt).toBe('First post')
    expect(toWriting(post()).excerpt).toBe('First post')
  })

  it('resolves the hero key and carries its alt text', () => {
    const writing = toWriting(post({ hero: 'a.jpg', heroAlt: 'Terminal on a desk', updatedAt: new Date('2026-12-02T00:00:00Z') }))
    expect(writing.headerImage).toBe('https://adamslaker.dev/_emdash/api/media/file/a.jpg')
    expect(writing.thumbnailImage).toBe(writing.headerImage)
    expect(writing.imageAlt).toBe('Terminal on a desk')
    expect(writing.updatedAt).toBe('2026-12-02T00:00:00.000Z')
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
    const markdown = postToMarkdown(post({}, '\nFirst paragraph.\n\n\n\nSecond one.\\\nSame paragraph.\n'))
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
        '',
        '',
        'Second one.\\',
        'Same paragraph.',
        '',
      ].join('\n'),
    )
  })
})

describe('post descriptions', () => {
  it('collapses a multi-line description and cuts at a word', () => {
    const result = summarize(`First line.\n${'word '.repeat(80)}`)
    expect(result).not.toContain('\n')
    expect(result.length).toBeLessThanOrEqual(160)
    expect(result.endsWith('word…')).toBe(true)
  })

  it('leaves a short description alone', () => {
    expect(postDescription('Short and clear.', '')).toBe('Short and clear.')
  })

  it('falls back to the first paragraph of the body when there is no description', () => {
    expect(postDescription('  ', '## Heading\n\n\\\nOpening\nline.\\\n\nSecond.')).toBe('Opening line.')
  })
})
