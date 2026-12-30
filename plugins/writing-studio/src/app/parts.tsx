// Pieces the post list and the post workspace share.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import {
	GATES,
	provenanceText,
	relativeTime,
	sourceName,
	startCommand,
	STEP_NAMES,
	STEPS,
	type PostRow,
	type Provenance,
	type Step,
} from "../shared/post.ts";
import { badgeState, cantSave, commitCount, type BadgeState, type GitState } from "../shared/badge.ts";
import { settingText, type AgentSetting } from "../shared/agents.ts";
import { useGit } from "./git.tsx";
import { LIST_URL, linkTo, useShortcuts } from "./hooks.ts";

const KNOWN_AGENTS = ["drafter", "clio", "editor", "skeptic"];

/** The author color for a source. Outside agents such as Duet share one. */
function sourceTone(p: Provenance | null) {
	if (!p || p.kind === "outside") return "unlabeled";
	if (p.kind === "human") return "human";
	const agent = p.author.toLowerCase();
	return KNOWN_AGENTS.includes(agent) ? agent : "outside-agent";
}

/** A colored dot and the name it stands for, always together (REQ-87). */
export function Chip({ tone, children }: { tone: string; children: string }) {
	return (
		<span className="ws-chip">
			<span aria-hidden="true" className={`ws-dot ws-dot--${tone}`} />
			{children}
		</span>
	);
}

export const SourceChip = ({ provenance }: { provenance: Provenance | null }) => (
	<Chip tone={sourceTone(provenance)}>{sourceName(provenance)}</Chip>
);

export const When = ({ at }: { at: string }) => (
	<time dateTime={at} title={new Date(at).toLocaleString()}>
		{relativeTime(at)}
	</time>
);

/** "Planted by Duet · 2 days ago" */
export const ProvenanceLine = ({ provenance }: { provenance: Provenance | null }) => (
	<p className="ws-provenance">
		{provenanceText(provenance)}
		{provenance && (
			<>
				{" · "}
				<When at={provenance.at} />
			</>
		)}
	</p>
);

export function FrontMatterError({ error }: { error: NonNullable<PostRow["frontMatterError"]> }) {
	return (
		<p className="ws-field-error">
			<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
				<circle cx="8" cy="8" r="6.2" />
				<path d="M8 4.5v4.2M8 11v.2" />
			</svg>
			<span>
				<span className="ws-mono">{error.field}</span>: {error.message}
			</span>
		</p>
	);
}

/** `/start-writing <slug>` with a copy button. */
export const CopyStart = ({ slug }: { slug: string }) => <CopyCommand command={startCommand(slug)} />;

/** A command with a copy button. It stays as text, so it can be copied by hand. */
export function CopyCommand({ command }: { command: string }) {
	const [result, setResult] = useState<"" | "Copied" | "Couldn't copy. Select the command instead.">("");
	useEffect(() => {
		if (result !== "Copied") return;
		const timer = setTimeout(() => setResult(""), 1600);
		return () => clearTimeout(timer);
	}, [result]);

	async function copy() {
		try {
			await navigator.clipboard.writeText(command);
			setResult("Copied");
		} catch {
			setResult("Couldn't copy. Select the command instead.");
		}
	}
	return (
		<div className="ws-copy">
			<code>{command}</code>
			<button type="button" className="ws-button" aria-label={`Copy ${command}`} onClick={copy}>
				Copy
			</button>
			<span role="status" className="ws-copy-result">
				{result}
			</span>
		</div>
	);
}

/** A message with its `commands` and `files` set as code. */
export const Coded = ({ children }: { children: string }) => (
	<>{children.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>
);

/** An agent's setting, in mono and never in its color (REQ-50). */
export const Setting = ({ setting, file }: { setting: AgentSetting; file?: string }) => (
	<span className="ws-setting" title={file && `Set in ${file}`}>
		{settingText(setting)}
	</span>
);

/** Closes on Escape, and gives focus back to what opened it. */
function useEscape(open: boolean, close: () => void, trigger: RefObject<HTMLElement | null>) {
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			close();
			trigger.current?.focus();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open, close, trigger]);
}

const PR_STATE = { draft: "draft", ready: "ready, auto-merge on", merged: "merged" };

