// The Markdown editor's CodeMirror parts: how the text looks while it stays
// exactly the file's text, and what the toolbar does to it.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState, type ChangeSpec, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, type Command, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const inline = HighlightStyle.define([
	{ tag: tags.strong, class: "ws-md-strong" },
	{ tag: tags.emphasis, class: "ws-md-em" },
	{ tag: tags.strikethrough, class: "ws-md-strike" },
	{ tag: tags.monospace, class: "ws-md-code" },
	{ tag: tags.link, class: "ws-md-link" },
	{ tag: [tags.processingInstruction, tags.url, tags.contentSeparator, tags.comment], class: "ws-md-mark" },
]);

/** Block nodes that style whole lines. */
const LINE_CLASS: Record<string, string> = {
	ATXHeading1: "ws-md-h1",
	ATXHeading2: "ws-md-h2",
	ATXHeading3: "ws-md-h3",
	ATXHeading4: "ws-md-h3",
	ATXHeading5: "ws-md-h3",
	ATXHeading6: "ws-md-h3",
	SetextHeading1: "ws-md-h1",
	SetextHeading2: "ws-md-h2",
	Blockquote: "ws-md-quote",
	FencedCode: "ws-md-block",
	CodeBlock: "ws-md-block",
	HTMLBlock: "ws-md-block",
	Table: "ws-md-block",
};
const HIDDEN = Decoration.replace({});

function decorate(view: EditorView): DecorationSet {
	const { state } = view;
	const { doc } = state;
	const found: Range<Decoration>[] = [];
	const near = (from: number, to: number) => view.hasFocus && state.selection.ranges.some((r) => r.from <= to && r.to >= from);
	/** Hides a marker, unless the cursor is in `from`..`to`. A replaced range can't cross lines. */
	const hide = (start: number, end: number, from: number, to: number) => {
		if (end > start && !near(from, to) && doc.lineAt(start).to >= end) found.push(HIDDEN.range(start, end));
	};
	for (const { from, to } of view.visibleRanges) {
		syntaxTree(state).iterate({
			from,
			to,
			enter(node) {
				const lineClass = LINE_CLASS[node.name];
				if (lineClass) {
					const last = doc.lineAt(Math.min(node.to, to)).number;
					for (let n = doc.lineAt(Math.max(node.from, from)).number; n <= last; n++) {
						found.push(Decoration.line({ class: lineClass }).range(doc.line(n).from));
					}
				}
				const parent = node.node.parent;
				if (node.name === "HeaderMark" || node.name === "QuoteMark") {
					const line = doc.lineAt(node.from);
					// A setext underline is a line of its own: keep it.
					if (parent?.name.startsWith("Setext")) return;
					const space = doc.sliceString(node.to, node.to + 1) === " " ? 1 : 0;
					hide(node.from, node.to + space, line.from, line.to);
				} else if ((node.name === "EmphasisMark" || node.name === "StrikethroughMark" || (node.name === "CodeMark" && parent?.name === "InlineCode")) && parent) {
					hide(node.from, node.to, parent.from, parent.to);
				} else if (node.name === "Link") {
					const [open, close] = node.node.getChildren("LinkMark");
					// "[text]" alone is only a link when something defines it: leave it.
					if (!open || !close || close.to === node.to) return;
					hide(open.from, open.to, node.from, node.to);
					hide(close.from, node.to, node.from, node.to);
				}
			},
		});
	}
	return Decoration.set(found, true);
}

