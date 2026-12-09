/**
 * Resized copies of post images, made by Astro's image service (Cloudflare's
 * Images binding in production). Hero images are uploaded large, so the blog
 * list, related posts and share cards ask for a smaller, cropped copy instead
 * of loading the original upload.
 */

/** Hero and share images are 1.91:1, the shape LinkedIn, X and Slack show. */
export const HERO_WIDTH = 1200
export const HERO_HEIGHT = 630

/** Card thumbnails: 2x the widest card slot (224px), same 1.91:1 shape. */
export const THUMBNAIL_WIDTH = 640
export const THUMBNAIL_HEIGHT = 336

/** The part of Astro's `getImage` these helpers use. */
export type GetImage = (options: {
  src: string
  width: number
  height: number
  format?: string
  fit?: string
}) => Promise<{ src: string }>

/**
 * URL of a resized copy of `src`, or `src` itself when the image service
 * can't resize it (an outside host, or no image service in tests).
 *
 * Root-relative media paths are resolved against `origin` first, because
 * Astro only resizes absolute URLs.
 */
export async function resizedImageUrl(
  getImage: GetImage,
  src: string | null,
  origin: string,
  { width, height, format = 'webp' }: { width: number; height: number; format?: string },
): Promise<string | null> {
  if (!src) return null
  let absolute: string
  try {
    absolute = new URL(src, origin).href
  } catch {
    return src
  }
  // Only resize this site's own media; anything else stays as it is.
  if (new URL(absolute).origin !== new URL(origin).origin) return src
  try {
    const result = await getImage({ src: absolute, width, height, format, fit: 'cover' })
    return result.src && result.src !== absolute ? result.src : src
  } catch {
    return src
  }
}

/** The same posts, each with a small card-sized copy of its image as `thumbnailImage`. */
export async function withThumbnails<T extends { thumbnailImage: string | null }>(
  getImage: GetImage,
  writings: T[],
  origin: string,
): Promise<T[]> {
  return Promise.all(
    writings.map(async (writing) => ({
      ...writing,
      thumbnailImage: await resizedImageUrl(getImage, writing.thumbnailImage, origin, {
        width: THUMBNAIL_WIDTH,
        height: THUMBNAIL_HEIGHT,
      }),
    })),
  )
}
