# EmDash blog

The blog at adamslaker.dev/blog reads posts from EmDash instead of
`src/data/site-data.ts`. Everything else on the site is unchanged and still
comes from `site-data.ts` (the README sync depends on it).

## What changed

- `astro.config.mjs`: `output: 'server'` with the `@astrojs/cloudflare`
  adapter and the `emdash` integration (D1 for content, R2 for media).
- The home page and 404 page are prerendered. `/blog`, `/blog/[slug]`,
  `/rss.xml` and `/_emdash/*` render on the Worker, so a new post shows up
  without a rebuild.
- `src/worker.ts` extends `EmDashWorker` and keeps the redirect from
  adamslaker.com and the www hosts to adamslaker.dev.
- `wrangler.jsonc` adds the `DB` (D1) and `MEDIA` (R2) bindings, the
  co-editing Durable Object, and a once-a-minute cron that publishes
  scheduled posts. The adapter adds a `SESSION` KV namespace and an
  `IMAGES` binding at build time.
- `seed/seed.json` defines the `posts` collection (title, excerpt, featured
  image, content) and the `tag` taxonomy with the existing blog tags.
- The existing blog components render the posts. `BlogDetail` takes the
  post body as children, rendered from Portable Text by Astro.

## Launch steps

1. **API token.** The `CLOUDFLARE_API_TOKEN` GitHub secret used by the
   deploy workflow needs permission to create D1 databases, R2 buckets and
   KV namespaces, as well as deploy Workers. The first deploy creates them.
2. **Deploy.** Merging to `main` deploys. The first deploy creates the
   `adamslaker-dev` D1 database, the `adamslaker-dev-media` R2 bucket and
   the session KV namespace on the Cloudflare account. R2 has to be turned
   on for the account first. The D1 and KV ids are pinned in
   `wrangler.jsonc`, because CI can't write new ids back. Each deploy
   applies EmDash's database migrations first, from the build's
   `.emdash/migrations.json` manifest
   (`scripts/emdash-migrate.mjs`), pinned to that database by
   `EMDASH_D1_FINGERPRINT` in the deploy workflow.
3. **Admin setup, right away.** Open https://adamslaker.dev/_emdash/admin
   and finish the setup wizard with a passkey. The first person to finish
   setup becomes the admin, so do this straight after the deploy. Passkeys
   are tied to the hostname, so set it up on adamslaker.dev itself.
4. **Optional secret.** `npx wrangler secret put EMDASH_ENCRYPTION_KEY`
   (generate the value with `npx emdash secrets generate`). Only needed for
   plugin secret settings or SMTP email.
5. **First post.** Write it in the admin. When it's published, put the Blog
   link back in `navigationItems` in `src/data/site-data.ts`.

## Cost

D1, R2 and KV usage for a personal blog fits in Cloudflare's free tiers.
The once-a-minute cron counts toward Worker requests (about 1,440 a day).
Cloudflare suggests the Workers Paid plan ($5 a month) for EmDash; sandboxed
plugins require it.

## Local development

```bash
cp .dev.vars.example .dev.vars
npm run dev
```

Open http://localhost:4321/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin
to skip passkey setup and sign in as a local dev admin. This route only works
on the dev server. Local D1 and R2 data live in `.wrangler/`.
