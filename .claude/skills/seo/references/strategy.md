# SEO strategy for adamslaker.dev

What the site is trying to rank for and the rules for getting there. Every audit and spec is judged against this file. Change it when Adam's goals or offerings change.

Contents: Goals, Entity facts, Search targets, Pages, Local targeting, Being cited, Structured data, What not to do.

## Goals

1. Adam is cited as an expert, mainly through the blog, by search engines and AI assistants.
2. Rank as well as possible for the services below: best in Madison, Dane County and the Milwaukee area, then remote and national.
3. Inbound leads are welcome but are not the measure right now.

Analytics, rank tracking and Search Console setup are out of scope until Adam asks.

## Entity facts

Use these everywhere, spelled the same way. Do not add a fact that isn't here without asking.

| Fact | Value |
|---|---|
| Name | Adam Slaker |
| Roles | AI Consultant, Agentic Engineer, Fractional CTO |
| Location | Madison, Wisconsin (city only, never a street address) |
| Serves | Madison, Dane County, the Milwaukee area; remote across the US |
| Business | LocalTech Labs (https://localtechlabs.io); work is billed through it |
| Profiles | https://github.com/aslaker, https://linkedin.com/in/adam-slaker |
| Email | hello@adamslaker.dev |

No employer appears anywhere. Experience and credentials come only from Adam's own companies and projects:

| Project | Relationship |
|---|---|
| Aperant, Tasterra | co-founder |
| Spanreedr | LocalTech Labs product |
| Ephemeris | personal pet project |

10+ years in software. Clients: early stage founders, small engineering teams, and leaders at large companies struggling to start with AI. Remote first; in person around the Midwest, farther only occasionally. Engagement length is the client's choice; the weekly shape is agreed in conversation. Page copy lives in `src/data/pages.ts`.

LocalTech Labs markets websites and AI voice agents to home services companies. This site is Adam's personal expertise. Link the two, but don't copy its keywords here or the two sites compete.

## Search targets

No search volume data backs these; they come from Adam's offerings. Revisit if Search Console is ever connected.

| Cluster | Phrases | Page |
|---|---|---|
| Name | Adam Slaker | `/`, `/about` |
| Consulting, local | AI consultant Madison, AI consulting Dane County, AI consultant Milwaukee | `/consulting` |
| Fractional CTO | fractional CTO Madison, fractional CTO Milwaukee, fractional CTO for startups, AI fractional CTO | `/consulting` |
| Agentic engineering | agentic engineer, agentic engineering, AI coding agent workflow | `/`, blog |
| Speaking | AI speaker Madison, Claude Code talk | `/consulting` |
| Expertise | multi-agent orchestration, Claude Code skills, spec-driven development, what engineers should learn with AI | blog |

One page owns each cluster. Two pages chasing the same phrase split the signal.

## Pages

| URL | Job | State in December 2026 |
|---|---|---|
| `/` | Who Adam is, links to everything | exists |
| `/about` | Bio, experience, profiles; the author page every post links to | exists |
| `/consulting` | Services, how engagements work, areas served | exists |
| `/blog`, `/blog/<slug>` | Expertise and citations | exists |
| `/projects/<slug>` | Case study | only once there are 300+ words of real detail |

## Local targeting

- Say "Madison, Wisconsin" in visible text on `/`, `/about` and `/consulting`. Name Dane County and Milwaukee on `/consulting`.
- One `/consulting` page covers all areas. Near-identical pages per city are doorway pages, which Google's spam policy penalizes. (The monorepo's `/ai-receptionist-madison` approach is not copied for this reason.)
- No Google Business Profile for Adam personally. If one is wanted it belongs to LocalTech Labs.
- Local ranking also depends on things off the site: links from Madison and Wisconsin organizations, meetup talks, the LocalTech Labs site linking here.

Seen in local results (December 2026): WiscAI, Digital Hellos, Madison Data Advisory (Madison area); Fresh Coast AI, Wipfli (Milwaukee).

## Being cited

Google says optimizing for its AI features is ordinary SEO: indexable pages and content that is not a commodity. So the lever is what gets written.

- Write from first-hand experience with specifics: what was built, what broke, numbers Adam actually measured. Never invent a statistic.
- Answer the post's main question in the first two or three sentences.
- Use descriptive H2s; a question works when readers ask it that way.
- Show author name (linked to `/about`), publish date and update date on every post.
- Link to primary sources for outside claims.
- Each post gets a hand-written excerpt of 120-160 characters; it becomes the meta description.
- Link every post to at least one related post and to `/consulting` or `/about` where it fits.
- Publish steadily (one post every two to four weeks beats bursts). `digital-garden/` holds the ideas.

## Structured data

JSON-LD, one `@graph` per page, linked by `@id`:

- `https://adamslaker.dev/#person`: `Person` with `jobTitle`, `knowsAbout`, `sameAs`, `address` (locality and region only), `worksFor`
- `https://localtechlabs.io/#organization`: `Organization` (name and url)
- `https://adamslaker.dev/#website`: `WebSite`
- `/about`: `ProfilePage` whose `mainEntity` is the person
- `/consulting`: one `Service` per offering with `provider` and `areaServed`
- Posts: `BlogPosting` (headline, description, image, datePublished, dateModified, author by `@id` with name and url) and `BreadcrumbList`

Mark up only what the page visibly says.

## What not to do

The consulting monorepo's runbook predates these; don't carry them over.

- `FAQPage` markup for rich results: Google stopped showing them in 2026.
- `speakable`, `HowTo`, or any "AI schema": no benefit here.
- Treating `llms.txt` as a ranking factor: Google does not use it. It is cheap, so keep one, at low priority.
- Keyword stuffing, per-city pages, paid or manufactured mentions.
- Blocking AI crawlers: being cited is the goal.
- Trusting a Lighthouse SEO score of 100. It scored 100 while the sitemap omitted every post.

Search guidance changes. Before specifying anything that depends on it, check https://developers.google.com/search/docs/fundamentals/ai-optimization-guide and the structured data docs.