const live = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = decorate(view);
		}
		update(update: ViewUpdate) {
			const parsed = syntaxTree(update.startState) !== syntaxTree(update.state);
			if (parsed || update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged) {
				this.decorations = decorate(update.view);
			}
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

/** Styled like the page, or the plain text in mono. */
export const lookOf = (source: boolean): Extension =>
	source ? EditorView.editorAttributes.of({ class: "ws-cm--source" }) : [syntaxHighlighting(inline), live];

// --- Toolbar ---------------------------------------------------------------

/** True when a run of `length` stars or backticks holds `mark`: three stars are bold and italic, two aren't italic. */
const holds = (length: number, mark: string) => (mark === "*" ? length % 2 === 1 : length >= mark.length);

/** Wraps each selection in `mark`, or unwraps it. With nothing selected, the cursor lands between the marks. */
const wrap =
	(mark: string): Command =>
	(view) => {
		const { state } = view;
		const n = mark.length;
		view.dispatch(
			state.changeByRange(({ from, to }) => {
				const text = state.sliceDoc(from, to);
				const char = mark[0] === "*" ? "\\*" : mark[0];
				const [ending, starting] = [new RegExp(`${char}*$`), new RegExp(`^${char}*`)];
				/** How many marks end `a`, and start `b`: the fewer count. */
				const between = (a: string, b: string) => Math.min(ending.exec(a)![0].length, starting.exec(b)![0].length);
				if (holds(between(state.sliceDoc(Math.max(0, from - 3), from), state.sliceDoc(to, to + 3)), mark)) {
					return {
						changes: [{ from: from - n, to: from }, { from: to, to: to + n }],
						range: EditorSelection.range(from - n, to - n),
					};
				}
				if (text.length >= 2 * n && holds(between(text, text), mark)) {
					return {
						changes: [{ from, to: from + n }, { from: to - n, to }],
						range: EditorSelection.range(from, to - 2 * n),
					};
				}
				return { changes: [{ from, insert: mark }, { from: to, insert: mark }], range: EditorSelection.range(from + n, to + n) };
			}),
			{ userEvent: "input", scrollIntoView: true },
		);
		return true;
	};

function selectedLines(state: EditorState) {
	const lines = new Map<number, { from: number; text: string }>();
	for (const { from, to } of state.selection.ranges) {
		for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.set(n, state.doc.line(n));
	}
	return [...lines.values()];
}

/** Puts `prefix` on every selected line in place of what `old` matches, or takes it off when all have it. */
const prefixLines =
	(prefix: string, old: RegExp): Command =>
	(view) => {
		const all = selectedLines(view.state);
		const lines = all.length > 1 ? all.filter((l) => l.text.trim()) : all;
		const off = lines.every((l) => l.text.startsWith(prefix));
		const changes = lines.map((l): ChangeSpec => ({ from: l.from, to: l.from + (old.exec(l.text)?.[0].length ?? 0), insert: off ? "" : prefix }));
		view.dispatch({ changes, userEvent: "input", scrollIntoView: true });
		return true;
	};

const code: Command = (view) => {
	const { state } = view;
	const { from, to } = state.selection.main;
	const [first, last] = [state.doc.lineAt(from), state.doc.lineAt(to)];
	if (first.number === last.number) return wrap("`")(view);
	const eol = state.lineBreak;
	view.dispatch({
		changes: [
			{ from: first.from, insert: state.toText(`\`\`\`${eol}`) },
			{ from: last.to, insert: state.toText(`${eol}\`\`\``) },
		],
		userEvent: "input",
	});
	return true;
};

const ADDRESS = "https://";
/** `[text](https://)` or an image, with the part still to fill in selected. */
const link =
	(open: string, fallback: string): Command =>
	(view) => {
		const { state } = view;
		view.dispatch(
			state.changeByRange(({ from, to }) => {
				const text = state.sliceDoc(from, to) || fallback;
				const at = from + open.length + text.length + 2;
				return {
					changes: { from, to, insert: state.toText(`${open}${text}](${ADDRESS})`) },
					range: EditorSelection.range(at, at + ADDRESS.length),
				};
			}),
			{ userEvent: "input", scrollIntoView: true },
		);
		return true;
	};

const HEADING = /^#{1,6}[ \t]+/;
export const TOOLS: { name: string; label: string; run: Command }[] = [
	{ name: "Heading 2", label: "H2", run: prefixLines("## ", HEADING) },
	{ name: "Heading 3", label: "H3", run: prefixLines("### ", HEADING) },
	{ name: "Bold", label: "B", run: wrap("**") },
	{ name: "Italic", label: "I", run: wrap("*") },
	{ name: "Link", label: "Link", run: link("[", "text") },
	{ name: "Quote", label: "Quote", run: prefixLines("> ", /^>[ \t]?/) },
	{ name: "List", label: "List", run: prefixLines("- ", /^[-*+][ \t]+/) },
	{ name: "Code", label: "Code", run: code },
	{ name: "Image", label: "Image", run: link("![", "alt text") },
];
const run = (name: string) => TOOLS.find((t) => t.name === name)!.run;

// --- State -----------------------------------------------------------------

/**
 * What every editor has. The document is the text itself: split on
 * `lineSeparator` only and read back with `sliceDoc()`, it is byte-identical
 * (AD-7), mixed line endings included.
 */
export const editorBase = (lineSeparator: string, { label, empty = "" }: { label: string; empty?: string }): Extension => [
	EditorState.lineSeparator.of(lineSeparator),
	// Pasted text brings its own line endings.
	EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?|\n/g, lineSeparator)),
	history(),
	keymap.of([{ key: "Mod-b", run: run("Bold") }, { key: "Mod-i", run: run("Italic") }, ...defaultKeymap, ...historyKeymap]),
	markdown({ base: markdownLanguage, completeHTMLTags: false }),
	EditorView.lineWrapping,
	EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "true", autocapitalize: "sentences" }),
	placeholder(empty),
];
