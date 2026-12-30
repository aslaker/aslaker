// Test helpers: a throwaway repo folder, and stub SDK messages.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** A temp folder with a posts/ folder, and no git. Call `cleanup` after. */
export async function makeRepo() {
	const root = await mkdtemp(path.join(tmpdir(), "writing-studio-"));
	await mkdir(path.join(root, "posts"));
	await writeFile(path.join(root, "posts", "README.md"), "# Posts\n");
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

/** A main-agent assistant message with a text block and/or a tool call. */
export const assistant = (
	sessionId: string,
	blocks: ({ text: string } | { toolUse: { id: string; name: string; input: object } })[],
	parent: string | null = null,
) =>
	asMessage({
		type: "assistant",
		parent_tool_use_id: parent,
		session_id: sessionId,
		message: {
			role: "assistant",
			content: blocks.map((b) =>
				"text" in b
					? { type: "text", text: b.text }
					: { type: "tool_use", id: b.toolUse.id, name: b.toolUse.name, input: b.toolUse.input },
			),
		},
	});

/** Resolves when `signal` aborts, by rejecting like the SDK does. */
export const untilAborted = (signal: AbortSignal | undefined) =>
	new Promise<never>((_, reject) => {
		const fail = () => reject(Object.assign(new Error("Operation aborted"), { name: "AbortError" }));
		if (signal?.aborted) fail();
		else signal?.addEventListener("abort", fail, { once: true });
	});
