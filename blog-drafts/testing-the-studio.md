---
title: Testing the studio
created: 2026-12-16
source: writing-studio
garden: studio-smoke-test
---

# My blog-writing agent had my Gmail connected

The first agent I wired into my blog's admin could see my inbox.

Not on purpose. By default, a Claude Agent SDK session attaches every claude.ai connector on your account. Gmail, Drive, Linear, the works. I found out while testing a tool whose only job is to help me write blog posts.

That tool is the Writing Studio. You're reading something it drafted.

## 🧰 What the studio is

It's a dev-only page in my EmDash admin. Ideas live in `digital-garden/`, one Markdown file each. I open one in the studio and a panel of agents works on it:

→ **Drafter** writes the post in my voice. It's the only agent allowed to write.

→ **Clio** handles hooks and titles, and cuts filler.

→ **Editor** checks the draft against what my past edits have taught it.

→ **Skeptic** asks whether the point is earned and right for the reader.

Every agent reads the same `writing-style` skill I already use for LinkedIn. When a version is good enough, I pin it and hand it off. The hand-off saves the untouched first draft to `blog-drafts/` and creates a draft post in EmDash. I finish it by hand in the editor.

Only one agent writes, on purpose. Four agents rewriting the same post gives you four drafts and no decision.

## 🧪 Spike the risky parts first

Before building the UI, I spiked the three things that could kill the idea:

1. **Can I run Node at all?** My dev server runs the site in workerd, even locally. The studio needs to read repo files and spawn the Agent SDK. If a custom route got swallowed by the Cloudflare plugin, there was no studio.
2. **Do agents load my voice rules?** If the SDK couldn't see project skills, I'd be copying prompts around forever.
3. **Can an agent write a draft into EmDash?** Through the site's MCP server, with a body that renders in the editor.

The first two passed outright on 2026-12-15. The third mostly did: the agent created a draft with valid Portable Text, and it converted cleanly to editor nodes. I still haven't looked at it in the editor itself.

Here's what turned up along the way.

**Agents connect to everything by default.** That's the Gmail problem. Every session now runs with `strictMcpConfig: true` and `disableClaudeAiConnectors: true`. With both set, only EmDash connects and skills still load.

**Token scopes didn't hide anything.** I made a token with content read and write scopes. `tools/list` still returned all 78 tools, including `content_publish`, `content_permanent_delete` and `schema_delete_collection`. So the middleware uses a `canUseTool` allowlist of six tools and denies everything else.

That allowlist still includes `content_update`, and the token belongs to my admin user. In theory an agent could overwrite an existing post. The fix is a separate Contributor user, so EmDash enforces the limits instead of my middleware.

**It costs real money.** One Opus turn that loaded a skill reported about $0.37. A four-agent panel multiplies that on every message. So the Drafter gets Opus and the commenters start on Sonnet. That split is a guess until real sessions confirm it.

None of that shows up if you build the nice page first. (A very polished page. In front of an agent that can read my email.)

## 🙃 Then I fed it a bad idea

The spike proved the plumbing. I also wanted to know if the panel would tell me the truth.

So I opened an idea called "Testing the studio" with no point and no audience, and asked for a draft anyway.

All three reviewers pushed back. The Editor said the idea was only a title. Clio said the Drafter would have to invent my opinion, "and that's where slop comes from." The Skeptic noticed the file said `stage: ready` with `point` and `audience` blank, and warned me not to feed the result into the learning loop.

The Drafter wrote a draft anyway, and Clio was right about it. The first version said I was "tempted to start with the UI." I never said that. The panel flagged it, and it's gone.

The blank fields were my fault. The studio only marks an idea `ready` when title, point and audience are all filled, and I'd edited the file by hand. Checking the fields as well as the stage is now on the list.

## ✅ The checklist

If you're wiring agents into your own tools, run this before you trust them:

```
1. Spike the 2-3 things that would kill the idea. Ugly code is fine.
2. Call tools/list and read all of it, including the tools you didn't mean to give.
3. Turn off anything inherited from your account (connectors, global MCP servers).
4. Allowlist tools in code. Scopes don't hide tools from an agent.
5. Run the agent as a user that can't publish or delete.
6. Price one real turn, then multiply by your panel size.
7. Feed it a bad input on purpose, like a blank idea or a vague title.
   You want it to ask questions before it writes 900 confident words.
```

## ⚠️ Where this goes wrong

**Testing only the happy path.** Checking that the agent created a draft tells you little. Check what else it could have done.

**Trusting status over content.** A `ready` label is a claim. Check the fields behind it.

**Letting a smoke test teach the loop.** The learning loop compares my first drafts to what I publish. A post written around a blank idea would teach it a voice that isn't mine.

**Over-spiking.** Layout and styles were cheap to change, so the prototype just used mock data. Spike what's expensive to be wrong about.

My take on the result: the plumbing held up, and the panel was more useful than the drafts. The best thing it did was refuse to pretend.

Lock your agents down first, then hand them something bad and see if they push back.

What's the worst input you've thrown at your own AI setup, and what did it do?
