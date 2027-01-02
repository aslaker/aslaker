---
name: Writing Studio (git-backed)
status: draft
updated: "2026-12-29"
sources:
  - mockups/Main.dc.html
  - mockups/BadgeStates.dc.html
  - ux-epic-writing-studio.md
  - DESIGN.md
  - ../../brainstorm-edit-production-content-locally/brainstorm-edit-production-content-locally.md
  - ../../epic-writing-studio/epic-writing-studio.md
  - ../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - ../prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md
---

# Writing Studio: experience spec

This spec and `DESIGN.md` win over any mockup or Claude Design export where they disagree.

## Foundation

- The studio is a dev-only page served by `astro dev`, used by one person (Adam) on a desktop browser at least 1024px wide.
- It reads and writes `posts/<slug>/` in the current git worktree.
- Each agent runs on the provider, model and effort in its [settings](#agent-settings). Claude agents run through the Agent SDK on the local Claude Code login. Codex agents run on the local Codex login, on macOS only, once the [secrets check](#risk-codex-and-local-secrets) passes.
- A save is a commit. A step change or Sync is a push, except Finish → Publish, which only commits. A save on a branch with no open PR (the first save, or the first save after a PR merged) also pushes once and opens a draft PR.
- The studio can save only the post that matches the current `blog/<slug>` branch. Every other post is read-only.

## Information Architecture

| Surface | Reached from | Purpose |
|---|---|---|
| Post list | `/studio` (dev only) | Every folder in `posts/` with its stage and step. The post for this worktree is pinned at the top |
| Post workspace | A post list row, or opened directly when the branch is `blog/<slug>` | The step flow for one post: stepper, main pane, agent rail |
| Save badge popover | Save badge (top bar, every surface) | Branch, PR, unpushed commits, Sync, and the reason when saving is blocked |
| History drawer | "History" in the top bar, or `H` | The post's commits with labels, a diff and Restore |
| Selection toolbar | Selecting text in the editor (Revise step) | Ask the Editor, the Skeptic or the Drafter about the selection |
| Image upload | Finish step hero field, or dropping or pasting an image into the editor | Upload to the R2 `MEDIA` bucket with Adam's Wrangler login and insert the key |
| Publish confirm | "Publish" in the Publish step | Sets the stage and `publishedAt`, pushes and marks the PR ready |

→ Mockups, approved by Adam on 2026-12-28: [interactive prototype](https://claude.ai/artifact/BUt45PHPrAFyfBRL62mPMw) (private to Adam's account) and its source files in [mockups/](mockups/). The source files need Claude Design's runtime, so open the prototype to click through it.

| Screen | Source file |
|---|---|
| Whole app; opens on the post list | [Main.dc.html](mockups/Main.dc.html) |
| Every save badge state | [BadgeStates.dc.html](mockups/BadgeStates.dc.html) |
| The app opened at one step | [Draft](mockups/Draft.dc.html), [Revise](mockups/Revise.dc.html), [History](mockups/History.dc.html), [Finish](mockups/Finish.dc.html), [Publish](mockups/Publish.dc.html) |
| Revise at 1024px wide | [ReviseNarrow.dc.html](mockups/ReviseNarrow.dc.html) |
| Canvas layout | [canvas.json](mockups/canvas.json) |

- Seed and Shape aren't in the prototype. This spec alone defines them.
- The prototype's post text, title, hero image and model names are sample content, not requirements. Its floating "Prototype" bar isn't part of the studio.

## Key Flows

### Step flow

| Step | Adam | Agents | A save writes | Stage after |
|---|---|---|---|---|
| 1. Seed | Reviews and extends the seed | None | `seed.md`, `notes.md` | seed → growing |
| 2. Shape | Accepts or edits the title, point and audience | Clio (titles), the Skeptic (point, audience) | `post.md` front matter | ready |
| 3. Draft | Steers with messages | The Drafter writes `post.md`. Clio, the Editor and the Skeptic comment in parallel | One agent commit per Drafter round | draft |
| 4. Revise | Edits in the rich editor | Only when Adam asks, on the selected text | Human commits, plus an agent commit for each accepted card | draft |
| 5. Finish | Title, description, excerpt, tags, hero, alt text, preview, preflight | Clio (description, excerpt and title options) when asked | Front matter, R2 upload | draft |
| 6. Publish | Publishes | None | `stage: published`, `publishedAt` | published |

Rules:
- The current step is the `Studio-Step` trailer of the post's latest studio commit.
- A post with no studio commits enters at the step its stage points to: seed or growing → Seed, ready → Draft, draft → Revise, published → Revise (an edit to a published post).
- A step change happens only when Adam clicks "Move to <step> →". The studio commits any pending edits, then pushes. The one exception is Finish → Publish: it commits the Finish fields, and the push waits for the Publish button.
- A step change with nothing to save makes no commit. The new step is kept locally in this worktree and goes into the `Studio-Step` trailer of the next save.
- Every save on a branch with no open PR pushes once and opens the draft PR: the first save, and the first save after a PR merged. Every other save only commits.
- Adam can click any earlier step in the stepper to go back. That is also a step change and pushes.
- Moving forward is gated:
  - Seed → Shape: the seed is not empty.
  - Shape → Draft: title, point and audience are all filled.
  - Draft → Revise: `post.md` has a draft and no reply is streaming.
  - Revise → Finish: `post.md` has text.
  - Finish → Publish: the preflight has no failures and no upload is running.
- Clicking a future step shows its gate as a tooltip.

### Flow A: Adam picks up a seed Duet planted

1. In a Duet conversation, Adam says "plant this". `blog-router` writes `posts/agent-hoarding/seed.md` with `stage: seed`, commits with `Studio-Author: agent` and `Studio-Agent: duet`, and auto-merges.
2. Adam runs `/start-writing agent-hoarding`. It offers a slug based on the seed and locks it, then creates `blog/agent-hoarding` and opens the studio.
3. The post list pins "This worktree: agent-hoarding" and opens it at the Seed step. The provenance line reads "Planted by Duet · 2 days ago".
4. Adam adds two notes and presses ⌘S. This is the first save, so it pushes once and opens the draft PR. The badge goes from "no PR yet" to `draft PR #97 · up to date`.
5. He clicks "Move to Shape →". The studio pushes, and Clio and the Skeptic open with proposals.
6. He edits the point, accepts the title and clicks "Move to Draft →". The Drafter writes v1 while the panel comments. This is the high point of the flow: a full draft in his voice.
7. He steers twice ("tighten the intro", "Skeptic is right, cut section 3"). Each Drafter round is one commit.
8. In Revise he rewrites most of the intro himself, selects one paragraph and asks the Skeptic about it. He accepts the suggestion card with his own edits, which makes two commits.
9. In Finish he checks the title, writes the description, asks Clio for an excerpt, picks tags, uploads a hero, writes the alt text and runs the preflight. "Move to Publish →" saves these fields as one commit, without a push.
10. In Publish he confirms. The studio sets the stage, pushes and marks PR #97 ready. Auto-merge merges it once checks pass, and Cloudflare deploys.

Failure branches:
- Push fails (offline, no git credentials): the commit stays local and the badge turns amber with "Saved locally · push failed" and Retry. Offline shows the reason "Offline · saved locally". The step change still completes.
- `gh` is not logged in: commits still work. The PR doesn't open, and the badge says "PR not opened: gh isn't logged in. Run `gh auth login`" with Retry.
- An agent's settings are wrong: that agent's turn shows the error and nothing is sent for it. See [Agent settings](#agent-settings).
- An agent fails: its turn shows the error and the other replies stay. No commit is made for a failed Drafter round.
- Adam stops the Drafter: what streamed is shown but not written. "Keep this partial draft" makes it one agent commit marked stopped.

### Flow B: Duet hands over a full draft

1. `blog-router` writes `posts/<slug>/post.md` with `stage: draft` and the trailers, on a draft PR.
2. Adam runs `/start-writing <slug>`. The studio opens the post at Revise, and History shows the Duet commit labeled "Duet". His edits after it are the learning signal.

### Flow C: Adam opens a post that isn't this worktree's

1. On `blog/agent-hoarding`, he clicks "attention-is-the-currency-now" in the list.
2. The workspace opens read-only. The editor can't be edited, agent actions are disabled and History works.
3. The badge reads "Read-only · this worktree is for agent-hoarding". Its popover has a copy button for `/start-writing attention-is-the-currency-now`.

### Flow D: The PR merged before the post was final

1. Adam marked the draft PR ready to get the hidden `draft` post onto main, and it merged.
2. The badge reads "PR #97 merged · the next save opens a new draft PR".
3. The next save pushes and opens a new draft PR from the same branch. There is no rebase: blog PRs merge with merge commits, so the branch's earlier commits are already on main and the new PR shows only the new commits.

## Component Patterns

| Component | Use | Behavior rules |
|---|---|---|
| Top bar | Every surface | Left to right: "Writing Studio" (goes to the post list), post title, stepper, the save badge, Sync, History. The badge is always visible and never truncates the branch name. Long titles truncate first |
| Save badge | Top bar | One line: a status dot, then text such as `blog/agent-hoarding · draft PR #97 · 2 unpushed`. It refreshes when the window regains focus and after every save or push. Clicking it opens the popover. States are in [Save badge states](#save-badge-states) |
| Badge popover | Save badge | Shows the branch, a PR link and its state, the last push time, the unpushed commit count, and Sync. When saving is blocked it shows the reason, a fix command with a copy button, and Retry |
| Stepper | Top bar | Six steps. A done step shows a check, the current step is marked, and a future step shows its gate on hover. Clicking an earlier step goes back and pushes |
| Step footer | Bottom of the main pane | The forward button ("Move to Shape →"), with its gate shown inline when it's disabled. Shows the push it will make: "Pushes 3 commits to PR #97". In Finish it reads "Saves these fields as 1 commit", because that move doesn't push. With nothing to save, it never promises a commit: it shows only the push, if there are unpushed commits, and "The step is kept until your next save" |
| Rich editor | Draft (editable between rounds), Revise, Seed | A Markdown-native WYSIWYG editor. The toolbar has H2, H3, bold, italic, link, quote, list, code and image. "Source" switches to raw Markdown in mono. Opening and saving a file without changes produces no diff. Front matter is never shown in the editor; it lives in structured fields. The status line shows the word count and reading time |
| Save | Any editable surface | ⌘S or the Save button commits the post folder as human. Unsaved edits show "Unsaved" in the badge. Edits are also buffered to `.studio/` every 5 seconds so a crash loses nothing. After 2 minutes with no typing, unsaved edits are committed as human, without a push. Leaving with unsaved edits asks first |
| Human-first gate | Any agent action | If there are unsaved edits, the studio commits them as human first and posts a line in the thread: "Saved your edits first (a1b2c3d)" |
| Agent rail | Shape, Draft, and Revise when Adam opens it | The agent roster as author chips, each with its setting (see [Agent settings](#agent-settings)). Below it is the thread, with streaming replies and a Stop button. Each reply shows the setting it ran on. The composer has addressee chips (All panel, Drafter, Clio, Editor, Skeptic) and the [send notice](#send-notice) beside Send. In Finish, the preflight takes the rail's place |
| Version strip | Draft | Each Drafter commit is a chip (v1, v2, …) with its one-line summary. Clicking one previews it. "Restore" makes a new human commit |
| Selection toolbar | Revise | Appears over selected text: "Ask Editor", "Ask Skeptic", "Rewrite with Drafter". Each button's tooltip shows that agent's setting and the company the post goes to. The reply comes back as a suggestion card. The rail stays collapsed in Revise unless Adam opens it |
| Suggestion card | Revise | Sits in the margin next to its text. Shows the author chip, the change as a diff, a reason, and the setting it ran on. **Accept** applies it as one agent commit. **Edit** opens the text: saving applies the agent's version, then Adam's edit as two commits. **Dismiss** removes it and commits nothing. Cards whose text has changed underneath are marked "Text changed" and can only be dismissed |
| Proposal card | Shape | Carried over: title, point and audience fields. A field an agent just changed is marked "updated" and a field Adam typed is marked "edited by you". It previews the front matter it will write |
| Title field | Finish | An editable title with "Suggest with Clio", which offers title options as a field suggestion. It isn't in the prototype, which shows the title as plain text. It follows the description field's layout [ASSUMPTION] |
| Description field | Finish | One or two sentences for search and the share card. A character count warns over 160. "Suggest with Clio" opens a field suggestion |
| Excerpt field | Finish | See [Excerpt](#excerpt) |
| Field suggestion | Finish | Clio's suggestion, shown below the field with the author chip and the setting it ran on. **Accept** fills the field, and the text is saved with the rest of Finish. **Dismiss** removes it. The "Suggest with Clio" tooltip shows the setting and the company the post goes to |
| Tags field | Finish | A combobox over `src/data/tags.json`. Typing filters by prefix and then by substring. Enter or click adds a tag, and Backspace on an empty input removes the last one. A term not on the list can be added as a "new" pill, and the preflight warns about it (see [Tags](#tags)) |
| Hero field | Finish | A drop zone that also has a file picker. After upload it shows previews at 1200×630, as the card (640×336) and as the share image. The alt text field sits below with a "Decorative (no alt text)" checkbox. Replace and Remove buttons |
| Inline image | Revise editor | Dropping or pasting an image uploads it and inserts a placeholder that becomes `![](key)` when the upload finishes. Focus moves to an alt text prompt |
| Preflight | Finish | A checklist. Each row shows pass, warn or fail with a short reason. Only a fail blocks Publish. The rows are in [Preflight rows](#preflight-rows) |
| Publish progress | Publish | Replaces the Publish button once clicked: Commit, Push, Mark ready, Waiting for checks, Merged. Each row is pending, running, done or failed. A failed row gives the reason and Retry. While it waits for checks, it says "You can leave this page. Auto-merge finishes on GitHub." |
| History drawer | Any step | Covered in [History](#history) |
| Post list row | Post list | Title (or the seed sentence in italics if untitled), slug in mono, stage badge, current step, source chip (Duet, Studio, Outside studio), last updated. The row for this worktree's post says "Open". Other rows say "Read-only" and offer a copy button for `/start-writing <slug>` |

### Save badge states

| State | Dot | Text |
|---|---|---|
| No PR yet | warning | `blog/<slug> · no PR yet · opens on first save` |
| Clean | secondary | `blog/<slug> · draft PR #97 · up to date` |
| Unpushed | warning | `blog/<slug> · draft PR #97 · 3 unpushed`. After Publish, while the ready PR goes back to draft: `blog/<slug> · PR #97 ready · 3 unpushed`, with the PR error and Retry if that fails |
| Unsaved | warning | `blog/<slug> · unsaved changes` |
| Pushing | spinner | `blog/<slug> · pushing…` |
| Push failed | warning | `Saved locally · push failed` + Retry. Offline shows the reason `Offline · saved locally` |
| PR not opened | warning | `Saved locally · PR not opened (gh isn't logged in)` + Retry |
| PR ready | secondary | `blog/<slug> · PR #97 ready · auto-merge on` |
| PR merged | secondary | `PR #97 merged · next save opens a new draft PR` |
| Read-only, wrong post | danger | `Read-only · this worktree is for <other-slug>` |
| Read-only, not a blog branch | danger | `Read-only · on <branch>, not blog/<slug>` |
| Blocked by git state | danger | `Can't save · rebase in progress` (or merge conflict, or detached HEAD) |
| Git unavailable | danger | `Can't save · not a git worktree` |

### History

- The drawer lists commits that touch `posts/<slug>/`, newest first.
- Each row shows the author chip (from `Studio-Author` and `Studio-Agent`; commits with no trailers show "Outside studio · <git author>"), the step chip, a one-line summary, the relative time, the short SHA, and a pushed or unpushed marker.
- A human commit that directly follows an agent commit carries a small "your edit" marker. This is the learning signal, made visible.
- Filters: All, Agent, Human.
- Selecting a commit shows its diff against its parent. The prose diff highlights changed words, and a toggle switches to the raw Markdown diff in mono. Front matter changes are listed as field rows (`stage: ready → draft`).
- Shift-clicking a second commit compares the two.
- "Restore this version" writes the selected version as a new human commit (message: `Restore <sha>`). History is never rewritten.

### Preflight rows

| Row | Warn | Fail |
|---|---|---|
| Title | – | Empty [ASSUMPTION] |
| Description length | Over 160 characters | Empty |
| Excerpt | Empty, or over 160 characters | – |
| Tags | – | No tags |
| Every tag on the list | A tag isn't on the list | – |
| Hero alt text | No hero image | A hero with no alt text that isn't marked decorative |
| No TODOs | – | `TODO` or `[ ]` in `post.md` |
| Links | – | A link doesn't resolve [ASSUMPTION: local check only] |

### Excerpt

- `excerpt` is an optional front matter field in `post.md`, set in Finish under the description.
- "Suggest with Clio" opens a field suggestion, as the description does.
- A blog list preview sits below the field: reading time, title and excerpt, cut off after 2 lines, as on the live blog list. Its caption is "Blog list, cut off after 2 lines".
- If the excerpt is empty, the blog list and the preview use the description. The field says "Empty. The blog list shows the description", and the preflight warns "Empty, uses the description".
- A count shows "N of 160 characters". Over 160, it warns "The blog list may cut it off."
- The excerpt is for the blog list only. The post page's meta description comes from `description`.

### Agent settings

- Each agent has a provider, a model and an effort. The first providers are Claude and Codex.
- Defaults live in `plugins/writing-studio/agents.config.json`, which is committed. Personal overrides live in `.studio/agents.json`, which is gitignored and wins over the defaults.
- The studio reads both files on every turn, so an edit applies to the next turn without a restart.
- There is no settings screen. The setting's tooltip in the rail says "Set in .studio/agents.json".
- A setting always reads `provider/model · effort`, in mono, for example `claude/opus · high`. It shows in the rail roster, on every reply, and on every suggestion card and field suggestion. In the collapsed rail, it is in each agent's tooltip.
- A reply or card keeps the setting it ran on, even after the settings change.
- When an agent's provider changes, that agent starts a new conversation on its next turn. The other agents keep theirs.
- If a setting is wrong (a file that doesn't parse, an unknown provider or model, a missing login), the agent's turn shows the error. The studio never falls back to another provider, model or effort.

### Send notice

- The line by Send names every company the post goes to for the chosen addressee, and the login it uses.
- One company: "Sends this post to Anthropic with your Claude Code login".
- More than one: "Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins".
- It updates when Adam changes the addressee or the settings change. "All panel" counts all four agents.

### Risk: Codex and local secrets

Codex must be proven unable to read `.dev.vars` and other local secrets before it is connected. An agent set to Codex shows an error on its turn until `npm run proof:codex` has passed for the installed Codex version and that agent's model. Codex is macOS-only: on any other OS, an agent set to Codex shows an error on its turn. The PRD and the architecture both carry this risk; see [System impact](ux-epic-writing-studio.md#system-impact-and-deferred).

### Tags

- The controlled list lives in `src/data/tags.json`, outside `posts/`, so the studio can't change it: studio commits touch only `posts/<slug>/`.
- A new term goes on the post as a "new" pill. The preflight warns: "2 tags aren't on the tag list yet. Add them in a normal commit (`finish-writing`) before you publish." This is a warning, not a block. A post with no tags at all is a fail and blocks Publish.
- When the list file is missing, the field still works and shows "No tag list yet: every tag is new".

### Image upload

- The browser sends the file to the studio server, and the browser never holds a credential. There are no R2 keys in `.dev.vars`.
- The server uploads to the `MEDIA` bucket with Adam's Wrangler login and returns the key. The post stores the key, as `heroUrl()` expects.
- Accepted types are JPEG, PNG and WebP, up to 20 MB [ASSUMPTION].
- An image smaller than 2400×1260 or not at 1.91:1 gets a warning with a crop preview. It is not blocked.
- An upload is public by URL as soon as it finishes, before the post publishes. The hero field says so once.

## State Patterns

| State | Surface | Treatment |
|---|---|---|
| Cold load | Post list | 4 skeleton rows. The badge shows "Checking git…" |
| Empty | Post list | "No posts yet. Seeds land here when you or an outside agent plant one in `posts/`." with a link to the outside-agent guide (`posts/README.md`) |
| Bad front matter | Post list row | The row stays in the list with an inline error ("stage: 'drafting' isn't a stage"). Opening it shows the raw file read-only |
| Load error | Post list | An inline error with Retry. The list never shows stale rows as current |
| Read-only | Workspace | The editor can't be edited, agent actions are disabled with a tooltip giving the badge reason, and History still works |
| Agent streaming | Rail, suggestion card | Text streams in. Stop is visible. Moving to another step is disabled until the reply ends or is stopped |
| Bad agent settings | Rail, suggestion card, field suggestion | The error shows on that agent's turn and names the file and the problem, for example "`.studio/agents.json`: unknown provider 'openai' for the Skeptic. Use claude or codex." Nothing is sent for that agent, and the other agents still reply. Retry reads the files again |
| Agent error | Rail | The error shows on that agent's turn. Other replies stay. Retry sends the same message to that agent only |
| Loading or empty | Workspace, History | Skeletons while loading. Draft with no draft: "No draft yet", with a line on asking the Drafter for v1. History with no commits: "No commits touch `posts/<slug>/` on this branch yet." |
| Preflight has a fail | Publish | "Not ready to publish", the failing row, and a "Back to Finish" button |
| Saving blocked | Revise | A line above the editor gives the reason and the fix, ends with "Your edits stay in this tab", and has Retry |
| Offline | Badge | The Push failed badge state with the reason "Offline · saved locally", not a separate state. Saves commit locally. Push and PR actions wait. The studio retries on reconnect and when the window regains focus |
| Upload in progress | Hero field, inline image | A progress bar. Other edits stay possible. Cancel |
| Upload failed | Hero field, inline image | Reason plus Retry: "Image upload isn't set up: run `npx wrangler login`", "Too large (24 MB, limit 20 MB)", "Upload failed: network" |
| Edits on disk | Workspace | If `post.md` changes on disk and the studio has no unsaved edits, it reloads and says "Reloaded: the file changed outside the studio". If the studio does have unsaved edits, it asks: "Keep mine" (commits them over the disk version) or "Load theirs" |
| Published post | Workspace | A banner: "This post is live. Saving changes the live post once the PR merges." Stage stays `published` |

### Keyframes: an agent run in Revise

K0: text selected, toolbar shown → K1: "Ask Skeptic" clicked; any unsaved edits are committed as human and the commit line is shown → K2: the card appears in the margin and streams, with Stop → K3: the card is complete with Accept, Edit and Dismiss → K4: accepted; the agent commit shows in the badge count.

## Voice and Tone

| Do | Don't |
|---|---|
| "Saved as a1b2c3d" | "Your changes have been saved successfully!" |
| "Read-only · this worktree is for agent-hoarding" | "Error: permission denied" |
| "Move to Revise →" | "Next" |
| "Pushes 3 commits to PR #97" | "Syncing your work to the cloud" |
| "Planted by Duet · 2 days ago" | "Imported from external source" |
| "The Drafter is writing v3…" | "AI is thinking…" |

Address Adam as "you". Name agents by role name. Name git objects exactly (branch, SHA, PR number) in mono.

## Accessibility

Working baseline, not a WCAG audit:
- Every action works from the keyboard. Shortcuts:
  - ⌘S: save
  - ⌘⇧S: Sync
  - `H`: History, outside the editor
  - ⌘Enter: send in the composer
  - Esc: closes the drawer or popover and returns focus to its trigger
- Selection toolbar actions are also on ⌘K "Ask about selection".
- Streaming agent replies use `aria-live="polite"`, announced on completion, not per token.
- Badge changes are announced politely. Blocked states are announced assertively.
- Author and status colors always come with a name or an icon.
