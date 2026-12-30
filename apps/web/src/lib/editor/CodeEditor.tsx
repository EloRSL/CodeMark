import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import type { Language } from '@codemark/contracts';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { sql, SQLite } from '@codemirror/lang-sql';
import { autocompletion } from '@codemirror/autocomplete';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import {
  Annotation,
  Compartment,
  EditorState,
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
 * One step of indentation: the one the code's first block has, else `usual`.
 * CodeMirror needs the right one: with another, Enter leaves the block or breaks its indentation.
 */
function blockIndent(
  code: string,
  blockHeader: RegExp,
  commentLine: RegExp,
  usual: string,
): string {
  let header: string | undefined; // how far in the last line is, when it starts a block
  let comment: string | undefined; // the step of a comment, for a block without code yet
  // line by line: one expression over the whole code took seconds for code made to slow it down
  for (const line of code.split('\n')) {
    if (!line.trim()) continue;
    const inBlock = header !== undefined && line.startsWith(header);
    const step = inBlock ? /^( +|\t+)\S/.exec(line.slice(header!.length))?.[1] : undefined;
    if (commentLine.test(line)) {
      comment ??= step;
      continue;
    }
    if (step) return step;
    header = blockHeader.exec(line)?.[1];
  }
  return comment ?? usual;
}
// s: without it, U+2028 in a comment stops each `.*` and makes this take seconds again
const PYTHON_BLOCK =
  /^([ \t]*)(?:async[ \t]+)?(?:def|class|if|elif|else|for|while|with|try|except|finally|match|case)\b.*:[ \t]*(?:#.*)?$/s;
// (?=\S): without it, a line that starts with many spaces takes seconds
const JAVASCRIPT_BLOCK = /^([ \t]*)(?=\S).*\{[ \t]*(?:\/\/.*)?$/s;

// "text", 'text' and // comments, kept as they are; then `text` and /* comments */
// shortcut: a regular expression with ` or /* in it hides code, use the syntax tree if that matters
const JAVASCRIPT_TEXTS =
  /("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|\/\/[^\n]*)|`(?:[^`\\]|\\.)*`?|\/\*.*?(?:\*\/[ \t]*|$)/gs;

/** The code without what can hold lines that aren't code: `text` and comments of several lines. */
function withoutLongTexts(code: string): string {
  return code.replace(JAVASCRIPT_TEXTS, (text: string, kept: string | undefined, at: number) => {
    const endsLine = (code[at + text.length] ?? '\n') === '\n';
    return kept ?? (endsLine ? '//' : ''); // on its own line, a comment still shows the step
  });
}

// a Record, so a new language doesn't compile until it's here
const languages: Record<Language, Extension> = {
  python: [
    python(),
    indentUnit.compute(['doc'], ({ doc }) =>
      blockIndent(doc.toString(), PYTHON_BLOCK, /^[ \t]*#/, '    '),
    ),
  ],
  sql: sql({ dialect: SQLite }),
  javascript: [
    javascript(),
    indentUnit.compute(['doc'], ({ doc }) =>
      blockIndent(withoutLongTexts(doc.toString()), JAVASCRIPT_BLOCK, /^[ \t]*\/\//, '  '),
    ),
  ],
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
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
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
    border: '1px solid var(--border)',
    borderRadius: '6px',
    overflow: 'hidden',
  },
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
