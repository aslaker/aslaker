// The agents' threads, .studio/threads/<slug>/<agent>.json: one file each, so
// agents that reply at the same time never write the same one.
import { readFile } from "node:fs/promises";
import path from "node:path";

import { SLUG_RE, StudioError } from "../files.ts";
import { writeLocal } from "../local-files.ts";
import { AGENT_IDS, type AgentId } from "../types.ts";
import type { ThreadFile } from "../../shared/agents.ts";

const threadFile = (slug: string, agent: AgentId) => `.studio/threads/${slug}/${agent}.json`;

/** An agent's thread; an empty one when there's none. One that doesn't read is an error: a write would replace what it holds. */
export async function readThread(root: string, slug: string, agent: AgentId): Promise<ThreadFile> {
	if (!SLUG_RE.test(slug)) return { conversation: null, turns: [] };
	const file = threadFile(slug, agent);
	let text: string;
	try {
		text = await readFile(path.join(root, file), "utf8");
	} catch (err) {
		const { code } = err as NodeJS.ErrnoException;
		if (code === "ENOENT") return { conversation: null, turns: [] };
		throw new StudioError(500, `Can't read ${file} (${code ?? "unknown error"})`);
	}
	try {
		const data = JSON.parse(text) as ThreadFile;
		if (Array.isArray(data.turns)) return { conversation: data.conversation ?? null, turns: data.turns };
	} catch {
		// Said below.
	}
	throw new StudioError(500, `${file} isn't a thread the studio can read. Fix it, or move it away to start a new one.`);
}

export async function readThreads(root: string, slug: string): Promise<Record<AgentId, ThreadFile>> {
	const files = await Promise.all(AGENT_IDS.map(async (agent) => [agent, await readThread(root, slug, agent)] as const));
	return Object.fromEntries(files) as Record<AgentId, ThreadFile>;
}

export async function writeThread(root: string, slug: string, agent: AgentId, thread: ThreadFile) {
	if (!SLUG_RE.test(slug)) throw new StudioError(404, `No post folder named "${slug}"`);
	await writeLocal(path.join(root, threadFile(slug, agent)), thread);
}
