/**
 * Resized copies of post images, made by Cloudflare image resizing
 * (`/cdn-cgi/image/...` URLs on adamslaker.dev; Image Transformations must be
 * on for the zone). Hero images are uploaded large, so the blog list, related
 * posts and share cards ask for a smaller, cropped copy instead of loading the
 * original upload.
 */

import { SITE_ORIGIN } from './posts'

/** Hero and share images are 1.91:1, the shape LinkedIn, X and Slack show. */
export const HERO_WIDTH = 1200
export const HERO_HEIGHT = 630

/** Card thumbnails: 2x the widest card slot (224px), same 1.91:1 shape. */
export const THUMBNAIL_WIDTH = 640
export const THUMBNAIL_HEIGHT = 336

/** Widths in the hero's `srcset`. */
export const HERO_WIDTHS = [640, 750, 828, 1080, 1200, 1280, 1668, 2048, 2400] as const

/** `sizes` for the hero: the full 1200px slot on wide screens, the viewport below that. */
export const HERO_SIZES = '(min-width: 1200px) 1200px, 100vw'

export interface ResizeOptions {
  width: number
  height: number
  /** `auto` serves AVIF or WebP when the browser takes them. */
  format?: 'auto' | 'jpeg' | 'webp' | 'avif' | 'png'
}

/**
 * URL of a resized, cropped copy of `src`, or `src` itself when it isn't on
 * adamslaker.dev (images on other hosts aren't resized). Root-relative paths
 * are taken as adamslaker.dev paths. The URL is absolute so local dev uses
 * production's resizing.
 */
export function resizedImageUrl(
  src: string | null,
  { width, height, format = 'auto' }: ResizeOptions,
): string | null {
  if (!src) return null
  let url: URL
  try {
    url = new URL(src, SITE_ORIGIN)
  } catch {
    return src
  }
  if (url.origin !== SITE_ORIGIN) return src
  const options = `width=${width},height=${height},fit=cover,format=${format}`
  return `${SITE_ORIGIN}/cdn-cgi/image/${options}${url.pathname}${url.search}`
}

/** The hero's `srcset` at every width in `HERO_WIDTHS`, or null when the image can't be resized. */
export function heroSrcset(src: string | null): string | null {
  if (!src || resizedImageUrl(src, { width: HERO_WIDTH, height: HERO_HEIGHT }) === src) return null
  return HERO_WIDTHS.map((width) => {
    const height = Math.round((width * HERO_HEIGHT) / HERO_WIDTH)
    return `${resizedImageUrl(src, { width, height })} ${width}w`
  }).join(', ')
}

/** The same posts, each with a small card-sized copy of its image as `thumbnailImage`. */
export function withThumbnails<T extends { thumbnailImage: string | null }>(writings: T[]): T[] {
  return writings.map((writing) => ({
    ...writing,
    thumbnailImage: resizedImageUrl(writing.thumbnailImage, {
      width: THUMBNAIL_WIDTH,
      height: THUMBNAIL_HEIGHT,
    }),
  }))
}
