import { useCallback, useEffect, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { cantSave, commitCount, type GitState } from "../shared/badge.ts";
import {
	filesOfStep,
	lengthText,
	POST_FILES,
	readOnlyText,
	stageAfter,
	STEP_NAMES,
	STEPS,
	unmetGate,
	type PostView,
	type Step,
} from "../shared/post.ts";
import { getPost } from "./api.ts";
import { editedFiles, lineEnding, textOf } from "./editing.ts";
import { MarkdownEditor, Toolbar } from "./Editor.tsx";
import { useGit } from "./git.tsx";
import { useLeaveGuard, useLoad } from "./hooks.ts";
import { CopyCommand, CopyStart, FrontMatterError, History, LoadError, ProvenanceLine, TopBar, useBadge } from "./parts.tsx";
import { useEditing, type PostEditing } from "./useEditing.ts";

const AGENTS = ["Drafter", "Clio", "Editor", "Skeptic"];

/** The four agents, all off for now: on a read-only post because of it, on this worktree's until ST-4. */
function AgentRail({ reason }: { reason: string }) {
	return (
		<aside aria-label="Agents" className="ws-rail">
			<h2>Agents</h2>
			<div className="ws-agents">
				{AGENTS.map((name) => (
					// The tooltip is on the wrapper too: some browsers show none for a disabled button.
					<span key={name} title={reason}>
						<button type="button" className="ws-button" disabled title={reason} aria-describedby="ws-agents-reason">
							<span aria-hidden="true" className={`ws-dot ws-dot--${name.toLowerCase()}`} />
							{name}
						</button>
					</span>
				))}
			</div>
			<p id="ws-agents-reason">{reason}</p>
		</aside>
	);
}

/** Where to fix the post's error: the file it names, the file with the bad field, or null for the folder itself. */
function errorFile({ file, frontMatterError }: PostView): string | null {
	const field = frontMatterError?.field ?? "";
	if ((POST_FILES as readonly string[]).includes(field)) return field;
	return field.startsWith("folder") ? null : file;
}

/** True when the editor shows the raw file: any error, unless it's in a file beside the one shown. */
function showsRaw(post: PostView) {
	const at = errorFile(post);
	return post.frontMatterError !== undefined && (at === null || at === post.file);
}

/** The post's text, read-only: another worktree's post, or a raw file to fix by hand. */
function ReadOnlyText({ post }: { post: PostView }) {
	const raw = showsRaw(post);
	const text = raw ? (post.file && post.files[post.file]) : post.body.trim();
	// Without a file there's nothing to show; the error above says so.
	if (!post.file || text === undefined || text === null) return null;
	return (
		<textarea
			className={raw ? "ws-editor ws-editor--raw" : "ws-editor"}
			aria-label={raw ? `${post.file}, raw file` : post.file}
			readOnly
			spellCheck={false}
			rows={text.split("\n").length + 1}
			placeholder={`${post.file} has no text yet.`}
			value={text}
		/>
	);
}

const LiveBanner = ({ post }: { post: PostView }) =>
	post.stage === "published" && (
		<p className="ws-notice">This post is live. Saving changes the live post once the PR merges.</p>
	);

function PostError({ post }: { post: PostView }) {
	if (!post.frontMatterError) return null;
	return (
		<div role="alert" className="ws-alert">
			<div>
				<FrontMatterError error={post.frontMatterError} />
				<p>
					Fix it in posts/{post.slug}/{errorFile(post)}.
					{showsRaw(post) && post.file && post.files[post.file] !== undefined && ` This is the raw ${post.file}.`}
				</p>
			</div>
		</div>
	);
}

const PostHeading = ({ post }: { post: PostView }) => (
	<>
		<h1>{post.title ?? (post.seed ? <em>{post.seed}</em> : "Untitled")}</h1>
		<div className="ws-meta">
			<span>{post.stage ?? "no stage"}</span>
			<ProvenanceLine provenance={post.provenance} />
		</div>
	</>
);

function ReadOnlyPost({ post, note }: { post: PostView; note: string }) {
	const { readOnly } = post;
	return (
		<main className="ws-pane">
			<div className="ws-scroll">
				<div className="ws-column">
					{readOnly && (
						<div className="ws-notice">
							{readOnly.reason === "no-git" ? (
								<p>You can read this post here, but not change it: the studio isn't running in a git worktree.</p>
							) : (
								<>
									<p>You can read this post here, but not change it. To write it, start its own worktree:</p>
									<CopyStart slug={post.slug} />
								</>
							)}
						</div>
					)}
					<LiveBanner post={post} />
					<PostError post={post} />
					<PostHeading post={post} />
					<p role="status" className="ws-note">
						{note}
					</p>
					<ReadOnlyText post={post} />
				</div>
			</div>
		</main>
	);
}

/** Why saving doesn't work now, and that nothing typed is lost (REQ-24.1). */
function SaveProblem({ post, unsaved, onRetry }: { post: PostEditing; unsaved: boolean; onRetry(): void }) {
	const badge = useBadge({ slug: post.editing.view.slug, unsaved });
	const blocked = badge && cantSave(badge) ? badge : null;
	if (!blocked && !post.error) return null;
	return (
		<div role="alert" className="ws-line ws-line--danger">
			<p>
				{blocked ? `${blocked.text}. ${blocked.reason ?? ""} ` : `Not saved: ${post.error}. `}
				Your edits stay in this tab.
			</p>
			{blocked?.fix && <CopyCommand command={blocked.fix} />}
			<button type="button" className="ws-button" disabled={post.busy} onClick={onRetry}>
				Retry
			</button>
		</div>
	);
}

/** The files changed outside while there are unsaved edits (REQ-31). */
function Conflict({ post }: { post: PostEditing }) {
	if (!post.theirs) return null;
	return (
		<div role="alert" className="ws-line">
			<p>The files changed outside the studio, and you have unsaved edits. Keep mine saves yours over the version on disk.</p>
			<button type="button" className="ws-button" disabled={post.busy} onClick={() => void post.keepMine()}>
				Keep mine
			</button>
			<button type="button" className="ws-button" disabled={post.busy} onClick={() => void post.loadTheirs()}>
				Load theirs
			</button>
		</div>
	);
}

/** What moving on will push. It never promises a commit that won't be made. */
export function moveNote(git: GitState, commits: boolean): string {
	const n = git.unpushed + (commits ? 1 : 0);
	const open = git.pr !== null && git.pr.state !== "merged";
	const push = n === 0 ? "" : `Pushes ${commitCount(n)} ${open ? `to PR #${git.pr!.number}` : "and opens a draft PR"}`;
	return [push, commits ? "" : "The step is kept until your next save"].filter(Boolean).join(" · ");
}

function StepFooter({ post, step, blocked }: { post: PostEditing; step: Step; blocked: boolean }) {
	const { git } = useGit();
	const next = STEPS[STEPS.indexOf(step) + 1];
	if (!next) return null;
	const { view } = post.editing;
	const gate = unmetGate(step, editedFiles(post.editing));
	const commits = post.dirty || Boolean(git?.dirty) || (view.stage !== null && stageAfter(view.stage, next) !== view.stage);
	const note = gate ?? (blocked ? "Can't save yet" : git ? moveNote(git, commits) : "");
	return (
		<footer className="ws-footer">
			<p id="ws-gate">{note}</p>
			<button
				type="button"
				className="ws-button ws-button--primary"
				aria-describedby="ws-gate"
				disabled={gate !== null || blocked || post.busy || post.theirs !== null}
				onClick={() => void post.step(next)}
			>
				Move to {STEP_NAMES[next]} →
			</button>
		</footer>
	);
}

function EditPost({ post, step, onRetry }: { post: PostEditing; step: Step; onRetry(): void }) {
	const [active, setActive] = useState<EditorView | null>(null);
	const [source, setSource] = useState(false);
	const { editing } = post;
	const { view } = editing;
	const files = filesOfStep(step, view.files);
	const main = files[0]!;
	const badge = useBadge({ slug: view.slug, unsaved: post.dirty });
	const onActive = useCallback((editor: EditorView, why: "mounted" | "focused" | "gone") => {
		setActive((now) => (why === "focused" ? editor : why === "mounted" ? (now ?? editor) : now === editor ? null : now));
	}, []);
	return (
		<main className="ws-pane">
			<Toolbar view={active} source={source} onSource={setSource} />
			<SaveProblem post={post} unsaved={post.dirty} onRetry={onRetry} />
			<Conflict post={post} />
			<div className="ws-scroll">
				<div className="ws-column">
					<LiveBanner post={view} />
					<PostError post={view} />
					{step === "shape" && (
						<p className="ws-notice">
							The title, point and audience fields arrive with ST-4. Until then, set them in the front matter of posts/{view.slug}/{main}.
						</p>
					)}
					<PostHeading post={view} />
					{files.map((name) => (
						<section key={`${name}-${post.generation}`} className="ws-file">
							{files.length > 1 && <h2 className="ws-mono">{name}</h2>}
							<MarkdownEditor
								text={textOf(editing, name)}
								lineSeparator={lineEnding(editing.parts[name])}
								label={name}
								empty={`${name} has no text yet.`}
								source={source}
								onChange={(text) => post.type(name, text)}
								onActive={onActive}
							/>
						</section>
					))}
				</div>
			</div>
			<div className="ws-status">
				<span>{lengthText(textOf(editing, main))}</span>
				<span role="status" className="ws-note">
					{post.note}
				</span>
				<button
					type="button"
					className="ws-button"
					aria-keyshortcuts="Meta+S"
					disabled={post.busy || post.theirs !== null}
					onClick={() => void post.save()}
				>
					Save <span className="ws-mono">⌘S</span>
				</button>
			</div>
			<StepFooter post={post} step={step} blocked={badge !== null && cantSave(badge)} />
		</main>
	);
}

/** Pushes that a step back makes: the waiting commits, and one for unsaved edits. */
function pushesOf(git: GitState | null, dirty: boolean) {
	const n = (git?.unpushed ?? 0) + (dirty || git?.dirty ? 1 : 0);
	return n ? `pushes ${commitCount(n)}` : "";
}

function OpenPost({ loaded }: { loaded: PostView }) {
	const post = useEditing(loaded);
	const { git, refresh } = useGit();
	const { view } = post.editing;
	// Once open for editing, a post stays open: a rebase or a detached HEAD never takes the editor away.
	const [writable, setWritable] = useState(loaded.readOnly === false);
	useEffect(() => {
		if (view.readOnly === false) setWritable(true);
	}, [view.readOnly]);
	// Opened while git had no branch for it, and now it has.
	const mine = git?.worktreePost === view.slug;
	const { reload } = post;
	const locked = Boolean(view.readOnly);
	useEffect(() => {
		if (mine && locked) void reload();
	}, [mine, locked, reload]);

	const editable = writable && (post.dirty || !showsRaw(view));
	const step = view.step ?? "seed";
	useLeaveGuard(editable && post.dirty, post.unkept);
	const onRetry = () => void (post.dirty || post.error ? post.retry() : refresh());
	const unsaved = editable ? post.dirty : undefined;
	return (
		<>
			<TopBar
				title={view.title ?? view.slug}
				step={view.step}
				slug={view.slug}
				unsaved={unsaved}
				onRetry={editable ? onRetry : undefined}
				onSave={editable ? () => void post.save() : undefined}
				moves={
					editable
						? { back: (to) => void post.step(to), busy: post.busy || post.theirs !== null, pushes: pushesOf(git, post.dirty) }
						: undefined
				}
			>
				<History slug={view.slug} />
			</TopBar>
			<div className="ws-workspace">
				{editable ? <EditPost key={step} post={post} step={step} onRetry={onRetry} /> : <ReadOnlyPost post={view} note={post.note} />}
				<AgentRail reason={view.readOnly && !editable ? readOnlyText(view.readOnly) : "Agents arrive with ST-4"} />
			</div>
		</>
	);
}

export function Workspace({ slug }: { slug: string }) {
	const [post, retry] = useLoad(() => getPost(slug));
	if (post.state === "ready") return <OpenPost loaded={post.data} />;
	return (
		<>
			<TopBar title={slug} slug={slug} />
			<main className="ws-list">
				{post.state === "error" ? (
					<LoadError heading={`Couldn't open ${slug}`} message={post.message} retry={retry} />
				) : (
					<div role="status" aria-label="Loading the post">
						{[0, 1, 2, 3, 4, 5].map((n) => (
							<div key={n} className="ws-skeleton" />
						))}
					</div>
				)}
			</main>
		</>
	);
}
