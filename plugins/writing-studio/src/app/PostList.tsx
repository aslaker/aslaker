import { STEP_NAMES, type PostRow } from "../shared/post.ts";
import { getPosts } from "./api.ts";
import { linkTo, postUrl, useLoad } from "./hooks.ts";
import { CopyCommand, FrontMatterError, LoadError, ProvenanceLine, SourceChip, TopBar, When, type BadgeInfo } from "./parts.tsx";

const GUIDE = "https://github.com/aslaker/aslaker/blob/main/posts/README.md";

/** The branch, which every row carries. No rows, no badge. */
function badgeFor(rows: PostRow[]): BadgeInfo | undefined {
	const mine = rows.find((r) => !r.readOnly);
	if (mine) return { state: "worktree", branch: `blog/${mine.slug}` };
	const readOnly = rows[0]?.readOnly;
	if (!readOnly) return undefined;
	// On blog/<slug> with no such folder yet, the branch is still a writable one.
	if (readOnly.reason === "wrong-post") return { state: "worktree", branch: readOnly.branch };
	return { state: "read-only", readOnly };
}

function Row({ row }: { row: PostRow }) {
	const mine = !row.readOnly;
	return (
		<tr className={mine ? "ws-row ws-row--mine" : "ws-row"}>
			<th scope="row">
				{mine && <p className="ws-pin">This worktree</p>}
				<a className="ws-row-title" {...linkTo(postUrl(row.slug))}>
					{row.title ?? (row.seed ? <em>{row.seed}</em> : "Untitled")}
				</a>
				<p className="ws-mono ws-slug">{row.slug}</p>
				{row.frontMatterError && <FrontMatterError error={row.frontMatterError} />}
				<ProvenanceLine provenance={row.provenance} />
			</th>
			<td>{row.stage ?? "–"}</td>
			<td>{row.step ? STEP_NAMES[row.step] : "–"}</td>
			<td>
				<SourceChip provenance={row.provenance} />
			</td>
			<td>{row.updatedAt ? <When at={row.updatedAt} /> : "–"}</td>
			<td>
				{mine ? (
					<a className="ws-button ws-button--primary" aria-label={`Open ${row.slug}`} {...linkTo(postUrl(row.slug))}>
						Open
					</a>
				) : (
					<>
						<p className="ws-read-only">Read-only</p>
						<CopyCommand slug={row.slug} />
					</>
				)}
			</td>
		</tr>
	);
}

function Rows({ rows }: { rows: PostRow[] }) {
	if (!rows.length) {
		return (
			<div className="ws-empty">
				<h1>No posts yet</h1>
				<p>
					Seeds land here when you or an outside agent plant one in <span className="ws-mono">posts/</span>. See the{" "}
					<a href={GUIDE}>outside agent guide</a>.
				</p>
			</div>
		);
	}
	return (
		<>
			<h1>All posts</h1>
			<table className="ws-posts">
				<thead>
					<tr>
						{["Post", "Stage", "Step", "Source", "Updated", "Access"].map((name) => (
							<th key={name} scope="col">
								{name}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<Row key={row.slug} row={row} />
					))}
				</tbody>
			</table>
		</>
	);
}

export function PostList() {
	const [posts, retry] = useLoad(getPosts);
	return (
		<>
			<TopBar badge={posts.state === "loading" ? { state: "checking" } : posts.state === "ready" ? badgeFor(posts.data) : undefined} />
			<main className="ws-list">
				{posts.state === "loading" && (
					<div role="status" aria-label="Loading posts">
						{[0, 1, 2, 3].map((n) => (
							<div key={n} className="ws-skeleton ws-skeleton--row" />
						))}
					</div>
				)}
				{posts.state === "error" && <LoadError heading="Couldn't load posts" message={posts.message} retry={retry} />}
				{posts.state === "ready" && <Rows rows={posts.data} />}
			</main>
		</>
	);
}
