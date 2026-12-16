// Test helpers: a throwaway repo with a digital garden, and stub SDK messages.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

const idea = (front: string, seed: string, notes = "") =>
	`---\n${front}\n---\n\n## Seed\n\n${seed}\n\n## Notes\n\n${notes}\n`;

/** Five ideas, plus the README and template the studio has to skip. */
export const GARDEN: Record<string, string> = {
	"teaching-an-agent-my-voice.md": idea(
		"stage: growing\nplanted: 2026-12-11\ntended: 2026-12-11\ntitle: Teaching an agent my voice\npoint:\naudience:\npost:",
		"An agent learns my voice better from my edits than from rules.",
		"### The problem\n\n- Voice rules overcorrect.",
	),
	"two-way-doors-in-practice.md": idea(
		"stage: seed\nplanted: 2026-12-10\ntended: 2026-12-11\ntitle:\npoint:\naudience:\npost:",
		'Auto-merge whatever is low risk and easy to roll back, and ask "who gets hurt?"',
	),
	"good-architects.md": idea(
		"stage: ready\nplanted: 2026-12-13\ntended: 2026-12-14\ntitle: Good architects, not good architecture\npoint: Architecture holds up because someone keeps making good calls.\naudience: Senior engineers stepping into architect roles\npost:",
		"It's not about good architecture, it's about a good architect.",
	),
	"why-emdash.md": idea(
		"stage: published\nplanted: 2026-12-01\ntended: 2026-12-09\ntitle: Why I moved the blog to EmDash\npoint: A CMS I can extend beats one I fight.\naudience: Developers running a personal site\npost: why-i-moved-the-blog-to-emdash",
		"I moved the blog to EmDash.",
	),
	"static-today-editable-tomorrow.md": idea(
		"stage: seed\nplanted: 2026-12-10\ntended: 2026-12-10\ntitle:\npoint:\naudience:\npost:",
		"A static site turns every small edit into a paid hour.",
	),
	"README.md": "# Digital garden\n\nBlog ideas.\n",
	"_template.md": idea("stage: seed\nplanted: YYYY-MM-DD\ntended: YYYY-MM-DD\ntitle:\npoint:\naudience:\npost:", "One sentence."),
};

export const DRAFTS: Record<string, string> = {
	"attention-is-the-currency-now.md":
		'---\ntitle: "Attention is the currency now"\ncreated: 2026-12-10\nsource: test\n---\n\n# Attention is the currency now\n\nMy attention runs out first.\n',
	"the-patterns-didnt-change.md":
		"---\ntitle: \"The patterns didn't change. The speed did.\"\ncreated: 2026-12-08\nsource: test\n---\n\nShort one.\n",
	"README.md": "# Blog post first drafts\n",
};

/** A temp repo root with digital-garden/ and blog-drafts/. Call `cleanup` after. */
export async function makeRepo(extraGarden: Record<string, string> = {}) {
	const root = await mkdtemp(path.join(tmpdir(), "writing-studio-"));
	await mkdir(path.join(root, "digital-garden"));
	await mkdir(path.join(root, "blog-drafts"));
	for (const [name, text] of Object.entries({ ...GARDEN, ...extraGarden })) {
		await writeFile(path.join(root, "digital-garden", name), text);
	}
	for (const [name, text] of Object.entries(DRAFTS)) {
		await writeFile(path.join(root, "blog-drafts", name), text);
	}
	return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

// Stub SDK messages, with only the fields the studio reads.
const asMessage = (m: object) => m as unknown as SDKMessage;

export const systemInit = (sessionId: string) =>
	asMessage({ type: "system", subtype: "init", session_id: sessionId });

export const messageStart = (sessionId: string, parent: string | null = null) =>
	asMessage({
		type: "stream_event",
		parent_tool_use_id: parent,
		session_id: sessionId,
		event: { type: "message_start", message: {} },
	});

export const textDelta = (sessionId: string, text: string, parent: string | null = null) =>
	asMessage({
		type: "stream_event",
		parent_tool_use_id: parent,
		session_id: sessionId,
		event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
	});

export const result = (sessionId: string, subtype = "success", extra: object = {}) =>
	asMessage({ type: "result", subtype, session_id: sessionId, is_error: false, result: "", errors: [], ...extra });

/** Resolves when `signal` aborts, by rejecting like the SDK does. */
export const untilAborted = (signal: AbortSignal | undefined) =>
	new Promise<never>((_, reject) => {
		const fail = () => reject(Object.assign(new Error("Operation aborted"), { name: "AbortError" }));
		if (signal?.aborted) fail();
		else signal?.addEventListener("abort", fail, { once: true });
	});
