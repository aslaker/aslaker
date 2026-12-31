// Finish: the title, description, excerpt, tags and hero, and the preflight
// that says whether the post can go on to Publish.
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type ReactNode } from "react";

import { heroUrl } from "../../../../src/lib/posts.ts";
import { sendNotice, settingText, type ThreadView } from "../shared/agents.ts";
import { addTag, countChars, isNewTag, MAX_CHARS, tagOptions, type Suggestable } from "../shared/finish.ts";
import { cleanField } from "../shared/front-matter.ts";
import { readMinutes } from "../shared/post.ts";
import { summary, type PreflightRow } from "../shared/preflight.ts";
import type { TagList } from "../server/tags.ts";
import { fieldsNow, textOf } from "./editing.ts";
import { Chip, Coded, Setting } from "./parts.tsx";
import type { PostEditing } from "./useEditing.ts";
import type { Finish, HeroUpload, PreflightState, Suggestions } from "./useFinish.ts";

// --- The text fields ----------------------------------------------------------

/** "Suggest with Clio", with who the post goes to on hover and on focus (REQ-54.2). */
function SuggestButton({ field, suggestions, thread, blocked }: { field: Suggestable; suggestions: Suggestions; thread: ThreadView | null; blocked: boolean }) {
	const id = useId();
	const setting = thread?.settings.clio;
	return (
		<span className="ws-tip ws-suggest">
			{/* Not before the settings are there: the notice has to name who the post goes to. */}
			<button type="button" className="ws-link-button" aria-label={`Suggest with Clio: ${field}`} aria-describedby={id} disabled={!thread || suggestions.asking || blocked} onClick={() => suggestions.ask(field)}>
				<span aria-hidden="true" className="ws-dot ws-dot--clio" />
				Suggest with Clio
			</button>
			<span role="tooltip" id={id} className="ws-tip-text">
				{thread ? sendNotice(["clio"], thread.settings) : "The agent settings are still loading"}
				{setting && "setting" in setting && (
					<>
						{" · "}
						<span className="ws-mono">{settingText(setting.setting)}</span>
					</>
				)}
			</span>
		</span>
	);
}

/** What Clio says about a field, below it (REQ-62). */
function FieldSuggestion({ field, suggestions, onAccept, onLeave }: { field: Suggestable; suggestions: Suggestions; onAccept(text: string): void; onLeave(): void }) {
	const shown = suggestions.shown[field];
	if (!shown) return null;
	const dismiss = () => {
		suggestions.clear(field);
		onLeave();
	};
	return (
		<div className="ws-field-suggestion" role="group" aria-label={`Clio's suggestion for the ${field}`}>
			<div className="ws-reply-head">
				<Chip tone="clio">Clio</Chip>
				{shown.setting && <Setting setting={shown.setting} />}
			</div>
			{shown.asking ? (
				<div className="ws-field-actions">
					<p>{shown.stopping ? "Stopping…" : "Reading the post…"}</p>
					<button type="button" className="ws-button" aria-label="Stop Clio" disabled={shown.stopping} onClick={suggestions.stop}>
						Stop
					</button>
				</div>
			) : shown.error !== undefined ? (
				<>
					<p className="ws-problem">
						<Coded>{shown.error}</Coded>
					</p>
					<div className="ws-field-actions">
						<button type="button" className="ws-button" disabled={suggestions.asking} onClick={() => suggestions.ask(field)}>
							Retry
						</button>
						<button type="button" className="ws-button" onClick={dismiss}>
							Dismiss
						</button>
					</div>
				</>
			) : (
				<>
					{shown.reason && <p className="ws-reason">{shown.reason}</p>}
					<ul>
						{shown.texts?.map((text) => (
							<li key={text}>
								<span>{text}</span>
								<button
									type="button"
									className="ws-button"
									aria-label={`Accept: ${text}`}
									onClick={() => {
										onAccept(text);
										dismiss();
									}}
								>
									Accept
								</button>
							</li>
						))}
					</ul>
					<div className="ws-field-actions">
						<button type="button" className="ws-button" onClick={dismiss}>
							Dismiss
						</button>
					</div>
				</>
			)}
		</div>
	);
}

interface FormProps {
	post: PostEditing;
	finish: Finish;
	thread: ThreadView | null;
	/** Nothing can be sent now: something is being saved, or saving doesn't work. */
	blocked: boolean;
}

const LABELS: Record<Suggestable, string> = { title: "Title", description: "Description", excerpt: "Excerpt" };

