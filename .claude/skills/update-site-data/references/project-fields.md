# Project Fields

The `Project` interface is in `src/types/index.ts`; check it there in case it has changed.

| Field | How to fill it |
|---|---|
| `id` | kebab-case from the title, unique in the array |
| `title` | The public name exactly as Adam gives it. It may differ from the domain or repo name |
| `shortDescription` | One sentence, under about 150 characters |
| `fullDescription` | One to three short paragraphs separated by `\n\n` |
| `logoUrl` | `/projects/<id>/logo.png` unless he gives another |
| `tags` | Reuse tags already in the file where they fit, such as "Open Source", "AI/ML", "B2B SaaS", "Full-Stack", "Developer Tools", "Agentic", "Automation", "Data Viz", "Offline-First" |
| `technologies` | Technologies he names, in the file's existing spelling ("Cloudflare Workers", "Tailwind CSS") |
| `screenshots` | `[]` unless he gives image paths |
| `githubUrl`, `demoUrl` | The URLs he gives, otherwise `null` |
| `phase` | One of the keys of `PROJECT_PHASES` |

## Phase from his words

| He says | Phase |
|---|---|
| idea, just started thinking | `concept` |
| designing, working on the UX | `design` |
| planning the architecture | `architecture` |
| building, in progress | `building` |
| live, launched, deployed | `deployed` |
| live and still improving it | `iterating` |

## Example

"I'm building a CLI called DevDash that shows GitHub, Linear and Slack notifications in one place. Go and bubbletea. Started coding last week."

```typescript
{
	id: "devdash",
	title: "DevDash",
	shortDescription: "A unified terminal dashboard for GitHub, Linear and Slack notifications.",
	fullDescription:
		"DevDash brings GitHub pull requests, Linear issues and Slack notifications into one terminal view, so there's no switching between apps.\n\nBuilt with Go and bubbletea.",
	logoUrl: "/projects/devdash/logo.png",
	tags: ["Developer Tools"],
	technologies: ["Go", "bubbletea"],
	screenshots: [],
	githubUrl: null,
	demoUrl: null,
	phase: "building",
},
```
