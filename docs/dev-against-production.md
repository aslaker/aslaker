# Local dev against the production database (`npm run dev:prod`)

There are two dev scripts:

| Script | Data | Use it for |
|--------|------|------------|
| `npm run dev` | Local D1 and R2 in `.wrangler/state` | Testing, risky changes, migrations, anything you might want to throw away |
| `npm run dev:prod` | The live adamslaker.dev D1 database and R2 bucket | Daily writing and editing, with the Writing Studio |

Both run the same `astro dev`, so the Writing Studio shows under both. `npm run dev:prod` passes extra arguments through, for example `npm run dev:prod -- --port 4400`.

## What is remote

Only two bindings connect to production, through Cloudflare remote bindings:

- `DB`: the EmDash D1 database (posts, drafts, users, settings, garden status)
- `MEDIA`: the R2 media bucket

Everything else stays local: the `SESSION` KV (sign-in sessions), the `EMDASH_ROOMS` Durable Object (co-editing rooms) and the cron trigger.

Every save, publish and delete is real. Reads and writes go over the network, so pages are slower than under `npm run dev`.

One write happens without you doing anything: the first `dev:prod` request registers the dev-only Writing Studio plugin (EmDash's `installUnrecordedConfigPlugins`), which adds a `_plugin_state` row for it to the production D1.

## How it works

`scripts/dev-prod.mjs` runs on every start:

1. It reads `wrangler.jsonc` and writes `.wrangler/dev-prod.wrangler.jsonc` with `"remote": true` on `DB` and `MEDIA` only, plus the vars `EMDASH_DEV_TARGET=prod` and `EMDASH_MIGRATIONS_MODE=check`. The file is generated each time (gitignored, never edited by hand), so it can't drift from `wrangler.jsonc`, which stays the deploy config. It also links `.wrangler/.dev.vars` to your `.dev.vars`, because Wrangler looks for `.dev.vars` next to the config file. Because `.dev.vars` values override config vars, it refuses to start if `.dev.vars` sets `EMDASH_DEV_TARGET` or `EMDASH_MIGRATIONS_MODE`.
2. It runs `wrangler whoami`. If you are not logged in it stops and tells you to run `npx wrangler login`. It never falls back to local data. Remote bindings use your own login; no credentials live in the repo.
3. It runs `emdash migrate --check --from-config --wrangler-config .wrangler/dev-prod.wrangler.jsonc`, a read-only check of the production migration table. If production has pending or unknown migrations, or the check fails, it stops. The check uses `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` if set, and otherwise your `wrangler login` token and (if you have only one) account.
4. It prints a **PRODUCTION DATA** warning and starts `astro dev` with `EMDASH_DEV_TARGET=prod`. `astro.config.mjs` then points the Cloudflare adapter at the generated config.

The code that builds the config and reads the target is in `src/lib/dev-target.ts` (tested in `dev-target.test.ts`). `astro build` refuses to run with `EMDASH_DEV_TARGET=prod` set, so the remote config can't end up in a deploy.

## Guards

- **Migrations are check-only.** EmDash normally migrates the database on the first dev request. If your branch has a newer EmDash with migrations production hasn't run, `dev:prod` won't start (step 3 above). As a second layer the Worker runs EmDash with `EMDASH_MIGRATIONS_MODE=check`, so even then every page would return 503 "Database migrations are required" rather than migrate. Production is migrated only by a deploy. Use `npm run dev` until that deploy lands.
- **Dev bypass is blocked.** `/_emdash/api/setup/dev-bypass` and `/_emdash/api/auth/dev-bypass` return 403. They apply `seed.json` and create the `dev@emdash.local` admin, which must never happen in production. EmDash still prints the dev-bypass link when the server starts; ignore it. Sign in as your local admin (below).
- **The dev scheduler is off.** Under `astro dev` EmDash calls `/_emdash/api/dev/scheduled-tasks` every minute in place of cron. Under `dev:prod` that call is answered without running anything, so the laptop never publishes scheduled posts or runs maintenance on production. Production's own cron does that.
- **A red PRODUCTION DATA label** sits in the bottom-left corner of every page, on the site and in the admin.

The request guards are decided in `prodGuardResponse` (`src/lib/dev-target.ts`), called from `src/middleware.ts`. They only switch on when the Worker has `EMDASH_DEV_TARGET=prod`, which only the generated config sets.

## Undoing mistakes

- **Database:** D1 Time Travel restores the database to any minute in the last 30 days. Find a timestamp before the mistake, then:

  ```bash
  npx wrangler d1 time-travel info adamslaker-dev --timestamp=2026-12-21T10:00:00Z
  npx wrangler d1 time-travel restore adamslaker-dev --timestamp=2026-12-21T10:00:00Z
  ```

  A restore rolls back everything after that point, including changes made on the live site.
- **Media:** R2 deletes have no undo. Deleting media under `dev:prod` deletes it from the live bucket for good.

## One-time setup: a local admin

You can't use dev bypass under `dev:prod`, and your production passkey is bound to adamslaker.dev, so it won't work on localhost. Create a second Admin user whose passkey is bound to `localhost`:

1. In the production admin (adamslaker.dev/_emdash/admin), go to **Users** and invite a new user with the **Admin** role, using an address you own (for example a `+local` alias).
2. Copy the invite link from the Users page and change its host from `https://adamslaker.dev` to `http://localhost:4321`. Keep the path and the `token` query. Open it while `npm run dev:prod` is running.
3. Register a passkey there. The passkey is bound to `localhost`, so this user can only sign in at localhost. Signing in with it on adamslaker.dev fails.

Sign in at `http://localhost:4321/_emdash/admin` with that passkey from then on.

Notes:

- On another port (`-- --port 4400`), use that port in the invite link. EmDash's site URL follows the port, and passkeys are scoped to the host (`localhost`), not the port, so a passkey registered on 4321 should also sign in on 4400. If a browser refuses, register a second passkey on that port from the admin's security settings.
- The local admin is still a real Admin in the production database. If the laptop is lost, disable or delete it from the Users page on adamslaker.dev.
- Admin (not Editor) is needed for the Writing Studio's plugin page.

## Not included

There's no sync or copy job between the databases. A later `npm run db:pull` (export production D1 into local) could give prod-like data with no risk.