function TextField({ field, note, warn = false, placeholder, children, post, finish, thread, blocked }: FormProps & { field: Suggestable; note: string; warn?: boolean; placeholder?: string; children?: ReactNode }) {
	const id = `ws-${field}`;
	const input = useRef<HTMLTextAreaElement>(null);
	return (
		<section className="ws-finish-field">
			<div className="ws-finish-label">
				<label htmlFor={id}>{LABELS[field]}</label>
				<SuggestButton field={field} suggestions={finish.suggestions} thread={thread} blocked={blocked} />
			</div>
			<textarea
				ref={input}
				id={id}
				rows={field === "title" ? 1 : 3}
				value={fieldsNow(post.editing)[field]}
				placeholder={placeholder}
				aria-describedby={`${id}-note`}
				onChange={(e) => post.setField(field, e.target.value)}
			/>
			<p id={`${id}-note`} className={warn ? "ws-count ws-count--warn" : "ws-count"}>
				{note}
			</p>
			<FieldSuggestion field={field} suggestions={finish.suggestions} onAccept={(text) => post.setField(field, text)} onLeave={() => input.current?.focus()} />
			{children}
		</section>
	);
}

// --- Tags ---------------------------------------------------------------------

function TagsField({ tags, list, onChange }: { tags: string[]; list: TagList | null; onChange(tags: string[]): void }) {
	const id = useId();
	const [text, setText] = useState("");
	const [open, setOpen] = useState(false);
	/** The option Enter takes. */
	const [at, setAt] = useState(0);
	const input = useRef<HTMLInputElement>(null);
	const known = list?.tags ?? null;
	const options = tagOptions(text, tags, known);
	const showing = open && options.length > 0;
	const active = Math.min(at, options.length - 1);

	const add = (tag: string) => {
		onChange(addTag(tags, tag, known));
		setText("");
		setAt(0);
	};
	function onKeyDown(e: KeyboardEvent) {
		if (e.nativeEvent.isComposing) return;
		if (e.key === "Enter") {
			e.preventDefault();
			// With the list closed, Enter takes what's typed, never something hidden.
			if (showing) add(options[active]!.tag);
			else if (text.trim()) add(text);
		} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (!showing) setOpen(true);
			else setAt((active + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
		} else if (e.key === "Escape") setOpen(false);
		else if (e.key === "Backspace" && !text && tags.length) onChange(tags.slice(0, -1));
	}
	const note = !list ? "" : (list.error ?? (list.tags ? "" : "No tag list yet: every tag is new"));
	return (
		<section className="ws-finish-field">
			<div className="ws-finish-label">
				<label htmlFor="ws-tags">Tags</label>
			</div>
			<div className="ws-tags">
				<ul aria-label="Tags on this post">
					{tags.map((tag) => {
						const isNew = list !== null && isNewTag(tag, known);
						return (
							<li key={tag} className={isNew ? "ws-tag ws-tag--new" : "ws-tag"}>
								{tag}
								{isNew && <span> · new</span>}
								<button
									type="button"
									aria-label={`Remove ${tag}`}
									onClick={() => {
										onChange(tags.filter((t) => t !== tag));
										input.current?.focus();
									}}
								>
									<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" stroke="currentColor" strokeWidth="1.4">
										<path d="m1 1 6 6M7 1 1 7" />
									</svg>
								</button>
							</li>
						);
					})}
				</ul>
				<input
					ref={input}
					id="ws-tags"
					role="combobox"
					aria-expanded={showing}
					aria-controls={id}
					aria-autocomplete="list"
					aria-activedescendant={showing ? `${id}-${active}` : undefined}
					aria-describedby="ws-tags-note"
					autoComplete="off"
					placeholder="Add a tag"
					value={text}
					onChange={(e) => {
						setText(e.target.value);
						setOpen(true);
						setAt(0);
					}}
					onKeyDown={onKeyDown}
					onFocus={() => setOpen(true)}
					onBlur={() => setOpen(false)}
				/>
				<div id={id} role="listbox" aria-label="Tags to add" className="ws-tag-options" hidden={!showing}>
					{showing &&
						options.map(({ tag, isNew }, i) => (
							// The input keeps the focus, so a press on an option must not take it.
							<div key={tag} id={`${id}-${i}`} role="option" aria-selected={i === active} className={isNew ? "ws-tag-option ws-tag-option--new" : "ws-tag-option"} onMouseDown={(e) => e.preventDefault()} onClick={() => add(tag)}>
								<span>{tag}</span>
								{isNew && <span>new, not on the list</span>}
							</div>
						))}
				</div>
			</div>
			<p id="ws-tags-note" className={list?.error ? "ws-count ws-count--warn" : "ws-count"}>
				{note}
			</p>
		</section>
	);
}

// --- The hero -----------------------------------------------------------------

function Picture({ src, alt, caption, children }: { src: string; alt: string; caption: string; children?: ReactNode }) {
	return (
		<figure className="ws-picture">
			<div>
				<img src={src} alt={alt} />
				{children}
			</div>
			<figcaption>{caption}</figcaption>
		</figure>
	);
}

function Uploading({ upload }: { upload: HeroUpload }) {
	const { name, url, warning, error, canRetry } = upload.current!;
	return (
		<div className={error ? "ws-drop ws-drop--failed" : "ws-drop"}>
			<p className="ws-mono">{name}</p>
			{error ? (
				<>
					<p className="ws-problem">
						<Coded>{error}</Coded>
					</p>
					<div className="ws-field-actions">
						{canRetry && (
							<button type="button" className="ws-button" onClick={upload.retry}>
								Retry
							</button>
						)}
						<button type="button" className="ws-button" onClick={upload.cancel}>
							{canRetry ? "Cancel" : "OK"}
						</button>
					</div>
				</>
			) : (
				<>
					{/* wrangler doesn't say how far it is. */}
					<div role="progressbar" aria-label={`Uploading ${name}`} className="ws-progress" />
					<p>Uploading to the media bucket…</p>
					<button type="button" className="ws-button" onClick={upload.cancel}>
						Cancel
					</button>
				</>
			)}
			{warning && !error && (
				<>
					<p className="ws-count ws-count--warn">{warning}</p>
					<Picture src={url} alt="" caption="How the site crops it" />
				</>
			)}
		</div>
	);
}

function HeroField({ post, upload }: { post: PostEditing; upload: HeroUpload }) {
	const { title, hero, heroAlt } = fieldsNow(post.editing);
	const picker = useRef<HTMLInputElement>(null);
	const alt = useRef<HTMLInputElement>(null);
	const zone = useRef<HTMLButtonElement>(null);
	/** What was typed before "Decorative" was ticked, to put back. */
	const typed = useRef<string | null>(null);
	const { finished, done } = upload;
	const seen = useRef(finished);
	useEffect(() => {
		if (seen.current === finished) return;
		seen.current = finished;
		typed.current = null;
		alt.current?.focus();
	}, [finished]);

	const pick = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		// The same file can be picked again.
		e.target.value = "";
		if (file) upload.choose(file);
	};
	const onDrop = (e: DragEvent) => {
		e.preventDefault();
		const file = e.dataTransfer.files[0];
		if (file) upload.choose(file);
	};
	const mine = done?.key === hero ? done : null;
	const src = mine?.url ?? heroUrl(hero) ?? "";
	const decorative = heroAlt === "";
	const shownTitle = cleanField(title) || "Untitled";
	return (
		<section className="ws-finish-field" aria-labelledby="ws-hero" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
			<h2 id="ws-hero">Hero image</h2>
			<input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a hero image" tabIndex={-1} hidden onChange={pick} />
			{upload.current ? (
				<Uploading upload={upload} />
			) : !hero ? (
				<button ref={zone} type="button" className="ws-drop ws-drop--empty" onClick={() => picker.current?.click()}>
					<strong>Drop an image, or choose a file</strong>
					<span>JPEG, PNG or WebP at 2400×1260, up to 20 MB. It's public by URL once uploaded.</span>
				</button>
			) : (
				<>
					{mine?.warning && <p className="ws-count ws-count--warn">{mine.warning}</p>}
					<Picture src={src} alt="Hero preview" caption="Post hero, 1200×630" />
					<div className="ws-pictures">
						<Picture src={src} alt="" caption="Blog card, 640×336">
							<p>{shownTitle}</p>
						</Picture>
						<Picture src={src} alt="" caption="Share image, 1200×630">
							<p>
								<span>adamslaker.dev</span>
								{shownTitle}
							</p>
						</Picture>
					</div>
					<div className="ws-finish-label">
						<label htmlFor="ws-alt">Alt text</label>
					</div>
					<input ref={alt} id="ws-alt" value={heroAlt ?? ""} disabled={decorative} placeholder="What the image shows" onChange={(e) => post.setField("heroAlt", e.target.value || null)} />
					<div className="ws-field-actions">
						<label className="ws-check">
							<input
								type="checkbox"
								checked={decorative}
								onChange={(e) => {
									if (e.target.checked) typed.current = heroAlt;
									post.setField("heroAlt", e.target.checked ? "" : typed.current || null);
								}}
							/>
							Decorative (no alt text)
						</label>
						<button type="button" className="ws-button" onClick={() => picker.current?.click()}>
							Replace
						</button>
						<button
							type="button"
							className="ws-button"
							onClick={() => {
								post.setField("hero", "");
								post.setField("heroAlt", null);
								typed.current = null;
								// The button that had the focus goes with the image.
								requestAnimationFrame(() => zone.current?.focus());
							}}
						>
							Remove
						</button>
					</div>
				</>
			)}
		</section>
	);
}

