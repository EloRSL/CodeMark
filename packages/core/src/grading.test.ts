import {
  AiDraftResponse,
  LIMITS,
  type GradingRequest,
  type StoredTestResult,
} from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import {
  buildCheckSummary,
  checkDraftAnswer,
  checkGradingAnswer,
  disagreeing,
  floorToHalf,
  numberLines,
  runsPoints,
} from './grading';

describe('floorToHalf', () => {
  it.each([
    [0, 0],
    [0.49, 0],
    [0.5, 0.5],
    [1.99, 1.5],
    [2, 2],
    [(3 * 2) / 3, 2], // float noise must not drop a whole step
    [3 / 3, 1],
  ])('floors %d to %d', (x, expected) => {
    expect(floorToHalf(x)).toBe(expected);
  });
});

describe('runsPoints', () => {
  it.each([
    ['all pass', { maxPoints: 3, passed: 3, total: 3, smallTypo: false }, 3],
    ['all pass, smallTypo ignored', { maxPoints: 3, passed: 3, total: 3, smallTypo: true }, 3],
    ['some pass', { maxPoints: 3, passed: 2, total: 3, smallTypo: false }, 2],
    ['some pass, smallTypo ignored', { maxPoints: 3, passed: 1, total: 3, smallTypo: true }, 2],
    ['some pass, rounded down', { maxPoints: 2, passed: 1, total: 4, smallTypo: false }, 1],
    ['none pass', { maxPoints: 3, passed: 0, total: 3, smallTypo: false }, 0],
    ['none pass with smallTypo', { maxPoints: 3, passed: 0, total: 3, smallTypo: true }, 1],
    [
      'none pass with smallTypo, rounded down',
      { maxPoints: 2, passed: 0, total: 4, smallTypo: true },
      0.5,
    ],
    ['no tests', { maxPoints: 3, passed: 0, total: 0, smallTypo: false }, 0],
  ])('%s', (_, input, expected) => {
    expect(runsPoints(input)).toBe(expected);
  });
});

const result = (overrides: Partial<StoredTestResult>): StoredTestResult => ({
  testId: '00000000-0000-4000-8000-000000000403',
  passed: true,
  timedOut: false,
  exitCode: 0,
  stdout: '',
  stderr: '',
  durationMs: 10,
  ...overrides,
});
const traceback = (last: string) =>
  `Traceback (most recent call last):\n  File "main.py", line 3, in <module>\n${last}\n\n`;

describe('buildCheckSummary', () => {
  it.each([
    ['no tests', [], { passed: 0, total: 0, firstFailure: null }],
    ['all pass', [result({}), result({})], { passed: 2, total: 2, firstFailure: null }],
    [
      'wrong output',
      [result({}), result({ passed: false, stdout: '8\n' })],
      { passed: 1, total: 2, firstFailure: { kind: 'wrong_output', errorType: null } },
    ],
    [
      'timeout before an error',
      [result({ passed: false, timedOut: true }), result({ passed: false, exitCode: 1 })],
      { passed: 0, total: 2, firstFailure: { kind: 'timeout', errorType: null } },
    ],
    [
      'error keeps only the exception name',
      [
        result({}),
        result({
          passed: false,
          exitCode: 1,
          stderr: traceback("ValueError: invalid literal for int() with base 10: '-'"),
        }),
      ],
      { passed: 1, total: 2, firstFailure: { kind: 'error', errorType: 'ValueError' } },
    ],
    [
      'dotted exception name',
      [
        result({
          passed: false,
          exitCode: 1,
          stderr: traceback('json.decoder.JSONDecodeError: x'),
        }),
      ],
      {
        passed: 0,
        total: 1,
        firstFailure: { kind: 'error', errorType: 'json.decoder.JSONDecodeError' },
      },
    ],
    [
      'error without a name',
      [result({ passed: false, exitCode: 137, stderr: 'Segmentation fault (core dumped)\n' })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: null } },
    ],
    [
      'a hidden input written alone to stderr is not a name',
      [result({ passed: false, exitCode: 1, stderr: 'secret_input_42\n' })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: null } },
    ],
    [
      'a blank last line after the traceback',
      [result({ passed: false, exitCode: 1, stderr: traceback('ValueError: x') + '  \n' })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: 'ValueError' } },
    ],
    [
      'text before the name',
      [result({ passed: false, exitCode: 1, stderr: 'abc ValueError: x' })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: null } },
    ],
    [
      'a name that only starts with Error',
      [result({ passed: false, exitCode: 1, stderr: 'ErrorX: y' })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: null } },
    ],
    [
      'error with empty stderr',
      [result({ passed: false, exitCode: 1 })],
      { passed: 0, total: 1, firstFailure: { kind: 'error', errorType: null } },
    ],
  ])('%s', (_, results, expected) => {
    expect(buildCheckSummary(results)).toEqual(expected);
  });

  it.each(['KeyboardInterrupt', 'SystemExit', 'UserWarning', 'BaseException'])(
    'keeps %s',
    (name) => {
      const failed = result({ passed: false, exitCode: 1, stderr: traceback(`${name}: x`) });
      expect(buildCheckSummary([failed]).firstFailure).toEqual({ kind: 'error', errorType: name });
    },
  );
});

