import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { heroUrl, isPublished, postIdFromPath, postSchema, publishedOnlyStore, publishedPosts } from './posts'

const valid = {
  title: 'Hello world',
  description: 'First post',
  stage: 'published',
  publishedAt: '2026-12-01T12:00:00.000Z',
}

const entry = (id: string, stage: string, publishedAt?: string) => ({
  id,
  data: { stage, publishedAt: publishedAt ? new Date(publishedAt) : undefined },
})

describe('postSchema', () => {
  it('accepts the minimum front matter and fills defaults', () => {
    const data = postSchema.parse(valid)
    expect(data.publishedAt).toEqual(new Date('2026-12-01T12:00:00.000Z'))
    expect(data.tags).toEqual([])
    expect(data.hero).toBeUndefined()
    expect(data.updatedAt).toBeUndefined()
  })

  it('accepts every optional field', () => {
    const data = postSchema.parse({
      ...valid,
      updatedAt: '2026-12-02',
      tags: ['AI'],
      hero: 'a.png',
      heroAlt: '',
      excerpt: 'Short',
      point: 'The point',
      audience: 'Engineers',
    })
    expect(data).toMatchObject({ tags: ['AI'], hero: 'a.png', heroAlt: '', excerpt: 'Short', point: 'The point', audience: 'Engineers' })
  })

  it('accepts a draft with no publishedAt or description, and defaults the description to empty', () => {
    const data = postSchema.parse({ title: 'Work in progress', stage: 'draft' })
    expect(data.description).toBe('')
    expect(data.publishedAt).toBeUndefined()
    expect(data.excerpt).toBeUndefined()
  })

  it.each(['seed', 'growing', 'ready', 'draft'])('accepts %s without publishedAt', (stage) => {
    expect(postSchema.safeParse({ title: 'T', stage }).success).toBe(true)
  })

  it('rejects a published post with no publishedAt, naming the field', () => {
    const { publishedAt: _publishedAt, ...undated } = valid
    const result = postSchema.safeParse(undated)
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain('publishedAt')
  })

  it('rejects an unknown stage and a missing title', () => {
    expect(postSchema.safeParse({ ...valid, stage: 'final' }).success).toBe(false)
    const { title: _title, ...noTitle } = valid
    expect(postSchema.safeParse(noTitle).success).toBe(false)
    expect(postSchema.safeParse({ ...valid, publishedAt: 'not a date' }).success).toBe(false)
  })
})

describe('postIdFromPath', () => {
  it('uses the folder name as the id', () => {
    expect(postIdFromPath('the-patterns-didnt-change-the-speed-did/post.md')).toBe('the-patterns-didnt-change-the-speed-did')
  })
})

describe('publishedPosts', () => {
  it('keeps only published posts, newest first', () => {
    const posts = [
      entry('old', 'published', '2026-01-01'),
      entry('ready', 'ready', '2026-12-30'),
      entry('seed', 'seed', '2026-12-30'),
      entry('growing', 'growing', '2026-12-30'),
      entry('draft', 'draft'),
      entry('new', 'published', '2026-12-01'),
    ]
    expect(publishedPosts(posts).map((post) => post.id)).toEqual(['new', 'old'])
  })
})

describe('isPublished', () => {
  it('is true only for a dated published post', () => {
    expect(isPublished(entry('a', 'published', '2026-12-01'))).toBe(true)
    expect(isPublished(entry('b', 'published'))).toBe(false)
    for (const stage of ['seed', 'growing', 'ready', 'draft']) expect(isPublished(entry(stage, stage, '2026-12-01'))).toBe(false)
    expect(isPublished(undefined)).toBe(false)
  })
})

describe('publishedOnlyStore', () => {
  class Store {
    entries = new Map<string, unknown>()
    set(entry: { id: string; data: Record<string, unknown> }) {
      this.entries.set(entry.id, entry)
      return true
    }
    delete(id: string) {
      this.entries.delete(id)
    }
    keys() {
      return [...this.entries.keys()]
    }
  }

  it('stores published posts and drops every other stage', () => {
    const inner = new Store()
    const store = publishedOnlyStore(inner)
    expect(store.set(entry('live', 'published', '2026-12-01'))).toBe(true)
    for (const stage of ['seed', 'growing', 'ready', 'draft']) expect(store.set(entry(stage, stage))).toBe(false)
    expect(store.keys()).toEqual(['live'])
  })

  it('removes a post that goes back from published', () => {
    const store = publishedOnlyStore(new Store())
    store.set(entry('post', 'published', '2026-12-01'))
    store.set(entry('post', 'draft'))
    expect(store.keys()).toEqual([])
  })
})

describe('heroUrl', () => {
  it('resolves a bare R2 key to the media route on adamslaker.dev', () => {
    expect(heroUrl('01M9.png')).toBe('https://adamslaker.dev/_emdash/api/media/file/01M9.png')
  })

  it('uses an absolute URL as it is', () => {
    expect(heroUrl('https://images.example.com/a.jpg')).toBe('https://images.example.com/a.jpg')
  })

  it('is null without a hero', () => {
    expect(heroUrl(undefined)).toBeNull()
  })
})

describe('posts/ files', () => {
  const root = join(process.cwd(), 'posts')
  const slugs = existsSync(root) ? readdirSync(root).filter((name) => existsSync(join(root, name, 'post.md'))) : []

  it('has at least one post', () => {
    expect(slugs.length).toBeGreaterThan(0)
  })

  it.each(slugs)('%s/post.md matches the schema', (slug) => {
    const source = readFileSync(join(root, slug, 'post.md'), 'utf8')
    const match = source.match(/^---\n([\s\S]*?)\n---\n/)
    expect(match, 'front matter block').not.toBeNull()
    const result = postSchema.safeParse(parse(match![1]))
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true)
  })
})
