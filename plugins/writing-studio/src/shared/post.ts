// Post folders (posts/<slug>/) as the /studio page and its server see them:
// the types they share, and the pure rules for steps, badges and labels.
// Browser-safe: no Node imports, and only types from the site.
import type { PostData, PostStage } from "../../../../src/lib/posts.ts";
import type { PostVersion } from "./draft.ts";
import { postFields } from "./finish.ts";
import { field, parseFrontMatter, splitFile } from "./front-matter.ts";
import { failedText, preflightRows } from "./preflight.ts";

export const STEPS = ["seed", "shape", "draft", "revise", "finish", "publish"] as const;
export type Step = (typeof STEPS)[number];

export const STEP_NAMES: Record<Step, string> = {
	seed: "Seed",
	shape: "Shape",
	draft: "Draft",
	revise: "Revise",
	finish: "Finish",
	publish: "Publish",
};

/** Where a post opens when no commit records its step (REQ-08). */
const STAGE_STEP: Record<PostStage, Step> = {
	seed: "seed",
	growing: "seed",
	ready: "draft",
	draft: "revise",
	published: "revise",
};

/** Low to high. A post's stage only moves up (AD-6). */
const STAGE_ORDER: readonly PostStage[] = ["seed", "growing", "ready", "draft", "published"];

/** The lowest stage a post has once it enters a step. */
const STEP_STAGE: Record<Step, PostStage> = {
	seed: "seed",
	shape: "growing",
	draft: "ready",
	revise: "draft",
	finish: "draft",
	publish: "draft",
};

/** Why a post can't be written in this worktree. `branch` is null on a detached HEAD. */
export type ReadOnly =
	| { reason: "no-git"; branch: null }
	| { reason: "wrong-post"; worktreePost: string; branch: string }
	| { reason: "not-blog-branch"; branch: string | null };

/** Who made a post's first commit: an agent, Adam in the studio, or someone outside it. */
export interface Provenance {
	kind: "agent" | "human" | "outside";
	/** The `Studio-Agent` value for an agent ("" when it's missing), else the git author. */
	author: string;
	/** ISO date. */
	at: string;
}

export interface PostRow {
	/** The folder name. */
	slug: string;
	title: string | null;
	/** The seed sentence, shown when there's no title. */
	seed: string | null;
	/** Null when the front matter has no valid stage. */
	stage: PostStage | null;
	step: Step | null;
	/** Null when no commit touches the post. */
	provenance: Provenance | null;
	/** ISO date: the newest commit, else the newest file. Null for an empty folder. */
	updatedAt: string | null;
	/** False only for this worktree's post. */
	readOnly: false | ReadOnly;
	frontMatterError?: { field: string; message: string };
}

export const POST_FILES = ["post.md", "seed.md", "notes.md"] as const;
export type PostFile = (typeof POST_FILES)[number];

/** `PostData` as JSON carries it. */
export type PostFrontMatter = Omit<PostData, "publishedAt" | "updatedAt"> & {
	publishedAt?: string;
	updatedAt?: string;
};

/** Whole files, as `/save`, `/step` and `/buffer` take them. */
export type PostFiles = Partial<Record<PostFile, string>>;

/** Edits and the disk they were made on (REQ-31.1). */
export interface PendingEdits {
	/** The `contentHash` of the view the edits started from. */
	base: string;
	files: PostFiles;
}

/** `.studio/buffer/<slug>.json`: unsaved edits, kept through a crash (REQ-16). */
export interface BufferFile extends PendingEdits {
	savedAt: string;
}

export interface PostView extends PostRow {
	/** Raw text, exactly as on disk. */
	files: PostFiles;
	/** The file `stage` and `body` come from: post.md when it exists, else seed.md. */
	file: "post.md" | "seed.md" | null;
	/** post.md's fields. Null without a valid post.md. */
	frontMatter: PostFrontMatter | null;
	/** `file` without its front matter. "" when the front matter doesn't parse. */
	body: string;
	/** sha256 of `files`, for the disk-conflict checks. */
	contentHash: string;
	/** The Drafter's commits, oldest first. */
	versions: PostVersion[];
	/** Unsaved edits that differ from the disk. */
	buffer?: BufferFile;
}

export const isStep = (value: string): value is Step => (STEPS as readonly string[]).includes(value);

/** The newest valid `Studio-Step`, from a post's commits newest first. */
export function stepFromCommits(commits: readonly { step: string }[]): Step | null {
	for (const c of commits) {
		const step = c.step.toLowerCase();
		if (isStep(step)) return step;
	}
	return null;
}

export const stepFromStage = (stage: PostStage | null): Step | null => (stage ? STAGE_STEP[stage] : null);

/** The stage a post has after it enters `step`: the higher of the two (REQ-14). */
export function stageAfter(stage: PostStage, step: Step): PostStage {
	const least = STEP_STAGE[step];
	return STAGE_ORDER.indexOf(least) > STAGE_ORDER.indexOf(stage) ? least : stage;
}

