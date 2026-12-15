# SEO plan for adamslaker.dev

Written December 2026. Strategy and rules: `.claude/skills/seo/references/strategy.md`. Re-check with `node .claude/skills/seo/scripts/check-live.mjs`.

## Where the site stands

17 checks fail on the live site. The ones that matter most:

1. No declared sitemap lists the blog post.
2. The home page doesn't link to the blog without JavaScript.
3. Three other hosts and plain HTTP serve a full copy of the home page.
4. No structured data anywhere.
5. No page mentions Madison, Wisconsin or Milwaukee.
6. The only post has a 646-character description.

Working already: AI and search crawlers get 200, the home and post pages have canonicals and share images, and posts are server rendered.

Speed (one lab run each): home LCP 4.1s, post blocking time 790ms. Lighthouse's SEO score is 100 on both pages despite the list above.

## Work, in order

| Phase | Specs | Result |
|---|---|---|
| 1. Get crawled correctly | 014, 015, 016 | One URL per page, every post discoverable |
| 2. Say who Adam is | 017, 018, 019, 020 | Linked identity, author page, service page |
| 3. Sharpen | 021, 022, 023 | Home copy, speed, llms.txt |

## Steps only Adam can do

- [ ] Turn on "Always Use HTTPS" for adamslaker.dev and adamslaker.com in Cloudflare.
- [ ] Write a 120-160 character excerpt for the published post.
- [ ] Put https://adamslaker.dev in the website field of the GitHub profile (empty now) and on LinkedIn.
- [ ] Link to adamslaker.dev from the founder section on localtechlabs.io.
- [ ] Supply the bio and engagement details for `/about` and `/consulting`.
- [ ] Offer a talk to a Madison or Milwaukee meetup and ask for a link from the event page.

## Blog plan

This is where citations come from. Ideas drawn from the site's projects and the first post; keep the ones Adam has real experience with and move them into `digital-garden/`.

1. What a week of engineering looks like when agents write the code
2. Writing specs that coding agents can finish
3. Running several agents at once: what breaks and how to catch it
4. What I check before trusting an agent's "done"
5. When a startup needs a fractional CTO, and when it doesn't
6. Where AI actually paid off for a small business (only with a real case)
7. Building the Tasterra or Spanreedr AI features: decisions I'd reverse

Aim for one every two to four weeks. Each follows "Being cited" in the strategy.

## Not doing

Analytics and rank tracking (not wanted now), per-city pages, FAQ rich result markup, a personal Google Business Profile. Without tracking there's no way to confirm rankings or citations moved; a free Search Console property would be the smallest step if that changes.

## Older specs

The 14 files from the earlier audit are in `docs/seo/specs/superseded/`. They predate the current blog. Favicon/manifest and resource hints from that set weren't re-audited.
