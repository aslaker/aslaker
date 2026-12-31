// The preflight as the server runs it: the pure rows plus the links.
import { postFields } from "../shared/finish.ts";
import { splitFile } from "../shared/front-matter.ts";
import type { PostFiles } from "../shared/post.ts";
import { failedText, linksRow, preflightRows, type PreflightRow } from "../shared/preflight.ts";
import { StudioError } from "./files.ts";
import type { LinkChecker } from "./links.ts";
import { publishedSlugs } from "./post-files.ts";
import { PREFLIGHT } from "./saver.ts";
import { readTags } from "./tags.ts";

export interface PreflightRunner {
	rows(slug: string, files: PostFiles, options?: { fresh?: boolean }): Promise<PreflightRow[]>;
	/** Throws 409 when a row fails. */
	assertPasses(slug: string, files: PostFiles): Promise<void>;
}

export function createPreflight({ root, links }: { root: string; links: LinkChecker }): PreflightRunner {
	const rows: PreflightRunner["rows"] = async (slug, files, options) => {
		const post = files["post.md"] ?? "";
		const [{ tags }, published] = await Promise.all([readTags(root), publishedSlugs(root)]);
		return [...preflightRows({ fields: postFields(files), post, tagList: tags }), linksRow(await links.check(slug, splitFile(post).text, published, options))];
	};
	return {
		rows,
		async assertPasses(slug, files) {
			const problem = failedText(await rows(slug, files));
			if (problem) throw new StudioError(409, problem, PREFLIGHT);
		},
	};
}