describe('numberLines', () => {
  it.each([
    ['a = 1\nprint(a)', '1: a = 1\n2: print(a)'],
    ['a = 1\r\n\r\nprint(a)\r', '1: a = 1\n2: \n3: print(a)\n4: '],
    ['', '1: '],
  ])('numbers %j', (code, expected) => {
    expect(numberLines(code)).toBe(expected);
  });
});

const C1 = '00000000-0000-4000-8000-000000000301';
const C2 = '00000000-0000-4000-8000-000000000302';
const OTHER = '00000000-0000-4000-8000-000000000399';
const code =
  'n = int(input())\r\ntotal = 0\r\nfor d in str(abs(n)):\r\n    total += int(d)\r\nprint(total)\r\n';
const request: GradingRequest = {
  task: { title: 'Sum of digits', instructions: 'Print the sum of the digits of n.' },
  criteria: [
    { id: C1, name: 'Reads the input', description: '', maxPoints: 1 },
    { id: C2, name: 'Uses a loop', description: '', maxPoints: 2 },
  ],
  numberedCode: numberLines(code),
  check: { passed: 3, total: 3, firstFailure: null },
};
const runs = { smallTypo: false, reason: '' };
const answer = (criteria: unknown[]) => JSON.stringify({ criteria, runs });
const c1 = {
  criterionId: C1,
  points: 1,
  reason: 'Reads n.',
  quotes: [{ line: 1, text: 'n = int(input())' }],
};
const c2 = {
  criterionId: C2,
  points: 1.5,
  reason: 'Loops.',
  quotes: [{ line: 3, text: '  for d in str(abs(n)):  ' }],
};

describe('checkGradingAnswer', () => {
  it('accepts a valid answer and keeps matching quotes', () => {
    expect(checkGradingAnswer(answer([c1, c2]), request, code)).toEqual({
      ok: true,
      answer: { criteria: [c1, c2], runs },
      flagged: [],
    });
  });

  it('accepts JSON in a Markdown fence with text around it', () => {
    const raw = 'Here is the result:\n```json\n' + answer([c1, c2]) + '\n```\nDone.';
    expect(checkGradingAnswer(raw, request, code)).toMatchObject({ ok: true, flagged: [] });
  });

  it.each([
    ['not JSON', 'I cannot grade this.'],
    ['broken JSON', '{"criteria": [}'],
    ['empty', ''],
    ['wrong shape', JSON.stringify({ criteria: 'none', runs })],
    ['missing runs', JSON.stringify({ criteria: [c1, c2] })],
    ['reason too long', answer([c1, { ...c2, reason: 'x'.repeat(601) }])],
    ['missing criterion', answer([c1])],
    ['duplicate criterion', answer([c1, c2, c2])],
    ['extra criterion', answer([c1, c2, { ...c2, criterionId: OTHER }])],
    ['points above max', answer([c1, { ...c2, points: 2.5 }])],
    ['negative points', answer([c1, { ...c2, points: -0.5 }])],
    ['points not a multiple of 0.5', answer([c1, { ...c2, points: 1.25 }])],
  ])('rejects %s', (_, raw) => {
    const check = checkGradingAnswer(raw, request, code);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.error).not.toBe('');
  });

  it('matches a quote of an indented line without its indent', () => {
    const indented = 'def f(x):\n    return x\n';
    const quoted = { ...c1, quotes: [{ line: 2, text: 'return x' }] };
    expect(checkGradingAnswer(answer([quoted, c2]), request, indented)).toMatchObject({
      ok: true,
      answer: { criteria: [quoted, { ...c2, quotes: [] }] },
      flagged: [C2],
    });
  });

  it('drops wrong quotes and flags their criterion without failing', () => {
    const bad = {
      ...c2,
      quotes: [
        { line: 2, text: 'total = 1' }, // wrong text
        { line: 9, text: 'print(total)' }, // no such line
        { line: 5, text: 'print(total)' },
      ],
    };
    expect(checkGradingAnswer(answer([c1, bad]), request, code)).toEqual({
      ok: true,
      answer: { criteria: [c1, { ...c2, quotes: [{ line: 5, text: 'print(total)' }] }], runs },
      flagged: [C2],
    });
  });
});

