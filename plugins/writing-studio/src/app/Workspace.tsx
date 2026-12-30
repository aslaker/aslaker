import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { FIELDS } from "../server/types.ts";
import { agentsOf, sendNotice } from "../shared/agents.ts";
import { cantSave, commitCount, type GitState } from "../shared/badge.ts";
import { cleanField } from "../shared/front-matter.ts";
import {
	filesOfStep,
	GATES,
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
import { AgentRail } from "./AgentRail.tsx";
import { getPost, restoreVersion } from "./api.ts";
import { editedFiles, fieldOf, lineEnding, textOf, type Editing } from "./editing.ts";
import { MarkdownEditor, Toolbar } from "./Editor.tsx";
import { FinishForm, PreflightPanel } from "./Finish.tsx";
import { useGit } from "./git.tsx";
import { History, type Restoring } from "./History.tsx";
import { useLeaveGuard, useLoad } from "./hooks.ts";
import { CopyCommand, CopyStart, FrontMatterError, LoadError, ProvenanceLine, TopBar, useBadge } from "./parts.tsx";
import { PublishPane } from "./Publish.tsx";
import { ReviseLayer } from "./Revise.tsx";
import { ShapeCard } from "./ShapeCard.tsx";
import { useAgents, type Agents } from "./useAgents.ts";
import { useCards, type Cards } from "./useCards.ts";
import { useEditing, type PostEditing } from "./useEditing.ts";
import { useFinish, type Finish } from "./useFinish.ts";
import { usePublish, type Publishing } from "./usePublish.ts";
import { VersionPreview, VersionStrip } from "./VersionStrip.tsx";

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

/** The gate as the page shows it: an emptied title isn't in any file, and still counts (REQ-36.3). */
const gateOf = (step: Step, editing: Editing) =>
	step === "shape" && FIELDS.some((f) => !cleanField(fieldOf(editing, f))) ? GATES.shape : unmetGate(step, editedFiles(editing));

/** Who entering Shape sends the post to (REQ-54). "" until the settings are known. */
const shapeNotice = ({ thread }: Agents) => (thread ? sendNotice(agentsOf("shape"), thread.settings) : "");

interface FooterProps {
	post: PostEditing;
	step: Step;
	blocked: boolean;
	agents: Agents;
	replying: boolean;
	/** Finish's own gate: what the page and the server both check. */
	finish?: Finish;
}

function StepFooter({ post, step, blocked, agents, replying, finish }: FooterProps) {
	const { git } = useGit();
	const next = STEPS[STEPS.indexOf(step) + 1];
	if (!next) return null;
	const { view } = post.editing;
	const gate = finish ? finish.gate : gateOf(step, post.editing);
	const commits = post.dirty || Boolean(git?.dirty) || (view.stage !== null && stageAfter(view.stage, next) !== view.stage);
	// The push of Finish's fields waits for the publish (REQ-11).
	const move = () => (finish ? (commits ? "Saves these fields as 1 commit" : "The step is kept until your next save") : git ? [moveNote(git, commits), next === "shape" && shapeNotice(agents)].filter(Boolean).join(" · ") : "");
	const note = replying ? "You can move on once the agents are done, or stop them" : gate ?? (blocked ? "Can't save yet" : move());
	return (
		<footer className="ws-footer">
			<p id="ws-gate">{note}</p>
			<button
				type="button"
				className="ws-button ws-button--primary"
				aria-describedby="ws-gate"
				disabled={gate !== null || blocked || replying || post.busy || post.theirs !== null}
				onClick={() => void post.step(next)}
			>
				Move to {STEP_NAMES[next]} →
			</button>
		</footer>
	);
}

/** The length, what just happened, and Save. */
const StatusBar = ({ post, text }: { post: PostEditing; text: string }) => (
	<div className="ws-status">
		<span>{lengthText(text)}</span>
		<span role="status" className="ws-note">
			{post.note}
		</span>
		<button type="button" className="ws-button" aria-keyshortcuts="Meta+S" disabled={post.busy || post.theirs !== null} onClick={() => void post.save()}>
			Save <span className="ws-mono">⌘S</span>
		</button>
	</div>
);

/** Finish: fields in the pane, and the preflight where the agents were. */
function FinishPost({ post, agents, finish, onRetry }: { post: PostEditing; agents: Agents; finish: Finish; onRetry(): void }) {
	const { view } = post.editing;
	const badge = useBadge({ slug: view.slug, unsaved: post.dirty });
	const blocked = badge !== null && cantSave(badge);
	return (
		<main className="ws-pane">
			<SaveProblem post={post} unsaved={post.dirty} onRetry={onRetry} />
			<Conflict post={post} />
			<div className="ws-scroll">
				<div className="ws-finish">
					<div className="ws-finish-form">
						<LiveBanner post={view} />
						<PostError post={view} />
						<PostHeading post={view} />
						<FinishForm post={post} finish={finish} thread={agents.thread} blocked={blocked || post.busy || post.theirs !== null} />
					</div>
					<PreflightPanel preflight={finish.preflight} />
				</div>
			</div>
			<StatusBar post={post} text={textOf(post.editing, "post.md")} />
			<StepFooter post={post} step="finish" blocked={blocked} agents={agents} replying={finish.suggestions.asking} finish={finish} />
		</main>
	);
}

function PublishPost({ post, finish, publishing, onRetry }: { post: PostEditing; finish: Finish; publishing: Publishing; onRetry(): void }) {
	const { git } = useGit();
	const { view } = post.editing;
	const badge = useBadge({ slug: view.slug, unsaved: post.dirty });
	const off = badge && cantSave(badge) ? badge.text : post.theirs ? "Choose between your edits and the files on disk first" : post.busy ? "The post is being saved" : null;
	return (
		<main className="ws-pane">
			<SaveProblem post={post} unsaved={post.dirty} onRetry={onRetry} />
			<Conflict post={post} />
			<div className="ws-scroll">
				<PublishPane view={view} git={git} finish={finish} publishing={publishing} off={off} onBack={() => void post.step("finish")} />
				<p role="status" className="ws-note ws-publish-note">
					{post.note}
				</p>
			</div>
		</main>
	);
}

interface EditProps {
	post: PostEditing;
	step: Step;
	agents: Agents;
	cards: Cards;
	/** The text is being replaced: Adam can't type in it for now. */
	locked: boolean;
	onRetry(): void;
}

function EditPost({ post, step, agents, cards, locked, onRetry }: EditProps) {
	const [active, setActive] = useState<EditorView | null>(null);
	const [source, setSource] = useState(false);
	const [opened, setOpened] = useState<number | null>(null);
	const { editing } = post;
	const { view } = editing;
	const version = step === "draft" ? view.versions.find((v) => v.n === opened) : undefined;
	const files = filesOfStep(step, view.files);
	const main = files[0]!;
	const badge = useBadge({ slug: view.slug, unsaved: post.dirty });
	const onActive = useCallback((editor: EditorView, why: "mounted" | "focused" | "gone") => {
		setActive((now) => (why === "focused" ? editor : why === "mounted" ? (now ?? editor) : now === editor ? null : now));
	}, []);
	const onLayout = useRef<(() => void) | null>(null);
	// After a card is gone, so is the button that had the focus.
	const { left } = cards;
	const seen = useRef(left);
	useEffect(() => {
		if (seen.current === left || locked) return;
		seen.current = left;
		active?.focus();
	}, [left, locked, active]);
	const revising = step === "revise" && main === "post.md";
	const blocked = badge !== null && cantSave(badge);
	const off = blocked ? badge.text : post.theirs ? "Choose between your edits and the files on disk first" : post.busy || locked ? "The post is being saved" : agents.thread ? null : agents.error;
	return (
		<main className={revising ? "ws-pane ws-pane--cards" : "ws-pane"}>
			<Toolbar view={locked || version ? null : active} source={source} onSource={setSource} />
			<SaveProblem post={post} unsaved={post.dirty} onRetry={onRetry} />
			<Conflict post={post} />
			{revising && cards.error && (
				<p role="alert" className="ws-line ws-line--danger">
					{cards.error}
				</p>
			)}
			{step === "draft" && <VersionStrip versions={view.versions} open={version ? opened : null} onOpen={setOpened} drafting={agents.drafting} />}
			<div className="ws-scroll">
				<div className="ws-column">
					<LiveBanner post={view} />
					<PostError post={view} />
					<PostHeading post={view} />
					{step === "shape" && <ShapeCard post={post} agents={agents} />}
					{step === "draft" && !agents.drafting && view.files["post.md"] === undefined && (
						<p className="ws-notice">No draft yet. Ask the Drafter for v1 in the rail. The seed is below.</p>
					)}
					{version && <VersionPreview slug={view.slug} version={version} onClose={() => setOpened(null)} />}
					{files.map((name) => (
						<section key={name} className="ws-file" hidden={version !== undefined}>
							{files.length > 1 && <h2 className="ws-mono">{name}</h2>}
							<MarkdownEditor
								text={textOf(editing, name)}
								generation={post.generation}
								lineSeparator={lineEnding(editing.parts[name])}
								label={name}
								empty={`${name} has no text yet.`}
								source={source}
								readOnly={locked}
								onChange={(text) => post.type(name, text)}
								onActive={onActive}
								onLayout={revising ? () => onLayout.current?.() : undefined}
							/>
							{revising && <ReviseLayer view={active} editing={editing} cards={cards} thread={agents.thread} off={off} onLayout={onLayout} tell={post.tell} />}
						</section>
					))}
				</div>
			</div>
			<StatusBar post={post} text={textOf(editing, main)} />
			<StepFooter post={post} step={step} blocked={blocked} agents={agents} replying={agents.replying || cards.asking} />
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
	const { git, refresh, take } = useGit();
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
	const agents = useAgents(view.slug, editable ? step : null, post);
	const cards = useCards(view.slug, editable && step === "revise", post);
	const last = step === "finish" || step === "publish";
	const finish = useFinish(view.slug, editable && last, post);
	const publishing = usePublish(view.slug, editable && step === "publish", post, finish.preflight.recheck);
	const replying = agents.replying || cards.asking || finish.suggestions.asking;
	const { ask } = agents;
	// Asked once each time this page enters Shape, so a reload never asks again (REQ-36).
	const { enteredShape } = post;
	const askedFor = useRef(enteredShape);
	useEffect(() => {
		if (askedFor.current === enteredShape) return;
		askedFor.current = enteredShape;
		void ask({ opening: true });
	});
	// Adam's text in a card is only in this tab.
	useLeaveGuard(editable && (post.dirty || cards.typed), post.unkept || cards.typed);
	const badge = useBadge({ slug: view.slug, unsaved: editable ? post.dirty : undefined });
	const [restoringNow, setRestoringNow] = useState(false);
	const restoring: Restoring = {
		off: !writable
			? view.readOnly
				? readOnlyText(view.readOnly)
				: "Read-only"
			: badge && cantSave(badge)
				? badge.text
				: replying
					? "An agent is still replying. Stop it, or wait until it's done"
					: post.theirs
						? "Choose between your edits and the files on disk first"
						: post.busy || cards.saving
							? "The post is being saved"
							: null,
		unsaved: post.dirty || Boolean(git?.dirty),
		async run(sha) {
			setRestoringNow(true);
			try {
				const result = await post.withEdits((edits) => restoreVersion(view.slug, edits, sha));
				if (!result) throw new Error("the post changed or was being saved. Check it, then try again");
				take(result.state);
				post.tell(result.sha ? `Restored as ${result.sha.slice(0, 7)}` : "");
				return result.sha ?? null;
			} finally {
				setRestoringNow(false);
			}
		},
	};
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
				// Publish has nothing to type in, and a save there could push before the publish does.
				onSave={editable && (step !== "publish" || post.dirty) ? () => void post.save() : undefined}
				moves={
					editable
						? { back: (to) => void post.step(to), busy: post.busy || post.theirs !== null || replying, pushes: pushesOf(git, post.dirty), shapeNotice: shapeNotice(agents) }
						: undefined
				}
			>
				<History post={view} restoring={restoring} />
			</TopBar>
			<div className="ws-workspace">
				{editable && step === "finish" ? (
					<FinishPost post={post} agents={agents} finish={finish} onRetry={onRetry} />
				) : editable && step === "publish" ? (
					<PublishPost post={post} finish={finish} publishing={publishing} onRetry={onRetry} />
				) : editable ? (
					<EditPost key={step} post={post} step={step} agents={agents} cards={cards} locked={agents.locked || cards.saving !== null || restoringNow} onRetry={onRetry} />
				) : (
					<ReadOnlyPost post={view} note={post.note} />
				)}
				{/* No agent talks in the last two steps: the preflight and the publish have the room. */}
				{!(editable && last) && (
					<AgentRail
						agents={agents}
						step={editable ? step : null}
						readOnly={editable ? undefined : view.readOnly ? readOnlyText(view.readOnly) : "Fix the post first"}
						blocked={post.busy || post.theirs !== null}
					/>
				)}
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
