# LinkedIn Post Draft

**PR:** #60 - Show blog hero images whole and resize them for cards and sharing
**Generated:** 2026-12-09
**Draft ID:** 2026-12-09-blog-hero-images

---

My blog hero images were showing a thin 5:1 strip of the picture. On a wide screen you basically saw a stripe.

The hero was a full-width banner locked to 256 to 384px tall, and the image just cropped to fit. Worse, the blog list and related cards all loaded the original upload.

So I changed three things:

→ The hero now shows the whole image in a 1200x630 frame, the same 1.91:1 shape LinkedIn, X and Slack use for link previews
→ Cards get a small 640x336 WebP copy
→ The share card gets a 1200x630 JPEG with its size and alt text

The part I liked: the featured image slot already existed, so there was no schema change. Astro's image service on Cloudflare's Images binding does the resizing, and it falls back to the original if it can't.

One catch is that each unique size counts toward the free 5,000 transformations a month. That's about 20 per post, so I'm fine for a long while.

Now I upload heroes at 2400x1260 and the rest takes care of itself.

How do you handle images on your own site? Do you resize at upload or on request?

---

**Suggested hashtags:** #Astro #Cloudflare
**Suggested posting time:** morning CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/2026-12-09-blog-hero-images.md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
