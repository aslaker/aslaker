import { describe, expect, it, vi } from 'vitest'
import { resizedImageUrl, withThumbnails, type GetImage } from './blog-images'

const origin = 'https://adamslaker.dev'

/** Stands in for Astro's image service: returns an /_image URL for anything it's given. */
const resizing: GetImage = vi.fn(async ({ src, width, height, format }) => ({
  src: `/_image?href=${encodeURIComponent(src)}&w=${width}&h=${height}&f=${format}`,
}))

describe('resizedImageUrl', () => {
  it('resizes this site\'s media from an absolute URL', async () => {
    const url = await resizedImageUrl(resizing, '/_emdash/api/media/file/a.jpg', origin, {
      width: 1200,
      height: 630,
      format: 'jpg',
    })
    expect(url).toBe(
      `/_image?href=${encodeURIComponent('https://adamslaker.dev/_emdash/api/media/file/a.jpg')}&w=1200&h=630&f=jpg`,
    )
    expect(resizing).toHaveBeenCalledWith(expect.objectContaining({ fit: 'cover' }))
  })

  it('leaves images on other sites alone', async () => {
    const src = 'https://images.example.com/a.jpg'
    expect(await resizedImageUrl(resizing, src, origin, { width: 640, height: 336 })).toBe(src)
  })

  it('falls back to the original when the service passes it through or fails', async () => {
    const passthrough: GetImage = async ({ src }) => ({ src })
    const failing: GetImage = async () => {
      throw new Error('no image service')
    }
    const src = '/_emdash/api/media/file/a.jpg'
    expect(await resizedImageUrl(passthrough, src, origin, { width: 640, height: 336 })).toBe(src)
    expect(await resizedImageUrl(failing, src, origin, { width: 640, height: 336 })).toBe(src)
  })

  it('returns null for a post with no image', async () => {
    expect(await resizedImageUrl(resizing, null, origin, { width: 640, height: 336 })).toBeNull()
  })
})

describe('withThumbnails', () => {
  it('swaps each image for a 640x336 WebP copy', async () => {
    const [withImage, without] = await withThumbnails(
      resizing,
      [{ thumbnailImage: '/_emdash/api/media/file/a.jpg' }, { thumbnailImage: null }],
      origin,
    )
    expect(withImage.thumbnailImage).toContain('&w=640&h=336&f=webp')
    expect(without.thumbnailImage).toBeNull()
  })
})
