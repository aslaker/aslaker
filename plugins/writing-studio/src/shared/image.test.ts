// @vitest-environment node
import { expect, it } from "vitest";

import { imageKey, imageType, MAX_BYTES, safeName, sizeWarning, tooLarge } from "./image.ts";

it("knows the three types by their first bytes", () => {
	const of = (text: string) => imageType(Uint8Array.from(text, (c) => c.charCodeAt(0)));
	expect([of("\xff\xd8\xff\xe0"), of("\x89PNG\r\n\x1a\n"), of("RIFF1234WEBPVP8 "), of("RIFF1234WAVE"), of("GIF89a"), of("")]).toEqual(["image/jpeg", "image/png", "image/webp", null, null, null]);
});

it("says how large a file is past 20 MB (REQ-68)", () => {
	expect(tooLarge(MAX_BYTES)).toBeNull();
	expect(tooLarge(MAX_BYTES + 1)).toBe("Too large (20.1 MB, limit 20 MB)");
	expect(tooLarge(24 * 1024 * 1024)).toBe("Too large (24 MB, limit 20 MB)");
});

it("makes a safe key", () => {
	expect(imageKey("a", "0123456789ab", "../../Été à Paris (final).JPEG", "image/jpeg")).toBe("blog/a/0123456789ab-ete-a-paris-final.jpg");
	expect(safeName("日本.png")).toBe("image");
	expect(safeName(`${"x".repeat(59)}-y.png`)).toBe("x".repeat(59));
});

it("warns under 2400×1260 and off 1.91:1 (REQ-69)", () => {
	for (const [width, height] of [[2400, 1260], [2400, 1257 + 3], [4800, 2520]] as const) expect(sizeWarning({ width, height })).toBeNull();
	expect(sizeWarning({ width: 1600, height: 900 })).toBe("1600×900: smaller than 2400×1260, so it can look soft, and not 1.91:1, so the site crops it as shown.");
	expect(sizeWarning({ width: 1200, height: 630 })).toMatch(/smaller/);
	expect(sizeWarning({ width: 3000, height: 3000 })).toBe("3000×3000: not 1.91:1, so the site crops it as shown.");
});