/** Branch, PR, last push and unpushed commits. */
function GitDetails({ git }: { git: GitState }) {
	const { branch, pr, lastPush, unpushed, worktreePost } = git;
	return (
		<dl className="ws-facts">
			<dt>Branch</dt>
			<dd className="ws-mono">{branch ?? "none (detached HEAD)"}</dd>
			{worktreePost !== null && (
				<>
					<dt>PR</dt>
					<dd>
						{pr ? (
							<>
								<a className="ws-mono" href={pr.url} target="_blank" rel="noreferrer">
									#{pr.number}
								</a>{" "}
								{PR_STATE[pr.state]}
							</>
						) : (
							"none yet"
						)}
					</dd>
					<dt>Last push</dt>
					<dd>{lastPush ? <When at={lastPush} /> : "never"}</dd>
					<dt>Unpushed</dt>
					<dd>{commitCount(unpushed)}</dd>
				</>
			)}
		</dl>
	);
}

function badgeHelp({ id, reason }: BadgeState, git: GitState): string | undefined {
	if (id === "wrong-post") return `This worktree can only write ${git.worktreePost}. To write this post, start its own worktree:`;
	if (id === "not-blog-branch") return "The studio only writes a post on its own branch, blog/<slug>. Start a worktree for the post you want to write.";
	return reason;
}

interface BadgeProps {
	/** The open post, if any. */
	slug?: string;
	/** The page has edits no commit has. Undefined on a page without an editor: then the buffer counts. */
	unsaved?: boolean;
	/** Retries a blocked save. Without it, Retry reads git's state again. */
	onRetry?: () => void;
}

export function useBadge({ slug, unsaved }: Pick<BadgeProps, "slug" | "unsaved">): BadgeState | null {
	const { git } = useGit();
	return git && badgeState({ git, slug, unsaved: git.dirty || (unsaved ?? git.buffered) });
}

