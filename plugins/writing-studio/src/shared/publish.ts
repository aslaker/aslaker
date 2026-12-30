// The five rows of a publish (REQ-73.4), as the server sends them.

export const PUBLISH_ROWS = ["commit", "push", "ready", "checks", "merged"] as const;
export type PublishRowId = (typeof PUBLISH_ROWS)[number];

export const PUBLISH_NAMES: Record<PublishRowId, string> = {
	commit: "Commit",
	push: "Push",
	ready: "Mark ready",
	checks: "Waiting for checks",
	merged: "Merged",
};

export interface PublishRow {
	id: PublishRowId;
	state: "pending" | "running" | "done" | "failed";
	/** What it does, or why it failed. */
	why: string;
	/** A command that fixes it. */
	fix?: string;
	/** The PR is closed without a merge, so nothing changes by itself anymore. */
	closed?: true;
}

/** The rows the studio itself does. GitHub does the other two. */
export const isOwnRow = (id: PublishRowId) => id === "commit" || id === "push" || id === "ready";

/** `GET /publish/progress`. No rows: the post's newest commit isn't its publish. */
export interface PublishProgress {
	rows: PublishRow[];
}
