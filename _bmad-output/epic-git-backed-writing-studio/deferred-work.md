### DW-1: CLAUDE.md doesn't point to the /__studio route table or mention .studio/step/.
origin: spec-deferred 81ed77daaf54
location: CLAUDE.md, the plugins/writing-studio bullets
source_spec: `tickets/story-seed-saved-as-commits-on-a-draft-pr-plan.md`
severity: low
reason: ST-3 added seven routes and the step file. The routes are listed only in the comment above createStudioMiddleware(). The fix edits an agent-context file, so this build leaves it.
status: open

### DW-2: CLAUDE.md's line about posts/<slug>/post.md lists the stages without `draft`, and leaves out the `point` and `audience` fields.
origin: spec-deferred 7c1d30e9fc11
location: CLAUDE.md, Key Files, the posts/<slug>/post.md bullet
source_spec: `tickets/story-finish-and-publish-plan.md`
severity: low
reason: POST_STAGES in src/lib/posts.ts has `draft` since ST-1, and postSchema has `point` and `audience`. The fix edits an agent-context file, so this build leaves it.
status: open
