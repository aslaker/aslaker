import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { heroUrl, postIdFromPath, postSchema, publishedPosts } from './posts'

const valid = {
  title: 'Hello world',
  description: 'First post',
  stage: 'published',
  publishedAt: '2026-12-01T12:00:00.000Z',
}

const entry = (id: string, stage: string, publishedAt: string) => ({ id, data: { stage, publishedAt: new Date(publishedAt) } })

describe('postSchema', () => {
  it('accepts the minimum front matter and fills defaults', () => {
    const data = postSchema.parse(valid)
    expect(data.publishedAt).toEqual(new Date('2026-12-01T12:00:00.000Z'))
    expect(data.tags).toEqual([])
    expect(data.hero).toBeUndefined()
    expect(data.updatedAt).toBeUndefined()
  })

  it('accepts every optional field', () => {
    const data = postSchema.parse({ ...valid, updatedAt: '2026-12-02', tags: ['AI'], hero: 'a.png', heroAlt: '' })
    expect(data).toMatchObject({ tags: ['AI'], hero: 'a.png', heroAlt: '' })
  })

  it('rejects an unknown stage and a missing title', () => {
    expect(postSchema.safeParse({ ...valid, stage: 'draft' }).success).toBe(false)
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
      entry('new', 'published', '2026-12-01'),
    ]
    expect(publishedPosts(posts).map((post) => post.id)).toEqual(['new', 'old'])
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
