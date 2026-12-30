// The rich editor: CodeMirror holding the Markdown itself, styled as it reads.
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useLayoutEffect, useRef } from "react";

import { editorBase, lookOf, TOOLS } from "./markdown.ts";

interface Props {
	/** The text to start from. Give the editor another `key` to show another text. */
	text: string;
	lineSeparator: string;
	label: string;
	empty: string;
	source: boolean;
	/** An agent is writing this text: Adam can read and select it, not change it. */
	readOnly?: boolean;
	onChange(text: string): void;
	/** Tells which editor the toolbar can use. */
	onActive(view: EditorView, why: "mounted" | "focused" | "gone"): void;
}

const lockOf = (readOnly = false) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

export function MarkdownEditor(props: Props) {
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
						if (update.docChanged) latest.current.onChange(update.state.sliceDoc());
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
