// Small things every server module shares: the slug rule, the error a route
// answers with, a section of a Markdown body, and one variable of .dev.vars.
import { readFile } from "node:fs/promises";
import path from "node:path";

/** A post's folder name. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/** An error the middleware answers with `status`, and `code` when the page has to tell two apart. */
export class StudioError extends Error {
	status: number;
	code?: string;
	constructor(status: number, message: string, code?: string) {
		super(message);
		this.status = status;
		if (code) this.code = code;
	}
}

/** The text under a `## <heading>` line, up to the next `#` or `##` heading. */
export function section(body: string, heading: string): string | undefined {
	const lines = body.split(/\r?\n/);
	const want = `## ${heading}`.toLowerCase();
	const start = lines.findIndex((l) => l.trim().toLowerCase() === want);
	if (start === -1) return undefined;
	const after = lines.slice(start + 1);
	const end = after.findIndex((l) => /^#{1,2}\s/.test(l));
	return (end === -1 ? after : after.slice(0, end)).join("\n").trim() || undefined;
}

/**
 * A variable from the repo's .dev.vars, read fresh, or undefined when the
 * file or the variable is missing or empty. Never log what this returns.
 */
export async function readDevVar(root: string, name: string): Promise<string | undefined> {
	let text: string;
	try {
		text = await readFile(path.join(root, ".dev.vars"), "utf8");
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw err;
	}
	let value: string | undefined;
	for (const raw of text.split(/\r?\n/)) {
		const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
		if (!m || m[1] !== name) continue;
		let v = m[2]!;
		// A quoted value, with or without a trailing comment.
		const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(v);
		if (quoted) v = quoted[2]!;
		else v = v.replace(/\s+#.*$/, "");
		value = v.trim() || undefined;
	}
	return value;
}
