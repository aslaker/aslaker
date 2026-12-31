// Publish: what the button will do, and the five rows once it's pressed.
import { commitCount, type GitState } from "../shared/badge.ts";
import { cleanField } from "../shared/front-matter.ts";
import type { PostView } from "../shared/post.ts";
import { failed } from "../shared/preflight.ts";
import { PUBLISH_NAMES, type PublishRow } from "../shared/publish.ts";
import { SITE_ORIGIN } from "../../../../src/lib/posts.ts";
import { PreflightRows } from "./Finish.tsx";
import { CopyCommand } from "./parts.tsx";
import type { Finish } from "./useFinish.ts";
import type { Publishing } from "./usePublish.ts";

const MARKS = { done: "M2.5 8.5 6.2 12 13.5 4", failed: "M4 4l8 8M12 4l-8 8", pending: "M8 3.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9" };
const Code = ({ children }: { children: string }) => <span className="ws-mono">{children}</span>;

/** What a click on Publish does, in the order it does it. */
function Plan({ view, git }: { view: PostView; git: GitState | null }) {
	const again = view.stage === "published" && Boolean(view.frontMatter?.publishedAt);
	const pr = git?.pr && git.pr.state !== "merged" ? git.pr : null;
	return (
		<p className="ws-publish-plan">
			{again ? (
				<>
					Keeps <Code>publishedAt</Code>, sets <Code>updatedAt</Code> to now
				</>
			) : (
				<>
					Sets <Code>stage</Code> to <Code>published</Code> and <Code>publishedAt</Code> to now
				</>
			)}
			{git && <>, pushes {commitCount(git.unpushed + 1)}</>}
			{pr?.state === "ready" ? (
				<>
					{" "}
					to PR <Code>{`#${pr.number}`}</Code>, which is ready already
				</>
			) : pr ? (
				<>
					{" "}
					and marks PR <Code>{`#${pr.number}`}</Code> ready
				</>
			) : (
				" and opens a PR, marked ready"
			)}
			. Auto-merge merges it once checks pass, and Cloudflare deploys.
		</p>
	);
}

function Row({ row, retry }: { row: PublishRow; retry: (() => void) | null }) {
	const { id, state, why, fix } = row;
	return (
		<li className={`ws-publish-row ws-publish-row--${state}`}>
			{state === "running" ? (
				<span aria-hidden="true" className="ws-spinner" />
			) : (
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
					<path d={MARKS[state]} />
				</svg>
			)}
			<div>
				<h2>{PUBLISH_NAMES[id]}</h2>
				{why && <p>{why}</p>}
				{fix && <CopyCommand command={fix} />}
			</div>
			{state === "failed" && retry && (
				<button type="button" className="ws-button" aria-label={`Retry ${PUBLISH_NAMES[id]}`} onClick={retry}>
					Retry
				</button>
			)}
			<span className="ws-check-word">{state}</span>
		</li>
	);
}

/** One line under the rows: what happens next. */
function next(rows: readonly PublishRow[]): string {
	const bad = rows.find((r) => r.state === "failed");
	if (rows.every((r) => r.state === "done")) return "Merged. Cloudflare is deploying it now.";
	if (bad?.id === "checks" && !bad.closed) return "The PR stays open until checks pass.";
	if (bad) return "Retry goes on from the row that failed.";
	return rows[2]?.state === "done" ? "You can leave this page. Auto-merge finishes on GitHub." : "";
}

interface Props {
	view: PostView;
	git: GitState | null;
	finish: Finish;
	publishing: Publishing;
	/** Why nothing can be published now, or null. */
	off: string | null;
	onBack(): void;
}

export function PublishPane({ view, git, finish, publishing, off, onBack }: Props) {
	const { rows, busy, error, said, start, reload } = publishing;
	const { preflight, gate } = finish;
	const failing = failed(preflight.rows);
	const published = rows?.length ? rows : null;
	const url = `${SITE_ORIGIN}/blog/${view.slug}`;
	return (
		<div className="ws-publish">
			<h1>{cleanField(view.title ?? "") || view.slug}</h1>
			{error && (
				<p role="alert" className="ws-problem">
					{error}
				</p>
			)}
			{published ? (
				<>
					<ol className="ws-publish-rows" aria-label="Publish progress">
						{published.map((row) => (
							<Row key={row.id} row={row} retry={busy || off ? null : start} />
						))}
					</ol>
					<p>
						{next(published)}
						{published.every((r) => r.state === "done") && (
							<>
								{" "}
								<a href={url} target="_blank" rel="noreferrer">
									{url.replace("https://", "")}
								</a>
							</>
						)}
					</p>
				</>
			) : rows === null ? (
				error ? (
					<button type="button" className="ws-button" onClick={reload}>
						Retry
					</button>
				) : (
					<p role="status">Checking where this post is…</p>
				)
			) : failing.length ? (
				<>
					<h2>Not ready to publish</h2>
					<ul className="ws-publish-rows">
						<PreflightRows rows={failing} />
					</ul>
					<button type="button" className="ws-button" disabled={off !== null} onClick={onBack}>
						Back to Finish
					</button>
				</>
			) : (
				<>
					<Plan view={view} git={git} />
					<div className="ws-publish-go">
						<button type="button" className={gate || off ? "ws-button ws-button--primary ws-button--publish" : "ws-button ws-button--primary ws-button--publish ws-button--glow"} aria-describedby="ws-publish-note" disabled={gate !== null || off !== null} onClick={start}>
							Publish
						</button>
						<p id="ws-publish-note">{off ?? gate ?? ""}</p>
						{preflight.links && "error" in preflight.links && (
							<button type="button" className="ws-button" onClick={preflight.recheck}>
								Check the links again
							</button>
						)}
					</div>
				</>
			)}
			{/* Only a row that ended is said, once each (REQ-86). */}
			<div role="log" aria-live="polite" aria-label="Publish updates" className="ws-announce">
				{said.map(({ id, text }) => (
					<p key={id}>{text}</p>
				))}
			</div>
		</div>
	);
}