// --- The form and the preflight -----------------------------------------------

export function FinishForm(props: FormProps) {
	const { post, finish } = props;
	const fields = fieldsNow(post.editing);
	const description = countChars(fields.description);
	const excerpt = countChars(fields.excerpt);
	const count = (n: number) => `${n} of ${MAX_CHARS} characters`;
	return (
		<>
			{finish.refused.length > 0 && (
				<p role="alert" className="ws-notice">
					Can't write {finish.refused.join(", ")} into post.md without changing another field. Edit the front matter by hand. What you typed stays in this tab.
				</p>
			)}
			<TextField {...props} field="title" placeholder="No title yet" note={cleanField(fields.title) ? "" : "Empty. post.md keeps its title until you give it another one."} />
			<TextField
				{...props}
				field="description"
				placeholder="One or two sentences for search and the share card"
				warn={description > MAX_CHARS}
				note={count(description) + (description > MAX_CHARS ? ". Search results will cut it off." : "")}
			/>
			<TextField
				{...props}
				field="excerpt"
				placeholder="Left empty, the blog list shows the description"
				warn={excerpt > MAX_CHARS}
				note={!excerpt ? "Empty. The blog list shows the description" : count(excerpt) + (excerpt > MAX_CHARS ? ". The blog list may cut it off." : "")}
			>
				<figure className="ws-list-preview">
					<div>
						<span className="ws-mono">{readMinutes(textOf(post.editing, "post.md"))} min</span>
						<h3>{cleanField(fields.title) || "Untitled"}</h3>
						<p>{cleanField(fields.excerpt) || cleanField(fields.description) || "No excerpt or description yet."}</p>
					</div>
					<figcaption>Blog list, cut off after 2 lines</figcaption>
				</figure>
			</TextField>
			<TagsField tags={fields.tags} list={finish.preflight.tags} onChange={(tags) => post.setField("tags", tags)} />
			<HeroField post={post} upload={finish.upload} />
			{/* Only what ended is said, once each (REQ-86). */}
			<div role="log" aria-live="polite" aria-label="Suggestions and uploads" className="ws-announce">
				{finish.said.map(({ id, text }) => (
					<p key={id}>{text}</p>
				))}
			</div>
		</>
	);
}

