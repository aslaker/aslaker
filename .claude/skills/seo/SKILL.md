---
name: seo
description: Audit and plan SEO for adamslaker.dev against its own strategy (Madison, Dane County, Milwaukee and national ranking for AI consultant, agentic engineer and fractional CTO; being cited as an expert through the blog), then write one spec per issue into docs/seo/specs/pending/. Use whenever Adam mentions SEO, ranking, Google, AI search or ChatGPT citations, keywords, local search, structured data, sitemaps or link previews, asks what to do next to get found, adds a page or offering, or as the second stage of optimize. It plans and specs; implement-specs changes code after Adam approves.
---

# SEO

Find what keeps adamslaker.dev from being found and cited, and turn each issue into a spec another agent can implement. Read `references/strategy.md` first: it holds the goals, the facts about Adam, the pages and the rules. A finding only matters if it serves that strategy.

## Process

1. **Check the live site.** Run `node .claude/skills/seo/scripts/check-live.mjs`. It tests redirects, sitemaps, per-page tags, JSON-LD and crawler access. The live site can differ from the code (prerendered files are served before the Worker runs), so trust the response over the source.
2. **Measure speed.** `npx -y lighthouse <url> --only-categories=performance --chrome-flags=--headless=new --output=json --output-path=<scratch file>` for `/` and the newest post. Record LCP, TBT and CLS. Field targets are LCP under 2.5s, INP under 200ms, CLS under 0.1.
3. **Read what the script can't judge.** Compare the site with the strategy:
   - Does each search cluster have one page that owns it, with those words in the title, H1 and body?
   - Do the facts in `src/data/site-data.ts`, the page copy and the JSON-LD match the entity table?
   - For each published post, apply the "Being cited" list.
   - Is anything new in `src/` (page, offering, project) missing from titles, sitemap or schema?
   Home content lives in `src/data/site-data.ts`; blog content and excerpts live in EmDash, so some fixes are edits Adam makes in the admin, not code.
4. **Update `docs/seo/plan.md`**: current state, what changed since last time, the phased work, the content ideas, and the steps only Adam can do (off-site links, dashboard settings, writing).
5. **Write specs.** One per issue in `docs/seo/specs/pending/`, in the format in `../implement-specs/references/spec-format.md`. Skip issues an open spec already covers. Put a command or a `check-live.mjs` line in each Verification section.
6. **Report and stop.** List the specs by priority and the open questions. Adam approves before anything is implemented; change no source code here.

## Checking outside facts

Search engine guidance changes often and much SEO writing is stale or invented. Before a spec relies on a rule, confirm it on the search engine's own documentation. Say plainly when a choice is judgment rather than documented, and when there is no data (there is no keyword volume or ranking data for this site).
