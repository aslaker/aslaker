// The Drafter: one Claude Agent SDK session per idea, resumed across turns.
// The SDK's query() is passed in, so this file loads nothing at runtime and
// tests can stub the model.
import type { CanUseTool, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** The SDK's query(), or a stub with the same shape. */
export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** The only tools a studio agent gets. Only the middleware writes files. */
export const READ_TOOLS = ["Read", "Grep", "Glob", "Skill"];

const DRAFTER_ROLE = `You are the Drafter in Adam's Writing Studio. You write blog posts for adamslaker.dev in Adam's voice.

Before you write, load the writing-style skill and follow it: VOICE.md for how Adam writes, LEARNED.md for what his edits have taught, and SAMPLES.md for examples. Where they disagree with the skill's SKILL.md, VOICE.md wins.

Reply with the full post in Markdown and nothing else. No preamble, no notes about what you changed, no sign-off. Every reply is the whole post, including on revisions.

You can read files in this repo but not change them.`;

/** Refuses every tool call that isn't one of READ_TOOLS. */
export const denyTool: CanUseTool = async (toolName) => ({
	behavior: "deny",
	message: `The Writing Studio only lets agents read. ${toolName} isn't allowed.`,
});

/** Query options for a Drafter turn. Locked down: read tools, no MCP, no connectors, no hooks. */
export function drafterOptions({
	root,
	resume,
	abortController,
}: {
	root: string;
	resume?: string;
	abortController: AbortController;
}): Options {
	return {
		cwd: root,
		settingSources: ["project"],
		skills: ["writing-style"],
		model: "opus",
		strictMcpConfig: true,
		mcpServers: {},
		// Hooks off keeps the project's bmad-loop relay hooks from firing for studio agents.
		settings: { disableClaudeAiConnectors: true, disableAllHooks: true },
		tools: [...READ_TOOLS],
		allowedTools: [...READ_TOOLS],
		canUseTool: denyTool,
		includePartialMessages: true,
		systemPrompt: { type: "preset", preset: "claude_code", append: DRAFTER_ROLE },
		abortController,
		...(resume ? { resume } : {}),
	};
}

/**
 * The prompt for a Drafter turn. The first turn carries the whole garden
 * file; later turns resume the SDK session, which already has it.
 */
export function drafterPrompt({
	gardenText,
	message,
	resuming,
}: {
	gardenText: string;
	message: string;
	resuming: boolean;
}): string {
	if (resuming) return message;
	return `This is the idea to draft, from Adam's digital garden:

<garden-idea>
${gardenText.trim()}
</garden-idea>

${message}`;
}

export interface TurnResult {
	/** The text of the Drafter's last message, or what streamed before a stop or error. */
	text: string;
	sdkSessionId?: string;
	outcome: "done" | "stopped" | "error";
	error?: string;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Runs one query and streams the main agent's text. A new assistant message
 * (after a tool call, say) starts the text over, so only the last message
 * becomes the draft.
 */
export async function runTurn({
	prompt,
	options,
	query,
	onDelta,
	onReset,
}: {
	prompt: string;
	options: Options;
	query: QueryFn;
	onDelta: (text: string) => void;
	onReset: () => void;
}): Promise<TurnResult> {
	const signal = options.abortController?.signal;
	let text = "";
	let sdkSessionId: string | undefined;
	const end = (outcome: TurnResult["outcome"], error?: string): TurnResult => ({
		text,
		sdkSessionId,
		outcome,
		...(error === undefined ? {} : { error }),
	});

	try {
		for await (const msg of query({ prompt, options })) {
			if ("session_id" in msg && typeof msg.session_id === "string" && msg.session_id) {
				sdkSessionId = msg.session_id;
			}
			if (msg.type === "stream_event") {
				if (msg.parent_tool_use_id !== null) continue;
				const event = msg.event;
				if (event.type === "message_start") {
					text = "";
					onReset();
				} else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
					text += event.delta.text;
					onDelta(event.delta.text);
				}
			} else if (msg.type === "result") {
				if (msg.subtype !== "success") {
					return end("error", msg.errors?.join("\n") || `The Drafter stopped with ${msg.subtype}`);
				}
				if (msg.is_error) return end("error", msg.result || "The Drafter reported an error");
			}
		}
	} catch (err) {
		if (signal?.aborted) return end("stopped");
		return end("error", errorText(err));
	}
	return signal?.aborted ? end("stopped") : end("done");
}
