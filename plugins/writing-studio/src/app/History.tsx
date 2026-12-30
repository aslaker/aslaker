// The History drawer: the post's commits, what each one changed, two versions
// compared, and restoring one.
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { field, parseFrontMatter } from "../shared/front-matter.ts";
import { authorText, filesDiff, filterRows, HISTORY_FILTERS, rawDiff, type FileDiff, type HistoryFilter, type HistoryRow, type VersionPair } from "../shared/history.ts";
import { POST_FILES, STEP_NAMES, type PostView } from "../shared/post.ts";
import { getDiff, getHistory } from "./api.ts";
import { Words } from "./Diff.tsx";
import { useGit } from "./git.tsx";
import { Chip, sourceTone, useEscape, When } from "./parts.tsx";

const sha7 = (sha: string) => sha.slice(0, 7);
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface Restoring {
	/** Why nothing can be restored now, or null. */
	off: string | null;
	/** The post has changes that no commit has. */
	unsaved: boolean;
	/** Restores a version. Null: the post already was that version. Throws when it didn't work. */
	run(sha: string): Promise<string | null>;
}

interface Props {
	post: Pick<PostView, "slug" | "stage">;
	restoring: Restoring;
}

/** The post's commits, read again whenever git moves on. */
function useRows(slug: string) {
	const { git, listen } = useGit();
	const [rows, setRows] = useState<HistoryRow[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const asked = useRef(0);
	const load = useCallback(async () => {
		const mine = ++asked.current;
		const result = await getHistory(slug).then(
			(found) => ({ found, problem: null }),
			(err: unknown) => ({ found: null, problem: messageOf(err) }),
		);
		// Only the newest answer counts.
		if (mine !== asked.current) return;
		setRows(result.found);
		setError(result.problem);
	}, [slug]);
	const { head, unpushed, lastPush } = git ?? {};
	useEffect(() => void load(), [load, head, unpushed, lastPush]);
	useEffect(() => listen("reconnected", () => void load()), [listen, load]);
	const retry = () => {
		setError(null);
		void load();
	};
	return { rows, error, retry };
}

function Row({ row, picked, onPick }: { row: HistoryRow; picked: boolean; onPick(second: boolean): void }) {
	const item = useRef<HTMLLIElement>(null);
	// A version just restored arrives picked, above the rows in view.
	const arrived = useRef(picked);
	useEffect(() => {
		if (arrived.current) item.current?.scrollIntoView?.({ block: "nearest" });
	}, []);
	return (
		<li ref={item}>
			<button
				type="button"
				className="ws-commit"
				aria-pressed={picked}
				onClick={(e) => onPick(e.shiftKey)}
				onKeyDown={(e) => {
					if (e.key !== "Enter" || !e.shiftKey) return;
					e.preventDefault();
					onPick(true);
				}}
			>
				<span className="ws-commit-line">
					<Chip tone={sourceTone(row.by)}>{authorText(row.by)}</Chip>
					<span className="ws-commit-step">{row.step ? STEP_NAMES[row.step] : "No step"}</span>
					{row.yourEdit && <span className="ws-your-edit">your edit</span>}
					<span className="ws-commit-when">
						<When at={row.at} />
					</span>
				</span>
				<span className="ws-commit-line">
					<span className="ws-commit-subject" title={row.subject}>
						{row.subject}
					</span>
					<span className="ws-mono">{sha7(row.sha)}</span>
					<span className={row.pushed ? "ws-pushed" : "ws-unpushed"}>{row.pushed ? "pushed" : "unpushed"}</span>
				</span>
			</button>
		</li>
	);
}

/** The file's name, unless post.md is all there is. */
const FileName = ({ name, alone }: { name: string; alone: boolean }) => (alone && name === "post.md" ? null : <h4 className="ws-mono">{name}</h4>);

const count = (n: number) => `${n} unchanged paragraph${n === 1 ? "" : "s"}`;
const SIGN = { same: " ", del: "-", ins: "+" };

function Prose({ files }: { files: FileDiff[] }) {
	return files.map(({ name, only, front, prose, note }) => (
		<section key={name} aria-label={name} className="ws-diff-file">
			<FileName name={name} alone={files.length === 1} />
			{only && <p className="ws-diff-note">{only === "added" ? "New file" : "File removed"}</p>}
			{"rows" in front ? (
				front.rows.length > 0 && (
					<ul className="ws-diff-fields" aria-label="Front matter">
						{front.rows.map((row) => (
							<li key={row.field} className="ws-mono">
								{row.field}: <del>{row.from}</del> → <ins>{row.to}</ins>
							</li>
						))}
					</ul>
				)
			) : (
				<>
					<p className="ws-diff-note">The front matter doesn't parse, so these are its lines.</p>
					<Lines lines={front.lines} />
				</>
			)}
			{prose.map((block, i) =>
				"unchanged" in block ? (
					<p key={i} className="ws-diff-note">
						{count(block.unchanged)}
					</p>
				) : (
					<p key={i} className="ws-diff-prose">
						<Words parts={block.parts} />
					</p>
				),
			)}
			{note && <p className="ws-diff-note">{note}</p>}
		</section>
	));
}

function Lines({ lines }: { lines: ReturnType<typeof rawDiff>[number] }) {
	return (
		<div className="ws-diff-lines">
			{lines.map(({ op, text, note }, i) => {
				const Tag = op === "same" ? "span" : op;
				return (
					<div key={i} className={note ? "ws-diff-line ws-diff-note" : `ws-diff-line ws-diff-line--${op}`}>
						<span>{note ? "\\" : SIGN[op]}</span>
						<Tag>{text}</Tag>
					</div>
				);
			})}
		</div>
	);
}

function Markdown({ pair: { a, b } }: { pair: VersionPair }) {
	const names = POST_FILES.filter((name) => a.files[name] !== b.files[name]);
	return names.map((name) => (
		<section key={name} aria-label={name} className="ws-diff-file">
			<FileName name={name} alone={names.length === 1} />
			{rawDiff(name, a.files[name], b.files[name]).map((lines, i) => (
				<Lines key={i} lines={lines} />
			))}
		</section>
	));
}

/** The stage a version's post.md gives the post, or undefined when the version leaves post.md alone. */
function stageIn({ files }: VersionPair["b"]): string | null | undefined {
	const text = files["post.md"];
	if (text === undefined) return undefined;
	try {
		return field(parseFrontMatter(text).data, "stage") ?? null;
	} catch {
		return null;
	}
}

interface SelectedProps extends Props {
	/** One commit, or two to compare. */
	picked: readonly string[];
	/** The one Restore is about: the newer of the two. */
	target: string;
	/** It's the post's newest commit. */
	newest: boolean;
	onRestored(sha: string | null): void;
}

function Selected({ post, restoring, picked, target, newest, onRestored }: SelectedProps) {
	const { slug } = post;
	const [first, second] = picked;
	const [result, setResult] = useState<VersionPair | { error: string } | null>(null);
	const [raw, setRaw] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState("");
	const id = useId();
	useEffect(() => {
		let current = true;
		setResult(null);
		setProblem("");
		(second === undefined ? getDiff(slug, first!) : getDiff(slug, second, first)).then(
			(pair) => current && setResult(pair),
			(err: unknown) => current && setResult({ error: messageOf(err) }),
		);
		return () => {
			current = false;
		};
	}, [slug, first, second, attempt]);

	const pair = result && "a" in result ? result : null;
	const files = pair && filesDiff(pair.a.files, pair.b.files);
	const stage = pair ? stageIn(pair.b) : undefined;
	const unpublishes = post.stage === "published" && stage !== undefined && stage !== "published";
	const off = running ? "Restoring…" : (restoring.off ?? (newest && !restoring.unsaved ? "This is the current version" : null));

	async function restore() {
		setRunning(true);
		setProblem("");
		try {
			onRestored(await restoring.run(target));
		} catch (err) {
			setProblem(`Not restored: ${messageOf(err)}`);
		}
		setRunning(false);
	}

	return (
		<section aria-label="Selected version" className="ws-selected">
			<div className="ws-selected-head">
				<h3>
					{second === undefined || !pair ? (
						<span className="ws-mono">{picked.map(sha7).join(", ")}</span>
					) : (
						<>
							<span className="ws-mono">{sha7(pair.a.sha!)}</span> → <span className="ws-mono">{sha7(pair.b.sha!)}</span>
						</>
					)}
				</h3>
				<div role="group" aria-label="Diff view" className="ws-toggle">
					<button type="button" className="ws-button" aria-pressed={!raw} onClick={() => setRaw(false)}>
						Prose
					</button>
					<button type="button" className="ws-button" aria-pressed={raw} onClick={() => setRaw(true)}>
						Markdown
					</button>
				</div>
				<button type="button" className="ws-button" disabled={off !== null} aria-describedby={`${id}-off ${id}-stage`} onClick={() => void restore()}>
					{second === undefined ? "Restore this version" : `Restore ${sha7(target)}`}
				</button>
			</div>
			{off && (
				<p id={`${id}-off`} className="ws-selected-note">
					{restoring.off ? `Can't restore: ${off}` : off}
				</p>
			)}
			{unpublishes && (
				<p id={`${id}-stage`} className="ws-selected-note ws-selected-note--warning">
					This version isn't published. Restoring it takes the post off the site once the PR merges.
				</p>
			)}
			{problem && (
				<p role="alert" className="ws-selected-note ws-problem">
					{problem}
				</p>
			)}
			<div className="ws-diff" role="region" aria-label="Changes" tabIndex={0}>
				{result === null ? (
					<p role="status">Loading the changes…</p>
				) : "error" in result ? (
					<div role="alert" className="ws-alert">
						<p>Couldn't load the changes: {result.error}</p>
						<button type="button" className="ws-button" onClick={() => setAttempt((n) => n + 1)}>
							Retry
						</button>
					</div>
				) : !files!.length ? (
					<p className="ws-diff-note">The files are the same.</p>
				) : raw ? (
					<Markdown pair={result} />
				) : (
					<Prose files={files!} />
				)}
			</div>
		</section>
	);
}

function Drawer({ post, restoring }: Props) {
	const { rows, error, retry } = useRows(post.slug);
	const [filter, setFilter] = useState<HistoryFilter>("All");
	const [picked, setPicked] = useState<readonly string[]>([]);
	const [note, setNote] = useState("");
	const shown = rows && filterRows(rows, filter);
	const pick = (sha: string, second: boolean) => {
		setNote("");
		setPicked(second && picked[0] !== undefined && picked[0] !== sha ? [picked[0], sha] : [sha]);
	};
	// Rows are newest first, so the first one that's picked is the newer one.
	const target = rows?.find((row) => picked.includes(row.sha))?.sha ?? picked[0];
	return (
		<>
			<div role="group" aria-label="Filter commits" className="ws-filters">
				{HISTORY_FILTERS.map((name) => (
					<button key={name} type="button" className="ws-button ws-to-button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
						{name}
					</button>
				))}
			</div>
			<p role="status" className="ws-note">
				{note}
			</p>
			{error !== null ? (
				<div role="alert" className="ws-alert">
					<p>Couldn't read the history: {error}</p>
					<button type="button" className="ws-button" onClick={retry}>
						Retry
					</button>
				</div>
			) : !shown ? (
				<div role="status" aria-label="Loading the history">
					{[0, 1, 2, 3].map((n) => (
						<div key={n} className="ws-skeleton ws-skeleton--row" />
					))}
				</div>
			) : !rows.length ? (
				<p>
					No commits touch <code>posts/{post.slug}/</code> on this branch yet.
				</p>
			) : (
				<>
					{shown.length ? (
						<ol className="ws-commits" aria-label="Commits">
							{shown.map((row) => (
								<Row key={row.sha} row={row} picked={picked.includes(row.sha)} onPick={(second) => pick(row.sha, second)} />
							))}
						</ol>
					) : (
						<p>No commits match this filter.</p>
					)}
					{target === undefined ? (
						<p className="ws-diff-note">Select a commit to see what it changed. Shift-click a second one to compare the two.</p>
					) : (
						<Selected
							post={post}
							restoring={restoring}
							picked={picked}
							target={target}
							newest={rows[0]!.sha === target}
							onRestored={(sha) => {
								setNote(sha ? `Restored as ${sha7(sha)}` : "The post already is this version");
								if (sha) setPicked([sha]);
							}}
						/>
					)}
				</>
			)}
		</>
	);
}

/** The History button and its drawer. It works on every post, read-only ones included (REQ-29.3). */
export function History(props: Props) {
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
					<Drawer {...props} />
				</aside>
			)}
		</>
	);
}
