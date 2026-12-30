# Brainstorm brief: how Adam edits adamslaker.dev content against production

Written 2026-12-26 from a long build thread, so the brainstorm can start clean.

## The goal
Adam wants to read and edit his production blog content from his laptop, mainly through the local Writing Studio (`plugins/writing-studio/`, dev-only, runs inside the local EmDash admin). The local database should only be for testing large or structural changes that aren't ready for production. He tried two approaches and neither did what he expected.

## What's been tried or built
- **dev:prod (PR #86, open draft):** `npm run dev:prod` runs the local dev server on the production D1 and R2 through Cloudflare remote bindings. Blocked: production users and passkeys are tied to `adamslaker.dev`, so nobody can sign in on `localhost`. Dev bypass is blocked on purpose. Host-swapping an invite link to register a localhost passkey is fragile; Adam rejected it as a workaround, and one attempt made an extra Admin user he had to disable.
- **Studio production target (PR #90, open draft):** the Writing Studio defaults to production through the REST API and MCP with `EMDASH_URL` + `EMDASH_TOKEN`; `npm run dev:local` points it at local with `EMDASH_LOCAL_TOKEN`. It shows the target, and its Drafts tab lists production drafts. But the stock local admin (Posts list, editor) still shows only local data, which surprised Adam: he expected to see his one published and one draft post there.
- **Part B (not built, in `_bmad-output/deferred-work.md`):** the studio lists, opens and edits production posts live, saving as draft revisions. His decisions: never publish from the studio, a panel session per post, refuse posts whose body doesn't round-trip Markdown and Portable Text without loss, read live and never copy.

## Facts established (checked in EmDash 1.7.1's code)
- The stock admin hard-codes `API_BASE = "/_emdash/api"` (in `@emdash-cms/admin`), so it only talks to the server that served it. A "local admin as a portal to production" needs a dev-only reverse proxy:
  - auth stays local, content routes go to production with a bearer token
  - caveats: about 20 route groups, a mix of local settings and production content, session-only routes, token scopes, co-editing WebSockets and edit locks, previews rendering local data, and EmDash versions having to match
- Passkey `rpId` comes from `siteUrl`. `allowedOrigins` allows subdomains of `siteUrl` (for example `https://local.adamslaker.dev` with `rpId adamslaker.dev`), so his real passkey could work on a local HTTPS subdomain. But `siteUrl` also drives redirects and links.
- Magic-link sign-in exists, and under dev:prod its link would point at localhost, but it needs an email provider, which the site doesn't have.
- EmDash users can't be deleted in 1.7.1, only disabled. The "last admin" check counts only enabled admins.
- Other ways in: EmDash's MCP server (`/_emdash/api/mcp`, OAuth or a token), the `emdash` CLI (`login`, `content`, `schema`), and the real admin at adamslaker.dev, where his passkey works.

## Constraints
- Agents never run `npm run dev:prod`, create production tokens or write production content.
- The repo is public: no secrets in git. `.dev.vars` is gitignored.
- No new Worker secrets or bindings without good reason.

## What to brainstorm
Widen the options for "edit production content locally", including ones not listed above. Then help Adam pick a direction: part B, the proxy portal, the subdomain passkey, magic link with an email provider, Claude Code plus MCP, the real admin only, or something else. Also decide what that means for PRs #86 and #90.
