import type { ExamContent } from '@codemark/contracts';
import { normalizeOutput } from './compare';

const WORD = /[\p{L}\p{N}_]/u;
const DIGIT = /\p{N}/u;

// Whole strings that are an ID, a SHA-256 or a time. They can't carry a test's text, and a short
// hidden output such as `12` or `36` would match parts of them by chance (`2026-12-01T09:36`).
const STRUCTURED = [
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{64}$/,
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
];

/** The text to look for: the comparison rule's normal form, without surrounding whitespace. */
function needleOf(text: string): string {
  return normalizeOutput(text).trim();
}

/** True when position `at` continues the word or number that ends or starts at `from`. */
function continues(haystack: string, at: number, from: number): boolean {
  const char = haystack[at];
  if (char === undefined) return false;
  if (WORD.test(char)) return true;
  // A decimal point or comma between digits: `5` is part of `10.5` and of `10,5`.
  const beyond = haystack[at + (at - from)];
  return (
    (char === '.' || char === ',') &&
    DIGIT.test(haystack[from]!) &&
    beyond !== undefined &&
    DIGIT.test(beyond)
  );
}

/**
 * True when `needle` appears in `haystack` and isn't part of a longer word or number,
 * so a hidden output `9` is found in "got 9" but not in "19" or "10.9".
 */
function containsWhole(haystack: string, needle: string): boolean {
  const startsWithWord = WORD.test(needle[0]!);
  const endsWithWord = WORD.test(needle.at(-1)!);
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) {
    const last = i + needle.length - 1;
    const startOk = !startsWithWord || !continues(haystack, i - 1, i);
    const endOk = !endsWithWord || !continues(haystack, last + 1, last);
    if (startOk && endOk) return true;
  }
  return false;
}

type Secret = { needle: string; where: string };

/**
 * SEC-1 test helper: throws when a hidden test's input or expected output of `exam` appears in
 * `json` (a parsed response body, or its raw text, which is parsed first when it is JSON). Every
 * string value and object key is checked, after the comparison rule's normalisation, for the
 * hidden text as a whole word or number.
 * Public tests' inputs and expected outputs are allowed: a string equal to one of them isn't
 * checked, and hidden text equal to one of them, or empty after trimming, isn't looked for.
 * Numbers, booleans and strings that are exactly a UUID, a SHA-256 hex or an ISO date-time aren't
 * checked: test inputs and outputs are text, and those values can't carry it.
 */
export function expectNoHiddenData(json: unknown, exam: ExamContent): void {
  const tests = exam.tasks.flatMap((task) => task.tests.map((test) => ({ task, test })));
  const allowed = new Set(
    tests
      .filter(({ test }) => test.visibility === 'public')
      .flatMap(({ test }) => [needleOf(test.input), needleOf(test.expectedOutput)]),
  );
  const secrets: Secret[] = tests
    .filter(({ test }) => test.visibility === 'hidden')
    .flatMap(({ task, test }) =>
      (['input', 'expectedOutput'] as const).map((field) => ({
        needle: needleOf(test[field]),
        where: `the ${field} of hidden test ${test.id} in task ${task.id}`,
      })),
    )
    .filter(({ needle }) => needle !== '' && !allowed.has(needle));

  const check = (text: string, path: string) => {
    if (allowed.has(needleOf(text)) || STRUCTURED.some((re) => re.test(text))) return;
    const haystack = normalizeOutput(text);
    for (const secret of secrets) {
      if (containsWhole(haystack, secret.needle)) {
        throw new Error(`SEC-1: ${secret.where} appears at ${path}`);
      }
    }
  };

  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      check(value, path);
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${path}[${i}]`));
    } else if (value !== null && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        check(key, `${path} (key "${key}")`);
        walk(item, `${path}.${key}`);
      }
    }
  };
  walk(typeof json === 'string' ? parsedText(json) : json, '$');
}

/**
 * Raw response text, as the value it encodes: in JSON a newline is the two characters `\n` and
 * `č` may be `\u010d`, so the text itself would hide a test with more lines or such a character.
 * Text that isn't JSON, or is only a number, `true`, `false` or `null`, stays text to check.
 */
function parsedText(text: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  const isValue = typeof parsed === 'string' || (typeof parsed === 'object' && parsed !== null);
  return isValue ? parsed : text;
}
