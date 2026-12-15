import { describe, expect, it } from 'vitest'
import { blogPostGraph, siteGraph, toJsonLd } from './schema'
import type { Writing } from '../types'

const writing: Writing = {
  id: '1',
  slug: 'a',
  title: 'A </script> title',
  excerpt: '',
  content: '',
  thumbnailImage: null,
  headerImage: null,
  publishedAt: '2026-12-01T12:00:00.000Z',
  readTime: 1,
  tags: ['Claude'],
}

const node = (data: { '@graph'?: unknown }, type: string) =>
  (data['@graph'] as Record<string, unknown>[]).find((n) => n['@type'] === type)!

describe('structured data', () => {
  it('gives the person a city, profiles and a business, with no street address', () => {
    const person = node(siteGraph(), 'Person')
    expect(person.address).toMatchObject({ addressLocality: 'Madison' })
    expect(person.address).not.toHaveProperty('streetAddress')
    expect(person.sameAs).toEqual(['https://github.com/aslaker', 'https://linkedin.com/in/adam-slaker'])
    expect(node(siteGraph(), 'Organization').name).toBe('LocalTech Labs')
  })

  it('credits the post to the same person and falls back to the publish date', () => {
    const data = blogPostGraph({ writing, url: 'https://adamslaker.dev/blog/a', description: 'd', image: 'i' })
    const post = node(data, 'BlogPosting')
    expect(post.author).toMatchObject({ '@id': node(data, 'Person')['@id'] })
    expect(post.dateModified).toBe(writing.publishedAt)
    expect(toJsonLd(data)).not.toContain('</script')
  })
})
