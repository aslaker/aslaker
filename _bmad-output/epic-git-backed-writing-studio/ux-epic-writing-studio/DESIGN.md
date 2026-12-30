---
name: Writing Studio
description: Dev-only, git-backed writing tool for adamslaker.dev. Dark, quiet and focused on the text, with the site's lime accent used sparingly.
status: draft
updated: "2026-12-28"
sources:
  - src/styles/global.css
  - tailwind.config.mjs
  - src/pages/blog/[slug].astro
colors:
  surface-base: '#09090b'      # zinc-950, page background (same as the blog)
  surface-panel: '#18181b'     # zinc-900, panes, drawers, cards
  surface-raised: '#27272a'    # zinc-800, popovers, hovered rows, inputs
  line: '#27272a'              # zinc-800, borders and dividers
  line-strong: '#3f3f46'       # zinc-700, focused input border, active row
  text-strong: '#f4f4f5'       # zinc-100
  text-body: '#d4d4d8'         # zinc-300
  text-muted: '#a1a1aa'        # zinc-400
  text-subtle: '#71717a'       # zinc-500, timestamps, hints (large text or icons only)
  accent: '#a3e635'            # lime-400, primary action, current step, "you"
  accent-strong: '#84cc16'     # lime-500, primary action hover
  accent-ink: '#1a2e05'        # lime-950, text on accent fills
  secondary: '#34d399'         # emerald-400, success, pushed, merged
  warning: '#fbbf24'           # amber-400, saved locally but not pushed, push failed
  danger: '#f87171'            # red-400, can't save, errors
  diff-add-bg: '#052e16'       # green-950
  diff-add-text: '#86efac'     # green-300
  diff-del-bg: '#450a0a'       # red-950
  diff-del-text: '#fca5a5'     # red-300
  author-human: '#a3e635'      # lime-400, Adam
  author-drafter: '#38bdf8'    # sky-400
  author-clio: '#a78bfa'       # violet-400
  author-editor: '#2dd4bf'     # teal-400
  author-skeptic: '#fb923c'    # orange-400
  author-outside-agent: '#f472b6' # pink-400, Duet or any other outside agent (name comes from Studio-Agent)
  author-unlabeled: '#a1a1aa'  # zinc-400, commit with no studio trailers
typography:
  display: { fontFamily: 'Space Grotesk', fontSize: 20px, fontWeight: 600, lineHeight: 1.3 }
  heading: { fontFamily: 'Space Grotesk', fontSize: 15px, fontWeight: 600, lineHeight: 1.4 }
  ui: { fontFamily: 'Inter', fontSize: 14px, fontWeight: 400, lineHeight: 1.5 }
  ui-small: { fontFamily: 'Inter', fontSize: 12px, fontWeight: 500, lineHeight: 1.4 }
  prose: { fontFamily: 'Inter', fontSize: 17px, fontWeight: 400, lineHeight: 1.7 }
  prose-h2: { fontFamily: 'Space Grotesk', fontSize: 26px, fontWeight: 600, lineHeight: 1.3 }
  prose-h3: { fontFamily: 'Space Grotesk', fontSize: 20px, fontWeight: 600, lineHeight: 1.35 }
  mono: { fontFamily: 'JetBrains Mono', fontSize: 13px, fontWeight: 400, lineHeight: 1.5 }
rounded:
  sm: 4px
  md: 6px
  lg: 10px
  full: 9999px
spacing:
  '1': 4px
  '2': 8px
  '3': 12px
  '4': 16px
  '6': 24px
  '8': 32px
  topbar-height: 52px
  prose-measure: 68ch
  rail-width: 380px
  drawer-width: 520px