describe('disagreeing', () => {
  const round = (...points: [string, number][]) =>
    points.map(([criterionId, p]) => ({ criterionId, points: p }));
  // margins: a 0.5 (max 1), b 1 (max 4), c 2.5 (max 10)
  const criteria = [
    { id: 'a', maxPoints: 1 },
    { id: 'b', maxPoints: 4 },
    { id: 'c', maxPoints: 10 },
  ];

  it('lists the criteria whose spread is over the margin, in the given order', () => {
    const rounds = [round(['c', 2], ['b', 1], ['a', 0]), round(['a', 1], ['b', 2], ['c', 5])];
    // a: 1 > 0.5; b: 1, not over 1; c: 3 > 2.5
    expect(disagreeing(rounds, criteria)).toEqual(['a', 'c']);
  });

  it('takes the highest and lowest of all rounds', () => {
    const rounds = [round(['b', 2]), round(['b', 3]), round(['b', 1.5])];
    expect(disagreeing(rounds, criteria)).toEqual(['b']); // 3 - 1.5 = 1.5 > 1
    expect(disagreeing(rounds.slice(0, 2), criteria)).toEqual([]); // 1, not over 1
  });

  it('keeps the margin at 0.5 for small criteria', () => {
    expect(disagreeing([round(['a', 0.5]), round(['a', 1])], criteria)).toEqual([]);
    expect(disagreeing([round(['a', 0]), round(['a', 0.5])], criteria)).toEqual([]);
  });

  it('needs points from two rounds, and skips failed rounds', () => {
    expect(disagreeing([], criteria)).toEqual([]);
    expect(disagreeing([round(['a', 0])], criteria)).toEqual([]);
    expect(disagreeing([round(['a', 0]), null], criteria)).toEqual([]);
    expect(disagreeing([round(['a', 0]), null, round(['a', 1])], criteria)).toEqual(['a']);
    expect(disagreeing([round(['a', 0]), round(['b', 4])], criteria)).toEqual([]);
  });
});

