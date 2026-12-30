// The page's editing state, as pure functions: the server's view of the post
// and, by file, the text the editors show. A whole file is only ever built
// from the current view's front part plus the edited text, so a stage the
// server moved is never undone.
import { joinFile, splitFile, type FileParts } from "../shared/garden.ts";
import { POST_FILES, type PostFile, type PostFiles, type PostView } from "../shared/post.ts";

type ByFile<T> = Partial<Record<PostFile, T>>;

export interface Editing {
	view: PostView;
	/** Every file as it is on disk. A missing file has two empty parts. */
	parts: Record<PostFile, FileParts>;
	/** What the editors show, for the files Adam typed in. */
	texts: ByFile<string>;
	/** Texts already sent to the server, which may commit them at any time. */
	sent: ByFile<string[]>;
}

const NO_FRONT = /^\uFEFF?$/;

/**
 * Splits a file so that its text is `shown`, when the file does end with it:
 * blank lines typed at the top of the editor stay the editor's.
 */
function splitAs(file: string, shown: string | undefined): FileParts {
	const parts = splitFile(file);
	if (shown === undefined || shown === parts.text || !file.endsWith(shown)) return parts;
	const front = file.slice(0, file.length - shown.length);
	return parts.front.startsWith(front) && splitFile(front).front === front && !NO_FRONT.test(front) ? { front, text: shown } : parts;
}

function partsOf(view: PostView, before?: Editing): Editing["parts"] {
	const entries = POST_FILES.map((name) => {
		const file = view.files[name] ?? "";
		const shown = [before?.texts[name], ...(before?.sent[name] ?? [])].filter((t) => t !== undefined);
		const parts = shown.map((text) => splitAs(file, text)).find((p, i) => p.text === shown[i]) ?? splitFile(file);
		// Front matter that broke or went away on disk: "Keep mine" puts the last good one back.
		const last = before?.parts[name].front ?? "";
		return [name, NO_FRONT.test(parts.front) && !NO_FRONT.test(last) ? { front: last, text: parts.text } : parts];
	});
	return Object.fromEntries(entries) as Editing["parts"];
}

/** Editing as it starts from a view, with nothing typed. */
export const openView = (view: PostView): Editing => ({ view, parts: partsOf(view), texts: {}, sent: {} });

/** The text in a file's editor. */
export const textOf = ({ parts, texts }: Editing, name: PostFile) => texts[name] ?? parts[name].text;

export const setText = (editing: Editing, name: PostFile, text: string): Editing => ({ ...editing, texts: { ...editing.texts, [name]: text } });

/** The whole text of every file that has unsaved edits. */
export function pendingFiles(editing: Editing): PostFiles {
	const files: PostFiles = {};
	for (const name of POST_FILES) {
		const text = editing.texts[name];
		if (text !== undefined && text !== editing.parts[name].text) files[name] = joinFile(editing.parts[name], text);
	}
	return files;
}

export const isDirty = (editing: Editing) => Object.keys(pendingFiles(editing)).length > 0;

/** The post as it will be once saved. */
export const editedFiles = (editing: Editing): PostFiles => ({ ...editing.view.files, ...pendingFiles(editing) });

/** Notes that the server has these edits. */
export function markSent(editing: Editing): Editing {
	const sent = { ...editing.sent };
	for (const name of Object.keys(pendingFiles(editing)) as PostFile[]) sent[name] = [...(sent[name] ?? []), editing.texts[name]!];
	return { ...editing, sent };
}

/** The line ending the editor uses. Only when every ending is CRLF; else `\n`, which keeps mixed endings exact. */
export function lineEnding({ front, text }: FileParts): "\r\n" | "\n" {
	const file = front + text;
	return file.includes("\n") && !/(?:^|[^\r])\n/.test(file) ? "\r\n" : "\n";
}

/** The unsaved edits an earlier visit left in the buffer. `stale`: the disk changed since. */
export function restoreBuffer(view: PostView): { editing: Editing; stale: boolean } | null {
	if (!view.buffer) return null;
	const editing = openView(view);
	for (const name of POST_FILES) {
		const file = view.buffer.files[name];
		if (file !== undefined) editing.texts[name] = splitFile(file).text;
	}
	if (!isDirty(editing)) return null;
	return { editing: markSent(editing), stale: view.buffer.base !== view.contentHash };
}

/** My edits on top of another version of the disk. */
export const keepEdits = (editing: Editing, view: PostView): Editing => ({ view, parts: partsOf(view, editing), texts: editing.texts, sent: {} });

/**
 * Takes a new view of the disk. `own` says the studio wrote it, for example an
 * idle commit of the buffer. Null means a conflict: the disk has text that is
 * neither what these edits started from nor something this page sent.
 */
export function receiveView(editing: Editing, view: PostView, own: boolean): Editing | null {
	if (view.contentHash === editing.view.contentHash) return { ...editing, view };
	if (!isDirty(editing)) {
		// The editors still show these texts, so their split has to stay as it was.
		const next = keepEdits(editing, view);
		return isDirty(next) ? openView(view) : next;
	}
	const next = keepEdits(editing, view);
	if (!isDirty(next)) return next;
	if (!own) return null;
	const mine = (Object.keys(pendingFiles(editing)) as PostFile[]).every((name) => {
		const text = next.parts[name].text;
		return text === editing.parts[name].text || text === editing.texts[name] || editing.sent[name]?.includes(text);
	});
	return mine ? next : null;
}
