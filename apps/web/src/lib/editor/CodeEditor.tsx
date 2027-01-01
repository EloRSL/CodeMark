import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import type { Language } from '@codemark/contracts';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { sql, SQLite } from '@codemirror/lang-sql';
import { autocompletion } from '@codemirror/autocomplete';
import { HighlightStyle, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import {
  Annotation,
  Compartment,
  EditorState,
  StateField,
  Transaction,
  type Extension,
} from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { cn } from 'cn';
import { CODE_COLOURS } from './codeColours';

export interface CodeEditorProps {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  autocomplete: boolean;
  highlightLines?: number[];
  /** What the code is written in; Python without it. */
  language?: Language | undefined;
  /** The accessible name of the editor, for a screen reader. */
  label?: string;
  /** As high as its lines, without the 200 px minimum. */
  fitContent?: boolean;
}

/**
 * One step of indentation: the one the code's first block has, else four spaces, as most Python.
 * CodeMirror needs the right one: with another, Enter leaves the block or breaks its indentation.
 */
function blockIndent(code: string): string {
  let header: string | undefined; // how far in the last line is, when it starts a block
  let comment: string | undefined; // the step of a comment, for a block without code yet
  // line by line: one expression over the whole code took seconds for code made to slow it down
  for (const line of code.split('\n')) {
    if (!line.trim()) continue;
    const inBlock = header !== undefined && line.startsWith(header);
    const step = inBlock ? /^( +|\t+)\S/.exec(line.slice(header!.length))?.[1] : undefined;
    if (/^[ \t]*#/.test(line)) {
      comment ??= step;
      continue;
    }
    if (step) return step;
    header = BLOCK_HEADER.exec(line)?.[1];
  }
  return comment ?? '    ';
}
// s: without it, U+2028 in a comment stops each `.*` and makes this take seconds again
const BLOCK_HEADER =
  /^([ \t]*)(?:async[ \t]+)?(?:def|class|if|elif|else|for|while|with|try|except|finally|match|case)\b.*:[ \t]*(?:#.*)?$/s;

/**
 * The same for JavaScript, else two spaces. It reads the tree the editor has parsed so far: parsing
 * here would take half a minute for code made to slow it down.
 */
function javascriptIndent(state: EditorState): string {
  let fallback: string | undefined; // the step of a comment or an object, for code without a block
  const cursor = syntaxTree(state).cursor();
  do {
    if (cursor.name !== '{') continue;
    const header = state.doc.lineAt(cursor.from);
    const stepTo = (pos: number) => {
      const line = state.doc.lineAt(pos);
      if (line.number === header.number) return undefined; // only for speed, on a very long line
      const indent = /^[ \t]*/.exec(header.text)![0];
      return line.text.startsWith(indent)
        ? /^( {1,8}|\t)\S/.exec(line.text.slice(indent.length))?.[1]
        : undefined;
    };
    let next = cursor.node.nextSibling;
    for (; next?.name.endsWith('Comment'); next = next.nextSibling) fallback ??= stepTo(next.from);
    // an error is where an open block ends, not code
    if (!next || next.type.isError || next.name === '}') continue;
    const step = stepTo(next.from);
    if (step && /^(Block|ClassBody|SwitchBody)$/.test(next.parent!.name)) return step;
    fallback ??= step;
  } while (cursor.next());
  return fallback ?? '  ';
}
// with the tree, which CodeMirror finishes in the background for long code
const javascriptIndentField = StateField.define({
  create: javascriptIndent,
  update: (indent, { startState, state }) =>
    syntaxTree(state) === syntaxTree(startState) ? indent : javascriptIndent(state),
  provide: (field) => indentUnit.from(field),
});

// a Record, so a new language doesn't compile until it's here
const languages: Record<Language, Extension> = {
  python: [python(), indentUnit.compute(['doc'], ({ doc }) => blockIndent(doc.toString()))],
  sql: sql({ dialect: SQLite }),
  javascript: [javascript(), javascriptIndentField],
};

const languageConfig = new Compartment();
const readOnlyConfig = new Compartment();
const autocompleteConfig = new Compartment();
const highlightConfig = new Compartment();
const labelConfig = new Compartment();

function labelExtension(label: string | undefined) {
  return EditorView.contentAttributes.of(label ? { 'aria-label': label } : {});
}
const externalUpdate = Annotation.define<boolean>();

function readOnlyExtension(readOnly: boolean) {
  return [
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    // code that can't be edited is no stop for the Tab key by itself, and the arrow keys scroll it
    EditorView.contentAttributes.of(readOnly ? { tabindex: '0', 'aria-readonly': 'true' } : {}),
    // shown code keeps the plain border; editable code gets the field border (WCAG 1.4.11)
    EditorView.editorAttributes.of({ class: readOnly ? 'cm-code-readonly' : '' }),
  ];
}

function autocompleteExtension(enabled: boolean) {
  return enabled
    ? []
    : autocompletion({
        activateOnTyping: false,
        override: [],
      });
}

function highlightExtension(lines: number[]) {
  return EditorView.decorations.of((view) => {
    const validLines = [...new Set(lines)]
      .filter((line) => Number.isInteger(line) && line >= 1 && line <= view.state.doc.lines)
      .sort((a, b) => a - b);

    return Decoration.set(
      validLines.map((line) =>
        Decoration.line({
          class: 'cm-highlighted-code-line',
        }).range(view.state.doc.line(line).from),
      ),
    );
  });
}

const codeColours = syntaxHighlighting(HighlightStyle.define(CODE_COLOURS));

const editorTheme = EditorView.theme({
  '&': {
    minHeight: '200px',
    backgroundColor: 'var(--card)',
    border: '1px solid var(--input)',
    borderRadius: '8px',
    overflow: 'hidden',
  },
  '&.cm-code-readonly': {
    border: '1px solid var(--border)',
  },
  '&.cm-focused': {
    outline: '2px solid var(--ring)',
    outlineOffset: '-1px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--card)',
    color: 'var(--muted-foreground)',
    borderRight: '1px solid var(--border)',
    // as high as the editor, also under a short program
    height: 'auto',
    alignSelf: 'stretch',
  },
  '.cm-activeLine': { backgroundColor: 'var(--secondary)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--secondary)' },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'inherit', // font-mono on the wrapper, so the font comes from index.css
    fontSize: '13px',
  },
  '.cm-content': {
    minHeight: '200px',
  },
  '.cm-highlighted-code-line': {
    backgroundColor: 'var(--warning-bg)',
    // the background alone is too pale to see for some
    boxShadow: 'inset 3px 0 0 var(--warning)',
  },
});

export function CodeEditor({
  value,
  onChange,
  readOnly = false,
  autocomplete,
  highlightLines,
  language = 'python',
  label,
  fitContent = false,
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: '',
        extensions: [
          basicSetup,
          languageConfig.of([]),
          editorTheme,
          codeColours,
          readOnlyConfig.of(readOnlyExtension(false)),
          autocompleteConfig.of(autocompleteExtension(false)),
          highlightConfig.of(highlightExtension([])),
          labelConfig.of(labelExtension(label)),
          EditorView.updateListener.of((update) => {
            const isExternal = update.transactions.some(
              (transaction) => transaction.annotation(externalUpdate) === true,
            );

            if (update.docChanged && !isExternal) {
              onChangeRef.current?.(update.state.doc.toString());
            }
          }),
        ],
      }),
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // before the value, so new code is coloured once
  useEffect(() => {
    viewRef.current?.dispatch({ effects: languageConfig.reconfigure(languages[language]) });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;

    if (!view) {
      return;
    }

    const nextValue = value.replace(/\r\n?/g, '\n');

    if (view.state.doc.toString() !== nextValue) {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: nextValue,
        },
        annotations: [externalUpdate.of(true), Transaction.addToHistory.of(false)],
      });
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlyConfig.reconfigure(readOnlyExtension(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: autocompleteConfig.reconfigure(autocompleteExtension(autocomplete && !readOnly)),
    });
  }, [autocomplete, readOnly]);

  // the accessible name follows the language
  useEffect(() => {
    viewRef.current?.dispatch({ effects: labelConfig.reconfigure(labelExtension(label)) });
  }, [label]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: highlightConfig.reconfigure(highlightExtension(highlightLines ?? [])),
    });
  }, [highlightLines]);

  return (
    <div
      ref={containerRef}
      className={cn('font-mono', fitContent && '[&_.cm-content]:min-h-0! [&_.cm-editor]:min-h-0!')}
    />
  );
}
