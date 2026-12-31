// The site's tag list, src/data/tags.json. The studio only reads it: a new tag
// joins it through /finish-writing, in a commit of its own (REQ-93).
import { readFile } from "node:fs/promises";
import path from "node:path";

const FILE = "src/data/tags.json";

export interface TagList {
	/** Null: there's no list, so every tag is new. */
	tags: string[] | null;
	/** Why a list that's there can't be used. */
	error?: string;
}

export async function readTags(root: string): Promise<TagList> {
	let text: string;
	try {
		text = await readFile(path.join(root, FILE), "utf8");
	} catch (err) {
		const { code } = err as NodeJS.ErrnoException;
		return code === "ENOENT" ? { tags: null } : { tags: null, error: `${FILE} can't be read (${code ?? "unknown error"})` };
	}
	try {
		const data: unknown = JSON.parse(text);
		if (Array.isArray(data) && data.every((tag) => typeof tag === "string")) return { tags: data };
	} catch {
		// Said below.
	}
	return { tags: null, error: `${FILE} has to be a JSON list of texts, like ["ai", "writing"]` };
}