/** The save badge: exactly one of the 13 states, or "Checking git…" until the first answer (REQ-26, REQ-27). */
export function Badge({ slug, unsaved, onRetry }: BadgeProps) {
	const { git, problem, retry, refresh, sync, announce } = useGit();
	const badge = useBadge({ slug, unsaved });
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const wrapper = useRef<HTMLDivElement>(null);
	const id = useId();
	useEscape(open, () => setOpen(false), trigger);
	useEffect(() => {
		if (!open) return;
		const onDown = (e: PointerEvent) => {
			if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", onDown);
		return () => document.removeEventListener("pointerdown", onDown);
	}, [open]);

	const text = badge?.text ?? "Checking git…";
	const blocked = badge !== null && cantSave(badge);
	useEffect(() => announce(text, blocked), [announce, text, blocked]);
	const help = badge && git && badgeHelp(badge, git);
	return (
		<div className="ws-badge-wrap" ref={wrapper}>
			{!badge || !git ? (
				<span aria-hidden="true" className="ws-badge">
					<span className="ws-spinner" />
					{text}
				</span>
			) : (
				<button
					type="button"
					ref={trigger}
					className={badge.dot === "danger" ? "ws-badge ws-badge--blocked" : "ws-badge"}
					aria-expanded={open}
					aria-controls={open ? id : undefined}
					onClick={() => setOpen(!open)}
				>
					<span aria-hidden="true" className={badge.dot === "spinner" ? "ws-spinner" : `ws-dot ws-dot--${badge.dot}`} />
					{text}
				</button>
			)}
			{badge?.retry && (
				<button type="button" className="ws-button" onClick={() => (blocked ? (onRetry ?? refresh)() : void retry())}>
					Retry
				</button>
			)}
			{open && badge && git && (
				<div id={id} role="dialog" aria-label="Save status" className="ws-popover">
					{help && <p>{help}</p>}
					{badge.fix && <CopyCommand command={badge.fix} />}
					{git.unavailable === null && <GitDetails git={git} />}
					{problem && <p className="ws-problem">{problem}</p>}
					{canSync(git) && (
						<button type="button" className="ws-button" disabled={git.pushing} onClick={() => void sync()}>
							Sync now
						</button>
					)}
				</div>
			)}
		</div>
	);
}

const canSync = (git: GitState | null): git is GitState =>
	git !== null && git.unavailable === null && !git.blocked && git.worktreePost !== null;

function SyncButton() {
	const { git, sync } = useGit();
	return (
		<button type="button" className="ws-button" aria-keyshortcuts="Meta+Shift+S" title="Push the branch (⌘⇧S)" disabled={!canSync(git) || git.pushing} onClick={() => void sync()}>
			<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
				<path d="M13.5 6A6 6 0 0 0 3 4.5L1.5 6M2.5 10A6 6 0 0 0 13 11.5L14.5 10M1.5 2.5V6H5M14.5 13.5V10H11" />
			</svg>
			<span className="ws-wide-label">Sync</span>
		</button>
	);
}

/** What a post that can be written lets the stepper do. */
export interface StepMoves {
	/** Goes back to an earlier step. */
	back(step: Step): void;
	busy: boolean;
	/** "pushes 2 commits", or "". */
	pushes: string;
	/** Where going back to Shape sends the post: its agents are asked again. "" until the settings are known. */
	shapeNotice: string;
}

/** Where the post is in the six steps. Done steps go back; future ones only say what they need. */
function Stepper({ step, moves }: { step: Step | null; moves?: StepMoves }) {
	const id = useId();
	const at = step ? STEPS.indexOf(step) : -1;
	const content = (s: Step, i: number) => (
		<>
			<span className="ws-step-mark">
				{i < at ? (
					<svg width="10" height="10" viewBox="0 0 10 10" role="img" aria-label="Done" fill="none" stroke="currentColor" strokeWidth="1.8">
						<path d="M1.5 5.5 4 8l4.5-6" />
					</svg>
				) : (
					i + 1
				)}
			</span>
			<span className="ws-step-name">{STEP_NAMES[s]}</span>
		</>
	);
	return (
		<ol className="ws-stepper" aria-label="Steps">
			{STEPS.map((s, i) => {
				const className = i < at ? "ws-step ws-step--done" : "ws-step";
				if (!moves || at === -1 || i === at) {
					return (
						<li key={s} aria-current={i === at ? "step" : undefined} className={className}>
							{content(s, i)}
						</li>
					);
				}
				const back = i < at;
				const tip = back ? [`Back to ${STEP_NAMES[s]}`, moves.pushes, s === "shape" && moves.shapeNotice].filter(Boolean).join(" · ") : GATES[STEPS[i - 1] as keyof typeof GATES];
				return (
					<li key={s} className="ws-tip">
						<button
							type="button"
							className={className}
							// Not `disabled`: the gate has to show on focus too.
							aria-disabled={back ? moves.busy : true}
							aria-describedby={`${id}-${s}`}
							onClick={() => back && !moves.busy && moves.back(s)}
						>
							{content(s, i)}
						</button>
						<span role="tooltip" id={`${id}-${s}`} className="ws-tip-text">
							{tip}
						</span>
					</li>
				);
			})}
		</ol>
	);
}

interface TopBarProps extends BadgeProps {
	title?: string;
	step?: Step | null;
	moves?: StepMoves;
	/** ⌘S. Without it, the key does nothing. */
	onSave?: () => void;
	children?: ReactNode;
}

export function TopBar({ title, step, moves, onSave, children, ...badge }: TopBarProps) {
	const { git, sync } = useGit();
	useShortcuts({ save: onSave, sync: () => canSync(git) && !git.pushing && void sync() });
	return (
		<header className="ws-topbar">
			<a className="ws-home" {...linkTo(LIST_URL)}>
				Writing Studio
			</a>
			{title !== undefined && (
				<span className="ws-topbar-title" title={title}>
					{title}
				</span>
			)}
			{step !== undefined && <Stepper step={step} moves={moves} />}
			<div className="ws-topbar-end">
				<Badge {...badge} />
				<SyncButton />
				{children}
			</div>
		</header>
	);
}

/**
 * The History button and its drawer. The button works on every post,
 * read-only ones included; ST-5 fills the drawer with the post's commits.
 */
export function History({ slug }: { slug: string }) {
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const closeButton = useRef<HTMLButtonElement>(null);
	useEscape(open, () => setOpen(false), trigger);
	useEffect(() => {
		if (open) closeButton.current?.focus();
	}, [open]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() !== "h" || e.metaKey || e.ctrlKey || e.altKey) return;
			if (e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]")) return;
			setOpen(!open);
			if (open) trigger.current?.focus();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open]);
	return (
		<>
			<button type="button" ref={trigger} className="ws-button" aria-expanded={open} aria-keyshortcuts="H" onClick={() => setOpen(!open)}>
				<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
					<circle cx="8" cy="8" r="6.2" />
					<path d="M8 4.5V8l2.5 1.5" />
				</svg>
				<span className="ws-wide-label">History</span>
			</button>
			{open && (
				<aside role="dialog" aria-label="History" className="ws-drawer">
					<div className="ws-drawer-head">
						<h2>History</h2>
						<button
							type="button"
							ref={closeButton}
							className="ws-button"
							onClick={() => {
								setOpen(false);
								trigger.current?.focus();
							}}
						>
							Close
						</button>
					</div>
					<p>
						The commits that touch <span className="ws-mono">posts/{slug}/</span> will show here once ST-5 ships.
					</p>
				</aside>
			)}
		</>
	);
}

export function LoadError({ heading, message, retry }: { heading: string; message: string; retry: () => void }) {
	return (
		<div role="alert" className="ws-alert">
			<div>
				<h1>{heading}</h1>
				<p>{message}</p>
			</div>
			<button type="button" className="ws-button" onClick={retry}>
				Retry
			</button>
		</div>
	);
}
