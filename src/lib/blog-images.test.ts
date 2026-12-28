import { describe, expect, it } from 'vitest'
import { HERO_WIDTHS, heroSrcset, resizedImageUrl, withThumbnails } from './blog-images'

const hero = 'https://adamslaker.dev/_emdash/api/media/file/a.jpg'

describe('resizedImageUrl', () => {
  it('builds a Cloudflare resizing URL for this site\'s media', () => {
    expect(resizedImageUrl(hero, { width: 1200, height: 630, format: 'jpeg' })).toBe(
      'https://adamslaker.dev/cdn-cgi/image/width=1200,height=630,fit=cover,format=jpeg/_emdash/api/media/file/a.jpg',
    )
  })

  it('defaults to format=auto and takes root-relative paths as this site\'s', () => {
    expect(resizedImageUrl('/_emdash/api/media/file/a.jpg', { width: 640, height: 336 })).toBe(
      'https://adamslaker.dev/cdn-cgi/image/width=640,height=336,fit=cover,format=auto/_emdash/api/media/file/a.jpg',
    )
  })

  it('leaves images on other sites alone', () => {
    const src = 'https://images.example.com/a.jpg'
    expect(resizedImageUrl(src, { width: 640, height: 336 })).toBe(src)
  })

  it('returns null for a post with no image', () => {
    expect(resizedImageUrl(null, { width: 640, height: 336 })).toBeNull()
  })
})

describe('heroSrcset', () => {
  it('lists every width at 1.91:1', () => {
    const entries = heroSrcset(hero)!.split(', ')
    expect(entries).toHaveLength(HERO_WIDTHS.length)
    expect(entries[0]).toBe(
      'https://adamslaker.dev/cdn-cgi/image/width=640,height=336,fit=cover,format=auto/_emdash/api/media/file/a.jpg 640w',
    )
    expect(entries).toContain(
      'https://adamslaker.dev/cdn-cgi/image/width=1668,height=876,fit=cover,format=auto/_emdash/api/media/file/a.jpg 1668w',
    )
    expect(entries.at(-1)).toContain('width=2400,height=1260,')
  })

  it('has no srcset for an image it can\'t resize', () => {
    expect(heroSrcset('https://images.example.com/a.jpg')).toBeNull()
    expect(heroSrcset(null)).toBeNull()
  })
})

describe('withThumbnails', () => {
  it('swaps each image for a 640x336 copy', () => {
    const [withImage, without] = withThumbnails([{ thumbnailImage: hero }, { thumbnailImage: null }])
    expect(withImage.thumbnailImage).toContain('/cdn-cgi/image/width=640,height=336,fit=cover,format=auto/')
    expect(without.thumbnailImage).toBeNull()
  })
})
