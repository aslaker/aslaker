// The rich editor: CodeMirror holding the Markdown itself, styled as it reads.
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useLayoutEffect, useRef } from "react";

import { editorBase, lookOf, TOOLS } from "./markdown.ts";

interface Props {
	/** The text to start from, and to show instead of what's in the editor when `generation` changes. */
	text: string;
	generation: number;
	lineSeparator: string;
	label: string;
	empty: string;
	source: boolean;
	/** An agent is writing this text: Adam can read and select it, not change it. */
	readOnly?: boolean;
	onChange(text: string): void;
	/** The selection, the text or where it's laid out changed. */
	onLayout?(view: EditorView): void;
	/** Tells which editor the toolbar can use. */
	onActive(view: EditorView, why: "mounted" | "focused" | "gone"): void;
}

const lockOf = (readOnly = false) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** Marks a text that came from the server, not from Adam. */
const received = Annotation.define<true>();

/** Changes only the part that differs, so the scroll position, the cursor and undo stay. A selection it changes ends: Adam didn't select the new text. */
function show(editor: EditorView, text: string) {
	const { state } = editor;
	const old = state.doc;
	const next = state.toText(text);
	if (next.eq(old)) return;
	const [a, b] = [old.toString(), next.toString()];
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let end = 0;
	while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	const changes = state.changes({ from: start, to: a.length - end, insert: next.slice(start, b.length - end) });
	const { from, to } = state.selection.main;
	editor.dispatch({
		changes,
		...(from < to && start < to && a.length - end > from ? { selection: { anchor: changes.mapPos(to, 1) } } : {}),
		annotations: [received.of(true), Transaction.addToHistory.of(false)],
	});
}

/** The editor. It starts over only for a text with other line endings: CodeMirror can't change those. */
export function MarkdownEditor(props: Props) {
	const { generation, lineSeparator } = props;
	const fixed = useRef({ generation, lineSeparator });
	if (fixed.current.generation !== generation) fixed.current = { generation, lineSeparator };
	const eol = fixed.current.lineSeparator;
	return <OneEditor key={eol} {...props} lineSeparator={eol} />;
}

function OneEditor(props: Props) {
	const parent = useRef<HTMLDivElement>(null);
	const view = useRef<EditorView | null>(null);
	const look = useRef(new Compartment());
	const lock = useRef(new Compartment());
	const latest = useRef(props);
	latest.current = props;

	// Before the first paint, so the pane never shows empty.
	useLayoutEffect(() => {
		const { text, lineSeparator, label, empty, source, readOnly, onActive } = latest.current;
		const editor = new EditorView({
			parent: parent.current!,
			state: EditorState.create({
				doc: text,
				extensions: [
					editorBase(lineSeparator, { label, empty }),
					look.current.of(lookOf(source)),
					lock.current.of(lockOf(readOnly)),
					EditorView.updateListener.of((update) => {
						if (update.docChanged && !update.transactions.some((t) => t.annotation(received))) latest.current.onChange(update.state.sliceDoc());
						if (update.docChanged || update.selectionSet || update.geometryChanged) latest.current.onLayout?.(update.view);
						if (update.focusChanged && update.view.hasFocus) latest.current.onActive(update.view, "focused");
					}),
				],
			}),
		});
		view.current = editor;
		onActive(editor, "mounted");
		return () => {
			editor.destroy();
			view.current = null;
			latest.current.onActive(editor, "gone");
		};
	}, []);

	useLayoutEffect(() => {
		if (view.current) show(view.current, latest.current.text);
	}, [props.generation]);
	useEffect(() => {
		view.current?.dispatch({ effects: look.current.reconfigure(lookOf(props.source)) });
	}, [props.source]);
	useEffect(() => {
		view.current?.dispatch({ effects: lock.current.reconfigure(lockOf(props.readOnly)) });
	}, [props.readOnly]);

	return <div className="ws-cm" ref={parent} />;
}

/** Formats in the editor that last had focus. */
export function Toolbar({ view, source, onSource }: { view: EditorView | null; source: boolean; onSource(source: boolean): void }) {
	return (
		<div role="toolbar" aria-label="Formatting" className="ws-toolbar">
			{TOOLS.map(({ name, label, run }) => (
				<button
					key={name}
					type="button"
					className={`ws-tool ws-tool--${name.toLowerCase().replace(" ", "-")}`}
					aria-label={name}
					title={name}
					disabled={!view}
					// Keeps the selection: a click would move the focus first.
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => {
						if (!view) return;
						run(view);
						view.focus();
					}}
				>
					{label}
				</button>
			))}
			<span aria-hidden="true" className="ws-divider" />
			<button type="button" className="ws-tool" aria-pressed={source} onClick={() => onSource(!source)}>
				Source
			</button>
		</div>
	);
}