const MARKS = { pass: "M2.5 8.5 6.2 12 13.5 4", warn: "M8 3v6M8 12.5v.1", fail: "M4 4l8 8M12 4l-8 8" };

export const PreflightRows = ({ rows }: { rows: readonly PreflightRow[] }) => (
	<>
		{rows.map(({ id, name, result, why }) => (
			<li key={id} className={`ws-check-row ws-check-row--${result}`}>
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
					<path d={MARKS[result]} />
				</svg>
				<div>
					<h3>{name}</h3>
					{why.split("\n").map((line) => (
						<p key={line}>
							<Coded>{line}</Coded>
						</p>
					))}
				</div>
				<span className="ws-check-word">{result}</span>
			</li>
		))}
	</>
);

export function PreflightPanel({ preflight }: { preflight: PreflightState }) {
	const { rows, links, recheck } = preflight;
	const checked = links === null;
	return (
		<aside aria-label="Preflight" className="ws-preflight">
			<div className="ws-finish-label">
				<h2>Preflight</h2>
				<span>{checked || summary(rows) !== "All pass" ? summary(rows) : "Checking…"}</span>
			</div>
			<ul>
				<PreflightRows rows={rows} />
				{links && (
					<li className={"error" in links ? "ws-check-row ws-check-row--fail" : "ws-check-row"}>
						{"error" in links ? <span aria-hidden="true" className="ws-dot ws-dot--danger" /> : <span aria-hidden="true" className="ws-spinner" />}
						<div>
							<h3>Links</h3>
							<p>{"error" in links ? `Couldn't check them: ${links.error}` : "Asking each address"}</p>
							{"error" in links && (
								<button type="button" className="ws-button" onClick={recheck}>
									Retry
								</button>
							)}
						</div>
						<span className="ws-check-word">{"error" in links ? "not checked" : "checking"}</span>
					</li>
				)}
			</ul>
			{checked && rows.some((r) => r.id === "links" && r.result !== "pass") && (
				<button type="button" className="ws-button" onClick={recheck}>
					Check the links again
				</button>
			)}
		</aside>
	);
}
