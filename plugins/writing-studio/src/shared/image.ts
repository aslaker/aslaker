// Which images the studio uploads and what it calls them. Pure: the page
// checks a file before it's sent, and the server checks its bytes again.

/** The bucket behind the site's `MEDIA` binding (wrangler.jsonc; a test compares them). */
export const BUCKET = "adamslaker-dev-media";

export const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type ImageType = keyof typeof IMAGE_TYPES;

const MB = 1024 * 1024;
export const MAX_BYTES = 20 * MB;

const startsWith = (bytes: Uint8Array, start: readonly number[], at = 0) => start.every((byte, i) => bytes[at + i] === byte);

/** The type an image's first bytes give it, whatever its name says. Null for anything the studio doesn't take. */
export function imageType(bytes: Uint8Array): ImageType | null {
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
	// "RIFF", four bytes of size, "WEBP".
	if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
	return null;
}

export const WRONG_TYPE = "Only JPEG, PNG and WebP images work, up to 20 MB";

/** "Too large (24 MB, limit 20 MB)", or null when it fits. */
export function tooLarge(size: number): string | null {
	if (size <= MAX_BYTES) return null;
	// Rounded up, so 20.01 MB never reads as 20.
	return `Too large (${Math.ceil((size / MB) * 10) / 10} MB, limit 20 MB)`;
}

/** A file's name as a key can have it: "My Hero (1).PNG" → "my-hero-1". */
export function safeName(name: string): string {
	const safe = name
		.replace(/\.[^.]*$/, "")
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 60)
		.replace(/^-+|-+$/g, "");
	return safe || "image";
}

/** `hash` is the first 12 hex digits of the file's sha256. */
export const imageKey = (slug: string, hash: string, name: string, type: ImageType) => `blog/${slug}/${hash}-${safeName(name)}.${IMAGE_TYPES[type]}`;

const WIDTH = 2400;
const HEIGHT = 1260;

/** Why a hero of this size looks worse on the site, or null when it's right (REQ-69). */
export function sizeWarning({ width, height }: { width: number; height: number }): string | null {
	const ratio = width / height;
	const small = width < WIDTH || height < HEIGHT;
	const cropped = ratio < 1.89 || ratio > 1.93;
	if (!small && !cropped) return null;
	const problems = [small && `smaller than ${WIDTH}×${HEIGHT}, so it can look soft`, cropped && "not 1.91:1, so the site crops it as shown"];
	return `${width}×${height}: ${problems.filter(Boolean).join(", and ")}.`;
}