components:
  button-primary: { background: '{colors.accent}', text: '{colors.accent-ink}', hover: '{colors.accent-strong}', radius: '{rounded.md}' }
  button-secondary: { background: '{colors.surface-raised}', text: '{colors.text-strong}', border: '{colors.line-strong}', radius: '{rounded.md}' }
  save-badge-ok: { dot: '{colors.secondary}', text: '{colors.text-body}', background: '{colors.surface-panel}', font: '{typography.mono}' }
  save-badge-pending: { dot: '{colors.warning}', text: '{colors.text-body}', background: '{colors.surface-panel}', font: '{typography.mono}' }
  save-badge-blocked: { dot: '{colors.danger}', text: '{colors.text-strong}', background: '{colors.surface-panel}', font: '{typography.mono}' }
  stepper-current: { background: '{colors.surface-raised}', text: '{colors.text-strong}', marker: '{colors.accent}' }
  stepper-done: { text: '{colors.text-body}', marker: '{colors.secondary}' }
  stepper-future: { text: '{colors.text-muted}' }
  author-chip: { radius: '{rounded.full}', font: '{typography.ui-small}' }
  suggestion-card: { background: '{colors.surface-panel}', border: '{colors.line-strong}', radius: '{rounded.lg}' }
  agent-setting: { text: '{colors.text-muted}', font: '{typography.mono}', fontSize: 12px }
  list-preview: { background: '{colors.surface-panel}', border: '{colors.line}', radius: '{rounded.lg}' }
  tag-pill: { background: '{colors.surface-raised}', text: '{colors.text-body}', radius: '{rounded.full}' }
  tag-pill-new: { border: '{colors.warning}', text: '{colors.warning}', radius: '{rounded.full}' }
---

# Writing Studio: design tokens

This is a local system, because the site has no shared `DESIGN.md`. The tokens come from `src/styles/global.css` and `tailwind.config.mjs`. If they conflict with the site files, the site files win.

## Brand & Style

The studio is a quiet workroom, not a dashboard. The post text is the main thing on screen. Chrome stays dark and flat. The site's lime color marks only three things: Adam, the current step and the one primary action on a screen. Agents get their own muted hues so that every reply, commit and suggestion shows at a glance who wrote it.

## Colors

- `{colors.surface-base}` is the same zinc-950 as the blog, so the editor reads like the published page.
- `{colors.accent}` is for the primary action, the current step and human authorship only. Don't use it as a general highlight.
- Author colors appear on chips, history rows and suggestion cards. They always sit next to the author's name and are never the only signal.
- Status colors only appear in the save badge, history push markers and preflight results: `{colors.secondary}` for pushed or merged, `{colors.warning}` for saved but not pushed, `{colors.danger}` for blocked.
- Dark mode only. Light mode is deferred.

## Typography

Inter for the UI and the prose, matching the blog's `font-sans` [ASSUMPTION: the studio uses Inter where the site lets visitors choose a font]. Space Grotesk for headings, in both the UI and the prose. JetBrains Mono for branch names, SHAs, slugs, Markdown source and diffs. The prose is set at `{typography.prose}` and capped at `{spacing.prose-measure}`.

## Layout & Spacing

Desktop only, at a minimum of 1024px wide. The layout is a fixed top bar (`{spacing.topbar-height}`), the main pane, and a right rail (`{spacing.rail-width}`) that collapses to a 52px icon strip. Below about 1330px, only the current step keeps its name in the stepper, and Sync and History show icons only. Drawers such as History open over the rail at `{spacing.drawer-width}`. Spacing follows a 4px base scale.

## Elevation & Depth

Flat. Layers are told apart by surface tone (`base` → `panel` → `raised`), with a border on `{colors.line}`. Only popovers and drawers get a shadow. The site's lime glow (`shadow-glow-lime`) is used in one place: the Publish button once the preflight passes.

## Shapes

`{rounded.md}` for controls, `{rounded.lg}` for cards and drawers, `{rounded.full}` for chips, pills and the badge dot.

## Components

- **Save badge:** a mono pill in the top bar, with a status dot followed by text. See `save-badge-*`.
- **Stepper:** six numbered steps in the top bar. A done step shows an emerald check, the current step has a lime marker, and future steps are muted.
- **Author chip:** a colored dot plus a name ("You", "Drafter", "Clio", "Editor", "Skeptic", "Duet", "Outside studio").
- **Suggestion card:** sits in the margin next to the selected text. It shows the author chip, the proposed text as an inline diff, and Accept, Edit and Dismiss buttons.
- **Agent setting:** `provider/model · effort` in small muted mono, next to the author chip in the rail, on replies and on suggestions. It never takes the agent's color.
- **Blog list preview:** a card under the excerpt field with the reading time, title and excerpt in the blog list's type, cut off after 2 lines.
- **Tag pill:** a tag from the list is solid. A tag not on the list has a dashed amber border and the label "new".

## Do's and Don'ts

- Do always pair a color with a word or icon.
- Do keep one primary button on each screen.
- Don't use lime for agents, warnings or decoration.
- Don't animate the editor text. Streaming replies appear token by token with no other motion, and everything respects `prefers-reduced-motion`.
