---
name: seo-audit
description: Audit adamslaker.dev for technical SEO, metadata, content structure and search features, then write one remediation spec per issue into docs/seo/specs/pending/. Use when asked for an SEO review, why the site or blog isn't ranking or showing well in search or link previews, or as the second stage of optimize. It finds and specs issues; implement-specs fixes them.
---

# SEO Audit

Find what limits the site in search and link previews, and turn each issue into a spec another agent can implement.

## Process

1. **Run four audits in parallel**, one subagent each, each writing to `docs/seo/audits/`. Where the `seo-technical-optimization` plugin agents are installed, use them; otherwise brief a general-purpose subagent with the focus below.

   | Focus | Plugin agent | Output |
   |---|---|---|
   | Heading hierarchy, schema markup, internal links | `seo-structure-architect` | `structure_audit.md` |
   | Titles, meta descriptions, Open Graph, canonical URLs, URL structure | `seo-meta-optimizer` | `meta_audit.md` |
   | Keyword targeting and semantic variation for "AI consultant", "agentic engineer" and the blog's topics | `seo-keyword-strategist` | `keyword_audit.md` |
   | Featured snippet and other SERP feature opportunities | `seo-snippet-hunter` | `snippet_audit.md` |

   Each subagent reads `src/` and, where it can, the live pages at https://adamslaker.dev, and cites files and lines. Remind them the home page is prerendered while the blog, `/rss.xml` and sitemap render on the Worker from EmDash, so blog metadata comes from EmDash fields, not `site-data.ts`.
2. **Synthesize** the four into `docs/seo/audits/seo_report.md`: summary, critical issues, high-impact opportunities, quick wins, technical debt. Merge overlaps and rank by impact against effort.
3. **Write specs.** One per issue in `docs/seo/specs/pending/`, in the format in `../implement-specs/references/spec-format.md`. Skip issues an existing spec already covers.
4. **Report** the number of issues, specs created and the count at each priority.

Change no source code here; fixes go through `implement-specs`.
