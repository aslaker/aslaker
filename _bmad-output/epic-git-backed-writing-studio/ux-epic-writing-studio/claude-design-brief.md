# Claude Design brief: Writing Studio

Paste everything below the line into Claude Design. You can also attach `DESIGN.md` and `EXPERIENCE.md` from this folder. When it's done, save the exports (HTML, plus a screenshot of each screen) into `imports/` next to this file, and Sally will turn them into `mockups/` and check them against the spec.

---

Design an interactive, styled, desktop-only HTML prototype (1440×900, and it must still work at 1024 wide) of **Writing Studio**. It's a local, single-user tool for writing blog posts for adamslaker.dev. Each post is a folder of Markdown in a git repo. Every save is a git commit, and the tool opens and updates a GitHub draft PR for the post. AI agents help at certain steps. This is a quiet workroom, not a SaaS dashboard: the post text is the main thing on screen.

**Look.** Dark only. Background `#09090b`, panels `#18181b`, raised surfaces and inputs `#27272a`, borders `#27272a`/`#3f3f46`. Text `#f4f4f5` for strong, `#d4d4d8` for body, `#a1a1aa` for muted. Use the lime accent `#a3e635` (with text `#1a2e05` on lime fills) only for the one primary action on a screen, the current step, and the human author ("You"). Emerald `#34d399` means pushed, merged or success. Amber `#fbbf24` means saved locally but not pushed. Red `#f87171` means blocked. Fonts: Space Grotesk for headings, Inter for UI and post prose (17px, line height 1.7, max 68ch), JetBrains Mono for branch names, SHAs, slugs, Markdown source and diffs. Radii 6px for controls, 10px for cards, full round for chips. Flat: tell layers apart by tone, and give only popovers and drawers a shadow. No gradients, no emoji, no glassmorphism, no generic AI sparkle icons.

**Authors.** Each author has a colored dot and a name, everywhere: You (lime), Drafter (`#38bdf8`), Clio (`#a78bfa`), Editor (`#2dd4bf`), Skeptic (`#fb923c`), Duet, an outside agent (`#f472b6`), and Outside studio (`#a1a1aa`, a commit with no labels). Never use color alone.

**Top bar, on every screen, 52px.** Left to right:
- "Writing Studio", which goes to the post list
- the post title
- a 6-step stepper: 1 Seed, 2 Shape, 3 Draft, 4 Revise, 5 Finish, 6 Publish. Done steps have an emerald check, the current step has a lime marker, and future steps are dim with their gate shown on hover
- the **save badge**
- a Sync button
- a History button

The save badge is a mono pill with a status dot, for example `● blog/agent-hoarding · draft PR #97 · 3 unpushed`. Clicking it opens a popover with the branch, the PR link and state, the last push time, the unpushed count, and Sync. When saving is blocked, the popover shows the reason, a fix command with a copy button, and Retry.

**Screens to build (make each one reachable by clicking through):**

1. **Post list.** Pinned at the top: "This worktree: agent-hoarding" with an Open button. Below it is a list of every post, with filter pills for each stage (seed, growing, ready, draft, published). Each row shows:
   - the title, or the seed sentence in italics if there's no title yet
   - the slug in mono
   - a stage badge
   - the current step
   - a source chip (Duet, Studio or Outside studio)
   - when it was updated
   - for other posts, "Read-only" and a copy button for `/start-writing <slug>`

   Use these posts: "agent-hoarding" (seed, Duet), "Attention is the currency now" (draft, Revise), "The patterns didn't change. The speed did." (published), "Teaching an agent my voice" (growing), "Static today, editable tomorrow" (ready).

