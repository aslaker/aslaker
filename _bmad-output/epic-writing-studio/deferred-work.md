### DW-1: CLAUDE.md still calls the Writing Studio a prototype on synthetic data, and says nothing of the Drafter, its Claude Code login, .studio/sessions/ or the build's no-studio check.
origin: spec-deferred 972ff6f72d54
location: CLAUDE.md:46
source_spec: `tickets/story-adam-drafts-a-garden-idea-with-the-drafter-streamed-and-save-plan.md`
severity: low
reason: CLAUDE.md line 46 says "Currently a prototype on synthetic data". Story 1 wired the garden and Drafts lists and a real Drafter (Agent SDK, local Claude Code login) through the dev-only /__studio middleware, which keeps sessions in .studio/sessions/<slug>/, and `npm run build` now also runs scripts/check-no-studio.mjs. The fix edits an agent-context file, so the follow-up review deferred it.
status: done

### DW-2: A very long post's content_create result might reach the hand-off cut short, so it fails to parse after EmDash created the post.
origin: spec-deferred 800c79a771b2
location: plugins/writing-studio/src/server/handoff.ts (runHandOff, postFrom)
source_spec: `tickets/story-adam-drafts-with-the-full-panel-and-hands-the-pinned-draft-t-plan.md`
severity: medium
reason: runHandOff needs the content_create tool_result text to parse as JSON with item.id and item.slug. EmDash answers with the whole item pretty-printed, Portable Text body included, and the CLI caps MCP output. The live hand-off parsed a short post fine. If a long post's answer is cut short, the hand-off returns 502 with the post already created, and a retry then hits SLUG_CONFLICT. To settle it, hand off a post of about 3,000 words and check that the tool_result text is complete JSON. (declared severity: medium (unverified))
status: open

### DW-3: CLAUDE.md, the plugin's package.json description and the design doc's status line still describe the Writing Studio as a prototype on synthetic or mock data.
origin: spec-deferred 040ed762529f
location: CLAUDE.md:46; plugins/writing-studio/package.json:5; docs/plans/2026-12-15-writing-studio.md:7
source_spec: `tickets/story-adam-shapes-a-seed-into-a-ready-idea-with-clio-and-the-skept-plan.md`
severity: low
reason: CLAUDE.md line 46 says "Currently a prototype on synthetic data" (open as DW-1 since story 1). plugins/writing-studio/package.json's description starts "PROTOTYPE.", and docs/plans/2026-12-15-writing-studio.md says "clickable prototype with mock data ... Ready for story 1". Story 3 deleted mock.ts and synthetic.ts and made shaping real, so nothing synthetic is left. The fix edits an agent-context file, so the review deferred it.
status: done