describe('checkDraftAnswer', () => {
  const task = { title: 'Echo', instructions: 'Print the input.' };
  const withTests = { task, hasHiddenTests: true };
  const without = { task, hasHiddenTests: false };
  const criterion = (name: string, kind: 'ai' | 'runs' = 'ai', description = 'Fine.') => ({
    name,
    description,
    maxPoints: 1.5,
    kind,
  });
  const test = (visibility: 'public' | 'hidden', input = '1\n', expectedOutput = '1\n') => ({
    visibility,
    input,
    expectedOutput,
  });
  const tests = (pub: number, hidden: number) => [
    ...Array.from({ length: pub }, (_, i) => test('public', `${i}\n`)),
    ...Array.from({ length: hidden }, (_, i) => test('hidden', `${i + 10}\n`)),
  ];
  const rubric = (criteria: object[], request = withTests) =>
    checkDraftAnswer(JSON.stringify({ criteria }), 'rubric', request);
  const testsDraft = (list: object[]) =>
    checkDraftAnswer(JSON.stringify({ tests: list }), 'tests', without);
  const error = (check: ReturnType<typeof checkDraftAnswer>) => (check.ok ? null : check.error);

  it('gives a rubric new IDs, keeps the rest, and passes AiDraftResponse', () => {
    const answer = [criterion('Correct', 'runs'), criterion('Reads'), criterion('Loop')];
    const check = rubric(answer);
    if (!check.ok || check.part !== 'rubric') throw new Error(JSON.stringify(check));
    expect(check.criteria).toEqual(answer.map((c) => ({ ...c, id: expect.any(String) })));
    const ids = check.criteria.map((c) => c.id);
    expect(new Set(ids).size).toBe(3);
    AiDraftResponse.parse({ ...check, neuronsUsed: 0, model: 'fake' });
  });

  it('gives tests new IDs, keeps the rest, and passes AiDraftResponse', () => {
    const answer = tests(2, 3);
    const check = testsDraft(answer);
    if (!check.ok || check.part !== 'tests') throw new Error(JSON.stringify(check));
    expect(check.tests).toEqual(answer.map((t) => ({ ...t, id: expect.any(String) })));
    expect(new Set(check.tests.map((t) => t.id)).size).toBe(5);
    AiDraftResponse.parse({ ...check, neuronsUsed: 0, model: 'fake' });
  });

  it('takes the JSON out of a Markdown fence, and refuses what is not JSON', () => {
    const fenced =
      '```json\n' + JSON.stringify({ criteria: [criterion('A'), criterion('B')] }) + '\n```';
    expect(checkDraftAnswer(fenced, 'rubric', withTests).ok).toBe(true);
    expect(error(checkDraftAnswer('Here is a rubric.', 'rubric', withTests))).toBe(
      'The answer is not valid JSON.',
    );
  });

  it('refuses a missing field and a value its schema refuses', () => {
    const noPoints = { name: 'A', description: '', kind: 'ai' };
    expect(error(rubric([noPoints, criterion('B')]))).toContain('maxPoints');
    expect(error(rubric([{ ...criterion('A'), maxPoints: 0.3 }, criterion('B')]))).toContain(
      'maxPoints',
    );
    expect(error(testsDraft([{ ...test('public'), visibility: 'secret' }]))).toContain(
      'visibility',
    );
    // the tests part takes no criteria, and the rubric part no tests
    expect(checkDraftAnswer(JSON.stringify({ criteria: [] }), 'tests', without).ok).toBe(false);
  });

  it('takes LIMITS.draftCriteria criteria', () => {
    const { min, max } = LIMITS.draftCriteria;
    const many = (n: number) => Array.from({ length: n }, (_, i) => criterion(`C${i}`));
    expect(rubric(many(min)).ok).toBe(true);
    expect(rubric(many(max)).ok).toBe(true);
    expect(error(rubric(many(min - 1)))).toBe(`Give ${min} to ${max} criteria, got ${min - 1}.`);
    expect(error(rubric(many(max + 1)))).toBe(`Give ${min} to ${max} criteria, got ${max + 1}.`);
  });

  it('takes one "runs" criterion only when the task has a hidden test', () => {
    const one = [criterion('Correct', 'runs'), criterion('Reads')];
    expect(rubric(one).ok).toBe(true);
    expect(error(rubric(one, without))).toBe(
      'The task has no hidden test, so give no criterion of kind "runs".',
    );
    expect(rubric([criterion('A'), criterion('B')], without).ok).toBe(true);
    expect(error(rubric([criterion('A', 'runs'), criterion('B', 'runs')]))).toBe(
      'Give at most one criterion of kind "runs".',
    );
  });

  it('takes descriptions of at most LIMITS.draftTextChars characters', () => {
    const n = LIMITS.draftTextChars;
    expect(rubric([criterion('A', 'ai', 'x'.repeat(n)), criterion('B')]).ok).toBe(true);
    expect(error(rubric([criterion('A'), criterion('Long', 'ai', 'x'.repeat(n + 1))]))).toBe(
      `The description of "Long" is longer than ${n} characters.`,
    );
  });

  it('takes LIMITS.draftPublicTests public and LIMITS.draftHiddenTests hidden tests', () => {
    const pub = LIMITS.draftPublicTests;
    const hid = LIMITS.draftHiddenTests;
    expect(testsDraft(tests(pub.min, hid.min)).ok).toBe(true);
    expect(testsDraft(tests(pub.max, hid.max)).ok).toBe(true);
    expect(error(testsDraft(tests(pub.min - 1, hid.min)))).toBe(
      `Give ${pub.min} to ${pub.max} public tests, got ${pub.min - 1}.`,
    );
    expect(error(testsDraft(tests(pub.max + 1, hid.min)))).toBe(
      `Give ${pub.min} to ${pub.max} public tests, got ${pub.max + 1}.`,
    );
    expect(error(testsDraft(tests(pub.min, hid.min - 1)))).toBe(
      `Give ${hid.min} to ${hid.max} hidden tests, got ${hid.min - 1}.`,
    );
    expect(error(testsDraft(tests(pub.min, hid.max + 1)))).toBe(
      `Give ${hid.min} to ${hid.max} hidden tests, got ${hid.max + 1}.`,
    );
  });

  it('takes inputs and expected outputs of at most LIMITS.draftTextChars characters', () => {
    const n = LIMITS.draftTextChars;
    const at = (input: string, output: string) => [
      test('public'),
      test('hidden'),
      test('hidden', input, output),
    ];
    expect(testsDraft(at('x'.repeat(n), 'y'.repeat(n))).ok).toBe(true);
    const message = `Test 3 has an input or expected output longer than ${n} characters.`;
    expect(error(testsDraft(at('x'.repeat(n + 1), '1')))).toBe(message);
    expect(error(testsDraft(at('1', 'y'.repeat(n + 1))))).toBe(message);
  });
});