2. **Workspace, Draft step.** The main pane is a preview of `post.md` in the prose style. Above it is a version strip of Drafter commits (v1, v2, v3), each a chip with a one-line summary such as "v3: cut section 3, tighter intro". On the right is a 380px agent rail:
   - a roster of 4 agent chips
   - a thread where the Drafter's reply streams with a Stop button, and Clio, the Editor and the Skeptic each give short critiques
   - a composer with addressee chips (All panel, Drafter, Clio, Editor, Skeptic)
   - beside Send, the line "Sends this post to Anthropic with your Claude Code login"
   - in the thread, a quiet system line: "Saved your edits first (a1b2c3d)"

   Footer: "Move to Revise →" with "Pushes 3 commits to PR #97".

3. **Workspace, Revise step.** The rich Markdown editor fills the main pane, centered at 68ch. The toolbar has H2, H3, B, I, link, quote, list, code and image, plus a "Source" toggle to raw Markdown. The agent rail is collapsed to an icon strip. One paragraph is selected, with a floating toolbar: "Ask Editor", "Ask Skeptic", "Rewrite with Drafter". In the right margin, next to the paragraph, is a **suggestion card** from the Skeptic: an author chip, the proposed change as an inline word diff, a one-line reason, and Accept, Edit and Dismiss buttons. Show a second card marked "Text changed", where only Dismiss works. The status line shows the word count and reading time.

4. **History drawer** (520px, opened over the Revise screen). It's a list of commits, newest first. Each row has an author chip, a step chip, a summary, a relative time, a short SHA, and a pushed or unpushed marker. Human rows that directly follow an agent row get a small "your edit" marker. Filter pills: All, Agent, Human. The selected commit shows a prose diff with changed words highlighted (adds `#86efac` on `#052e16`, deletions `#fca5a5` on `#450a0a`) and a toggle to the raw Markdown diff. Front matter changes show as rows (`stage: ready → draft`). Include a "Restore this version" button. Use about 10 commits mixing Duet, Drafter, You, Skeptic and Outside studio.

5. **Workspace, Finish step.** This is a form in the main pane:
   - Description, with a character count that warns over 160, and a "Suggest with Clio" link
   - **Tags combobox**: pills for chosen tags, and typing shows autocomplete from a fixed list (agents, ai-engineering, writing, consulting, building-in-public, tooling). Show a dashed amber "new" pill for a typed term that isn't on the list
   - **Hero image**: the drop zone in its empty state, then after upload, previews at 1200×630, as a card (640×336) and as a share image, plus an alt text field with a "Decorative (no alt text)" checkbox, and Replace and Remove buttons. Show a progress state and the error "Image upload isn't set up: add the R2 keys to .dev.vars" with Retry
   - **Preflight** checklist on the right, with pass, warn or fail per row: title, description length, tags, every tag on the list (warn), hero alt text, no TODOs, links
   - Footer: "Move to Publish →"

6. **Publish step.** A summary of what will happen: "Sets stage to published and publishedAt to now, pushes 2 commits, marks PR #97 ready. Auto-merge merges it once checks pass, and Cloudflare deploys." The primary Publish button is the only place that gets a soft lime glow. After clicking it, show a step-by-step progress list (Commit, Push, Mark ready, Waiting for checks, Merged), each step pending, running, done or failed with Retry.

**Save badge state sheet.** Build one extra frame that shows every badge state as a stack, for review:
- no PR yet (`opens on first save`)
- up to date
- 3 unpushed
- unsaved changes
- pushing…
- push failed + Retry
- PR not opened (gh isn't logged in) + Retry
- PR ready · auto-merge on
- PR merged · next save opens a new draft PR
- read-only, this worktree is for another post
- read-only, on main
- can't save, rebase in progress

**Prototype controls.** Add a small floating state switcher to flip each screen between its populated, empty, loading and error states, and a switch for read-only mode, where the editor can't be edited, agent actions are disabled with a tooltip and the badge turns red.

**Copy rules.** Short, plain and exact. Use git names in mono. No exclamation marks, and no "successfully". Examples: "Saved as a1b2c3d", "Planted by Duet · 2 days ago", "The Drafter is writing v3…", "Read-only · this worktree is for agent-hoarding".

**Do not** invent features outside this brief. Don't add settings pages, account menus, collaboration or comments by other people, scheduling, or a light theme.
