import type { Language } from '@codemark/contracts';
import { javascriptLanguage } from '@codemirror/lang-javascript';
import { SQLite } from '@codemirror/lang-sql';
import { highlightCode, tagHighlighter } from '@lezer/highlight';
import type { ReactNode } from 'react';
import { CODE_COLOURS } from './codeColours';
import { PYTHON_COLOURS } from './pythonColours';

// the "class" of a part is its colour
const highlighter = tagHighlighter(CODE_COLOURS.map(({ tag, color }) => ({ tag, class: color })));
const parsers = { sql: SQLite.language.parser, javascript: javascriptLanguage.parser };

// numbers with their punctuation, or one word for a value that isn't text
const NUMERIC = /^(?=\D*\d)[\s\d.,+\-()[\]{}]+$/;
const WORDS = {
  python: /^(True|False|None)$/,
  javascript: /^(true|false|null|undefined|NaN|-?Infinity)$/,
};

function coloured(text: string, color: string, key?: number) {
  return (
    <span key={key} style={{ color }}>
      {text}
    </span>
  );
}

function source(code: string, language: 'sql' | 'javascript'): ReactNode {
  const parts: ReactNode[] = [];
  highlightCode(
    code,
    parsers[language].parse(code),
    highlighter,
    (text, color) => parts.push(color ? coloured(text, color, parts.length) : text),
    () => parts.push('\n'),
  );
  return parts;
}

function quoted(text: string) {
  const quote = text.includes('"') && !text.includes("'") ? "'" : '"';
  // only a text with both marks needs an escape
  const literal = `${quote}${text.replaceAll(quote, `\\${quote}`)}${quote}`;
  return coloured(literal, PYTHON_COLOURS.string);
}

/** An array or object as JavaScript's console.log shows it. */
function isJson(text: string): boolean {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false; // not JSON, so it is shown as text
  }
}

/** The rows an SQL program prints, one a line with | between the columns (SQL_PROGRAM). */
function rows(text: string): ReactNode {
  // shortcut: a text with | in it shows as two cells; only the colours and quotes are off
  return text.split('\n').map((row, line) => (
    <span key={line}>
      {line > 0 && '\n'}
      {row.split('|').map((cell, column) => (
        <span key={column}>
          {column > 0 && '|'}
          {cell === 'NULL' || (cell.trim() && Number.isFinite(Number(cell)))
            ? coloured(cell, PYTHON_COLOURS.number)
            : coloured(`'${cell.replaceAll("'", "''")}'`, PYTHON_COLOURS.string)}
        </span>
      ))}
    </span>
  ));
}

/**
 * One value of a test, coloured by what it is in the task's language. A value is data, so Python
 * and JavaScript show it as the literal it would be. An SQL test's input is SQL itself (its tables),
 * and its output is rows.
 */
export function testValue(value: string, language: Language, isInput: boolean): ReactNode {
  const text = value.replace(/\n$/, '');
  if (language === 'sql') return isInput ? source(text, 'sql') : rows(text);
  if (NUMERIC.test(text) || WORDS[language].test(text))
    return coloured(text, PYTHON_COLOURS.number);
  if (language === 'javascript' && isJson(text)) return source(text, 'javascript');
  return quoted(text);
}
