
- source_plan: `_bmad-output/plan-blog-from-files.md`
  summary: Update the sync-readme, seo and blog-router skills, which still say blog posts live in EmDash, for the files-based blog in posts/.
  evidence: `.claude/skills/sync-readme/SKILL.md:42`, `.claude/skills/seo/SKILL.md:19` and `.claude/skills/blog-router/SKILL.md:16,51` describe EmDash as where posts are published and edited; since slice 1 the blog renders only from `posts/<slug>/post.md`.

- source_plan: `_bmad-output/plan-st-1-outside-agents-plant-posts.md`
  summary: Update CLAUDE.md for ST-1: blog-router now saves seeds and drafts to posts/, start-writing locks the slug and hands over /studio, the posts schema has the draft stage and excerpt, point and audience fields, and the posts collection holds only published posts.
  evidence: CLAUDE.md's Key Files and Claude Code skills entries still say blog-router saves to digital-garden/ and blog-drafts/ and start-writing opens the EmDash admin; agent-context edits are deferred by the review rules.
