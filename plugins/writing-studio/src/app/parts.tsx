// Pieces the post list and the post workspace share.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import {
	provenanceText,
	readOnlyText,
	relativeTime,
	sourceName,
	startCommand,
	STEP_NAMES,
	STEPS,
	type PostRow,
	type Provenance,
	type ReadOnly,
	type Step,
} from "../shared/post.ts";
import { LIST_URL, linkTo } from "./hooks.ts";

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

/** `/start-writing <slug>` with a copy button. The command stays as text, so it can be copied by hand. */
export function CopyCommand({ slug }: { slug: string }) {
	const command = startCommand(slug);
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

export type BadgeInfo =
	| { state: "checking" }
	| { state: "read-only"; readOnly: ReadOnly; slug?: string }
	| { state: "worktree"; branch: string };

/**
 * The save badge, with the states this page can tell so far: read-only (two
 * reasons), this worktree's post, and checking. Saving brings the rest (ST-3).
 */
export function Badge({ info }: { info: BadgeInfo }) {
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

	const checking = info.state === "checking";
	const readOnly = info.state === "read-only" ? info.readOnly : null;
	const branch = checking ? null : info.state === "read-only" ? info.readOnly.branch : info.branch;
	const text = checking ? "Checking git…" : readOnly ? readOnlyText(readOnly) : branch;
	return (
		<div className="ws-badge-wrap" ref={wrapper}>
			{/* Stays mounted while the badge changes, which is what makes screen readers announce it. */}
			<span role="status" className="ws-announce">
				{text}
			</span>
			{checking ? (
				<span aria-hidden="true" className="ws-badge">
					<span className="ws-spinner" />
					{text}
				</span>
			) : (
				<button
					type="button"
					ref={trigger}
					className={readOnly ? "ws-badge ws-badge--blocked" : "ws-badge"}
					aria-expanded={open}
					aria-controls={open ? id : undefined}
					onClick={() => setOpen(!open)}
				>
					<span aria-hidden="true" className={`ws-dot ws-dot--${readOnly ? "danger" : "unlabeled"}`} />
					{text}
				</button>
			)}
			{open && (
				<div id={id} role="dialog" aria-label="Save status" className="ws-popover">
					{readOnly ? (
						<p>
							{readOnly.reason === "wrong-post"
								? `This worktree can only write ${readOnly.worktreePost}.`
								: "The studio only writes a post on its own branch, blog/<slug>."}
							{info.state === "read-only" && info.slug
								? " To write this post, start its own worktree:"
								: " To write another post, copy its command from the list."}
						</p>
					) : (
						<p>This worktree can write this branch's post. Saving isn't here yet: it arrives with ST-3.</p>
					)}
					{info.state === "read-only" && info.slug && <CopyCommand slug={info.slug} />}
					<dl className="ws-facts">
						<dt>Branch</dt>
						<dd className="ws-mono">{branch ?? "none (detached HEAD)"}</dd>
					</dl>
				</div>
			)}
		</div>
	);
}

/** Where the post is in the six steps. Moving between them arrives with ST-3. */
function Stepper({ step }: { step: Step | null }) {
	const at = step ? STEPS.indexOf(step) : -1;
	return (
		<ol className="ws-stepper" aria-label="Steps">
			{STEPS.map((s, i) => (
				<li key={s} aria-current={i === at ? "step" : undefined} className={i < at ? "ws-step ws-step--done" : "ws-step"}>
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
				</li>
			))}
		</ol>
	);
}

export function TopBar({ title, step, badge, children }: { title?: string; step?: Step | null; badge?: BadgeInfo; children?: ReactNode }) {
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
			{step !== undefined && <Stepper step={step} />}
			<div className="ws-topbar-end">
				{badge && <Badge info={badge} />}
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
