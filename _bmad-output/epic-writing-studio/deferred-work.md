### DW-1: CLAUDE.md still calls the Writing Studio a prototype on synthetic data, and says nothing of the Drafter, its Claude Code login, .studio/sessions/ or the build's no-studio check.
origin: spec-deferred 972ff6f72d54
location: CLAUDE.md:46
source_spec: `tickets/story-adam-drafts-a-garden-idea-with-the-drafter-streamed-and-save-plan.md`
severity: low
reason: CLAUDE.md line 46 says "Currently a prototype on synthetic data". Story 1 wired the garden and Drafts lists and a real Drafter (Agent SDK, local Claude Code login) through the dev-only /__studio middleware, which keeps sessions in .studio/sessions/<slug>/, and `npm run build` now also runs scripts/check-no-studio.mjs. The fix edits an agent-context file, so the follow-up review deferred it.
status: open
