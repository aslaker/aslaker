// The Drafter's versions as chips, and one version's text to read (REQ-42).
import { useEffect, useState } from "react";

import { nextVersion, type PostVersion } from "../shared/draft.ts";
import { getVersion } from "./api.ts";

export function VersionStrip({ versions, open, onOpen, drafting }: { versions: PostVersion[]; open: number | null; onOpen(n: number | null): void; drafting: boolean }) {
	if (!versions.length && !drafting) return null;
	return (
		<div className="ws-versions" role="group" aria-label="Versions">
			{versions.map(({ n, note }) => (
				<button key={n} type="button" className="ws-button ws-version" aria-pressed={open === n} title={note} onClick={() => onOpen(open === n ? null : n)}>
					<span className="ws-mono">v{n}</span> <span className="ws-version-note">{note}</span>
				</button>
			))}
			{drafting && <span className="ws-writing">The Drafter is writing v{nextVersion(versions)}…</span>}
		</div>
	);
}

/** One version, read-only. The editor waits behind it with whatever is unsaved. */
export function VersionPreview({ slug, version, onClose }: { slug: string; version: PostVersion; onClose(): void }) {
	const [result, setResult] = useState<{ text: string } | { error: string } | null>(null);
	const { n } = version;
	useEffect(() => {
		let current = true;
		setResult(null);
		getVersion(slug, n).then(
			({ text }) => current && setResult({ text }),
			(err: unknown) => current && setResult({ error: err instanceof Error ? err.message : String(err) }),
		);
		return () => {
			current = false;
		};
	}, [slug, n]);
	return (
		<section className="ws-file" aria-label={`Version ${n}`}>
			<div className="ws-notice">
				<p>
					This is v{n}: {version.note}. You can read it here, not change it.
				</p>
				<button type="button" className="ws-button" onClick={onClose}>
					Back to the post
				</button>
			</div>
			{result === null ? (
				<p role="status">Loading v{n}…</p>
			) : "error" in result ? (
				<p role="alert" className="ws-problem">
					Couldn't load v{n}: {result.error}
				</p>
			) : (
				<textarea className="ws-editor" aria-label={`post.md, v${n}`} readOnly spellCheck={false} rows={result.text.split("\n").length + 1} value={result.text} />
			)}
		</section>
	);
}
