---
name: linkedin-post
description: Draft a LinkedIn post in Adam's voice about a change to adamslaker.dev, usually a merged pull request, and save it to linkedin-drafts/ for the feedback loop. Use whenever someone asks for a LinkedIn post, a build-in-public update or a social post about work in this repo, even without the word LinkedIn. Nothing runs it automatically; LinkedIn drafts are only made on their own for new blog posts. For a post that shares a published blog post, use linkedin-blog-post instead.
argument-hint: "[pr-number] [pr-title]"
---

# LinkedIn Post From a PR

Draft a LinkedIn post about a change to Adam's site. Nothing here posts to LinkedIn: Adam edits the draft and posts it himself, then the feedback loop learns from what he changed.

`$ARGUMENTS` is the PR number followed by its title. With no arguments, write about the most recent merged PR or the current diff.

## Process

1. **Load the voice.** Read `.claude/skills/writing-style/VOICE.md` first. It describes how Adam actually writes and wins wherever it disagrees with anything else. Then read `SKILL.md` and `SAMPLES.md` in the same folder. Posts under "Published Posts" in `SAMPLES.md` are Adam's own writing, so weight them above the other samples.
2. **Load what he's taught it.** If `.claude/skills/writing-style/LEARNED.md` exists, apply its high-confidence patterns. They come from his edits to earlier drafts.
3. **Read the change.** Use `gh` and `git` to read the PR (or diff): what problem it solves and what was interesting about building it.
4. **Find the story.** A feature list isn't a post. Pick the one problem, decision or lesson a peer would care about.
5. **Draft it** with the structure below, then run the self-check at the end of `VOICE.md` and fix what it catches.
6. **Save the draft** with the ID `YYYY-MM-DD-<slug>` (today's date) to both places. The second copy is what the learning loop compares his final against.
   - `linkedin-drafts/<DRAFT_ID>.md`
   - `.claude/skills/writing-style/feedback/<DRAFT_ID>/draft.md`
7. **Report** the draft ID and that he can capture his final as described in the draft file.

## Post structure (150-300 words)

1. **Hook** (1-2 sentences): a blunt opener or question that stops the scroll.
2. **Context** (1-2 sentences): what he built or changed.
3. **The interesting part** (2-4 sentences): why it matters or what he learned.
4. **Question** (1 sentence): one genuine question that invites readers to share something real.

Emphasize the "why" behind technical decisions, real challenges and how they were solved, and lessons other builders can use. Avoid pure feature announcements, jargon without explanation, self-congratulation and vague claims. `references/examples.md` has one good and one bad post to calibrate against.

## Draft file format

```markdown
# LinkedIn Post Draft

**PR:** #[PR_NUMBER] - [PR_TITLE]
**Generated:** [YYYY-MM-DD]
**Draft ID:** [DRAFT_ID]

---

[The post]

---

**Suggested hashtags:** #[relevant] #[hashtags] (three or fewer)
**Suggested posting time:** [morning/afternoon] CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/[DRAFT_ID].md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
```

## The feedback loop

When Adam saves a published post in `linkedin-finals/`, the `learn-linkedin-finals` skill compares it with this draft and updates `LEARNED.md`. He can also do it by hand with `/capture-linkedin-final <draft-id>` and `/synthesize-linkedin-feedback`. `.claude/skills/writing-style/README.md` explains the whole loop.
