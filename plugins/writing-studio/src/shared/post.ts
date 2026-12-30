// Post folders (posts/<slug>/) as the /studio page and its server see them:
// the types they share, and the pure rules for steps, badges and labels.
// Browser-safe: no Node imports, and only types from the site.
import type { PostData, PostStage } from "../../../../src/lib/posts.ts";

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

/** Why a post can't be written in this worktree. `branch` is null on a detached HEAD. */
export type ReadOnly =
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

export interface PostView extends PostRow {
	/** Raw text, exactly as on disk. */
	files: Partial<Record<PostFile, string>>;
	/** The file `stage` and `body` come from: post.md when it exists, else seed.md. */
	file: "post.md" | "seed.md" | null;
	/** post.md's fields. Null without a valid post.md. */
	frontMatter: PostFrontMatter | null;
	/** `file` without its front matter. "" when the front matter doesn't parse. */
	body: string;
	/** sha256 of `files`, for the disk-conflict checks. */
	contentHash: string;
}

const isStep = (value: string): value is Step => (STEPS as readonly string[]).includes(value);

/** The newest valid `Studio-Step`, from a post's commits newest first. */
export function stepFromCommits(commits: readonly { step: string }[]): Step | null {
	for (const c of commits) {
		const step = c.step.toLowerCase();
		if (isStep(step)) return step;
	}
	return null;
}

export const stepFromStage = (stage: PostStage | null): Step | null => (stage ? STAGE_STEP[stage] : null);

/** The save badge's text for a read-only post, also the tooltip on what it turns off. */
export function readOnlyText(readOnly: ReadOnly): string {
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