/** True when `text` has a letter or digit outside headings and comments. */
const hasText = (text: string) =>
	/[\p{L}\p{N}]/u.test(
		text
			.replace(/<!--[\s\S]*?(?:-->|$)/g, "")
			.replace(/^ {0,3}#{1,6}(?:[ \t].*)?$/gm, "")
			// An empty item of a numbered list.
			.replace(/^\s*\d+[.)]\s*$/gm, ""),
	);

const bodyHasText = (file: string | undefined) => file !== undefined && hasText(splitFile(file).text);

/** The file the seed is in: seed.md, or post.md for a post that never had one. */
export const seedFile = (files: PostFiles): "seed.md" | "post.md" => (files["seed.md"] === undefined ? "post.md" : "seed.md");

export const seedIsEmpty = (files: PostFiles) => !bodyHasText(files[seedFile(files)]);

/** The files a step edits, the main one first. */
export function filesOfStep(step: Step, files: PostFiles): PostFile[] {
	if (step === "seed" && files["seed.md"] !== undefined) return ["seed.md", "notes.md"];
	// Shape's own fields are in front matter; its editor stays on the seed they come from.
	if (step === "shape" && files["seed.md"] !== undefined) return ["seed.md"];
	return [files["post.md"] !== undefined ? "post.md" : "seed.md"];
}

/** What it takes to leave each step forward. Publish is the last one. */
export const GATES: Record<Exclude<Step, "publish">, string> = {
	seed: "Needs a seed",
	shape: "Needs a title, point and audience",
	draft: "Needs a draft in post.md",
	revise: "Needs text in post.md",
	finish: "Needs a preflight with no fails",
};

/** The gate that keeps a post from moving on from `step`, or null when it's met (REQ-12). Finish's covers what the files show: the links are the server's to check. */
export function unmetGate(step: Step, files: PostFiles): string | null {
	if (step === "finish") return failedText(preflightRows({ fields: postFields(files), post: files["post.md"] ?? "", tagList: null }));
	const met = () => {
		if (step === "seed") return !seedIsEmpty(files);
		if (step === "draft" || step === "revise") return bodyHasText(files["post.md"]);
		if (step !== "shape") return false;
		try {
			const { data } = parseFrontMatter(files["post.md"] ?? files["seed.md"] ?? "");
			return ["title", "point", "audience"].every((key) => field(data, key) !== undefined);
		} catch {
			return false;
		}
	};
	if (step === "publish") return "Publish is the last step";
	return met() ? null : GATES[step];
}

/** Words in Markdown, counted as the site counts them (`src/lib/blog.ts`). */
export const countWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Minutes it takes to read, with the site's reading speed. */
export const readMinutes = (text: string) => Math.max(1, Math.ceil(countWords(text) / 200));

/** "412 words · 3 min read" */
export function lengthText(text: string): string {
	const words = countWords(text);
	return `${words} word${words === 1 ? "" : "s"} · ${readMinutes(text)} min read`;
}

/** The save badge's text for a read-only post, also the tooltip on what it turns off. */
export function readOnlyText(readOnly: ReadOnly): string {
	if (readOnly.reason === "no-git") return "Can't save · not a git worktree";
	if (readOnly.reason === "wrong-post") return `Read-only · this worktree is for ${readOnly.worktreePost}`;
	return `Read-only · on ${readOnly.branch ?? "a detached HEAD"}, not blog/<slug>`;
}

export const startCommand = (slug: string) => `/start-writing ${slug}`;

/** An agent's display name: "duet" → "Duet". */
export const agentName = (id: string) => (id ? id.charAt(0).toUpperCase() + id.slice(1) : "Unnamed agent");

/** The source chip's label. */
export function sourceName(p: Provenance | null): string {
	if (!p) return "Not committed";
	if (p.kind === "agent") return agentName(p.author);
	return p.kind === "human" ? "Studio" : "Outside studio";
}

/** Who made the first commit, without the age: "Planted by Duet". */
export function provenanceText(p: Provenance | null): string {
	if (!p) return "Not committed yet";
	if (p.kind === "agent") return `Planted by ${agentName(p.author)}`;
	return p.kind === "human" ? "Planted by you" : `Outside studio · ${p.author}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const UNITS: [number, string][] = [
	[365 * DAY, "year"],
	[30 * DAY, "month"],
	[DAY, "day"],
	[HOUR, "hour"],
	[MINUTE, "minute"],
];

/** "2 days ago". Under a minute, or in the future, is "just now". */
export function relativeTime(iso: string, now = Date.now()): string {
	const age = now - Date.parse(iso);
	for (const [size, unit] of UNITS) {
		const n = Math.floor(age / size);
		if (n >= 1) return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
	}
	return "just now";
}
