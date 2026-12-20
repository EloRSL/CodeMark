import {
  AiDraftResponse,
  LIMITS,
  Task,
  type CheckSummary,
  type GradingRequest,
} from '@codemark/contracts';
import { checkGradingAnswer, disagreeing, numberLines, runsPoints } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createAiProvider } from './index';

const C = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const criteria = [
  { id: C(301), name: 'Reads the input correctly', description: '', maxPoints: 1 },
  { id: C(302), name: 'Uses a loop over the digits', description: '', maxPoints: 2 },
  { id: C(303), name: 'Handles negative numbers', description: '', maxPoints: 1 },
];
const request = (code: string, check: CheckSummary | null): GradingRequest => ({
  task: {
    title: 'Sum of digits',
    instructions: 'Read an integer n and print the sum of its digits.',
  },
  criteria,
  numberedCode: numberLines(code),
  check,
});

// docs/demo-data.md student code; expected values from docs/gate1.md step 12
const ana = 'n = int(input())\nprint(sum(int(d) for d in str(abs(n))))\n';
const bor = 'n = int(input())\ntotal = 0\nfor d in str(n):\n    total += int(d)\nprint(total)\n';
const cvetka =
  'n = int(input())\ntotal = 0\nfor d in str(abs(n))\n    total += int(d)\nprint(total)\n';

describe('AI fake', () => {
  const provider = createAiProvider(env);

  it.each([
    ['Ana', ana, { passed: 3, total: 3, firstFailure: null }, [1, 2, 1], 3, false],
    [
      'Bor',
      bor,
      { passed: 2, total: 3, firstFailure: { kind: 'error', errorType: 'ValueError' } },
      [0.5, 1, 0.5],
      2,
      false,
    ],
    [
      'Cvetka',
      cvetka,
      { passed: 0, total: 3, firstFailure: { kind: 'error', errorType: 'SyntaxError' } },
      [0.5, 1, 0.5],
      1,
      true,
    ],
  ] as const)('gives the Gate 1 values for %s', async (_, code, check, points, runs, smallTypo) => {
    const { raw, usage } = await provider.suggestScores(request(code, check));
    const result = checkGradingAnswer(raw, request(code, check), code);
    if (!result.ok) throw new Error(result.error);

    expect(result.flagged).toEqual([]);
    expect(result.answer.criteria.map((c) => c.points)).toEqual(points);
    for (const c of result.answer.criteria)
      expect(c.quotes).toEqual([{ line: 1, text: 'n = int(input())' }]);
    expect(result.answer.runs.smallTypo).toBe(smallTypo);
    expect(runsPoints({ maxPoints: 3, ...check, smallTypo })).toBe(runs);
    expect(usage).toEqual({ model: 'fake', inputTokens: 0, outputTokens: 0, neurons: 0 });
    expect(raw).toBe(JSON.stringify(JSON.parse(raw)));
  });

  it.each([
    [{ passed: 3, total: 3, firstFailure: null }, 'Fake grader: all hidden tests passed.'],
    [
      { passed: 2, total: 3, firstFailure: { kind: 'wrong_output', errorType: null } },
      'Fake grader: 2 of 3 hidden tests passed.',
    ],
    [null, 'Fake grader: no tests ran.'],
  ] as const)('writes the reason for %j', async (check, reason) => {
    const { raw } = await provider.suggestScores(request(ana, check));
    expect(JSON.parse(raw).criteria[0].reason).toBe(reason);
  });

  it('gives half points, no smallTypo and no quotes without a check or code', async () => {
    const { raw } = await provider.suggestScores(request('\n  \n', null));
    expect(JSON.parse(raw)).toEqual({
      criteria: criteria.map((c) => ({
        criterionId: c.id,
        points: c.maxPoints / 2,
        reason: 'Fake grader: no tests ran.',
        quotes: [],
      })),
      runs: { smallTypo: false, reason: 'Fake grader: no hidden test passed.' },
    });
  });

  it('gives half points and no smallTypo for a task without hidden tests', async () => {
    const { raw } = await provider.suggestScores(
      request(ana, { passed: 0, total: 0, firstFailure: null }),
    );
    const answer = JSON.parse(raw);
    expect(answer.criteria.map((c: { points: number }) => c.points)).toEqual([0.5, 1, 0.5]);
    expect(answer.runs.smallTypo).toBe(false);
  });

  it('disagrees in a repeat when the code says so, from both ends of the scale (S46)', async () => {
    const told = `# fake: disagree\n${ana}`;
    const points = async (code: string, round?: number) =>
      JSON.parse(
        (await provider.suggestScores(request(code, null), undefined, round)).raw,
      ).criteria.map((c: { points: number }) => c.points);
    // usual points without a check: half, floored; 0 for a criterion of 0.5
    const half = { id: C(304), name: 'Tiny', description: '', maxPoints: 0.5 };
    const withHalf = (code: string, round: number) =>
      provider.suggestScores(
        { ...request(code, null), criteria: [...criteria, half] },
        undefined,
        round,
      );

    expect(await points(told)).toEqual([0.5, 1, 0.5]);
    expect(await points(told, 1)).toEqual([0.5, 1, 0.5]);
    expect(await points(told, 2)).toEqual([0, 0, 0]);
    expect(await points(ana, 2)).toEqual([0.5, 1, 0.5]);
    const tiny = (raw: string) => JSON.parse(raw).criteria[3].points;
    expect(tiny((await withHalf(told, 1)).raw)).toBe(0);
    expect(tiny((await withHalf(told, 3)).raw)).toBe(0.5);
  });

  it('makes a 1-point criterion disagree only when the code passes every test (S46)', async () => {
    const told = `# fake: disagree\n${ana}`;
    const roundPoints = async (check: CheckSummary, round: number) =>
      JSON.parse((await provider.suggestScores(request(told, check), undefined, round)).raw)
        .criteria as { criterionId: string; points: number }[];
    const rounds = async (check: CheckSummary) =>
      disagreeing([await roundPoints(check, 1), await roundPoints(check, 2)], criteria);
    // all pass: 1 then 0, over the margin of 0.5; one failed: 0.5 then 0, within it
    expect(await rounds({ passed: 3, total: 3, firstFailure: null })).toEqual([
      C(301),
      C(302),
      C(303),
    ]);
    const failed = {
      passed: 2,
      total: 3,
      firstFailure: { kind: 'wrong_output', errorType: null },
    } as const;
    expect(await rounds(failed)).toEqual([C(302)]);
  });

  it('is named fake', () => {
    expect(provider.name).toBe('fake');
  });

  it('quotes the first non-empty line with its number', async () => {
    const { raw } = await provider.suggestScores(request('\n\n  x = 1\n', null));
    expect(JSON.parse(raw).criteria[0].quotes).toEqual([{ line: 3, text: '  x = 1' }]);
  });
});

describe('AI fake drafts (S45)', () => {
  const provider = createAiProvider(env);
  const draftTask = { title: 'Echo', instructions: 'Print the input.' };
  const withIds = <T extends object>(items: T[]) =>
    items.map((item) => ({ ...item, id: crypto.randomUUID() }));
  const rubric = async (hasHiddenTests: boolean) =>
    withIds<{ kind: string }>(
      JSON.parse((await provider.draftRubric({ task: draftTask, hasHiddenTests })).raw).criteria,
    );
  const tests = async () =>
    withIds(
      JSON.parse((await provider.draftTests({ task: draftTask, hasHiddenTests: false })).raw).tests,
    );
  const response = (draft: object) =>
    AiDraftResponse.parse({ ...draft, neuronsUsed: 0, model: 'fake' });
  const task = (criteria: unknown[], testCases: unknown[]) =>
    Task.parse({
      id: crypto.randomUUID(),
      ...draftTask,
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria,
      tests: testCases,
    });

  it('drafts what a new task can save, in the order of the description', async () => {
    // 1. A task with only instructions: no 'runs' criterion, and the task saves without tests.
    const first = await rubric(false);
    response({ part: 'rubric', criteria: first });
    expect(first.map((c) => c.kind)).toEqual(['ai', 'ai']);
    task(first, []);
    // 2. Tests within the draft counts; the task saves with them.
    const drafted = await tests();
    response({ part: 'tests', tests: drafted });
    task(first, drafted);
    // 3. With hidden tests, the rubric adds 'runs', and the task still saves.
    const second = await rubric(true);
    response({ part: 'rubric', criteria: second });
    expect(second.map((c) => c.kind)).toEqual(['runs', 'ai', 'ai']);
    task(second, drafted);
  });

  it('refuses a draft outside its counts', () => {
    const criterion = { id: crypto.randomUUID(), name: 'A', description: '', maxPoints: 1 };
    const runs = { ...criterion, kind: 'runs' as const };
    const ai = { ...criterion, kind: 'ai' as const };
    const test = (visibility: 'public' | 'hidden') => ({
      id: crypto.randomUUID(),
      visibility,
      input: '',
      expectedOutput: '',
    });
    const ok = (draft: object) =>
      AiDraftResponse.safeParse({ ...draft, neuronsUsed: 0, model: 'fake' }).success;
    expect(ok({ part: 'rubric', criteria: [ai] })).toBe(false);
    expect(ok({ part: 'rubric', criteria: [runs, runs] })).toBe(false);
    expect(ok({ part: 'rubric', criteria: Array(7).fill(ai) })).toBe(false);
    expect(ok({ part: 'rubric', criteria: [runs, ...Array(5).fill(ai)] })).toBe(true);
    const of = (pub: number, hidden: number) => [
      ...Array.from({ length: pub }, () => test('public')),
      ...Array.from({ length: hidden }, () => test('hidden')),
    ];
    expect(ok({ part: 'tests', tests: of(1, 2) })).toBe(true);
    expect(ok({ part: 'tests', tests: of(3, 8) })).toBe(true);
    for (const [pub, hidden] of [
      [0, 2],
      [4, 2],
      [1, 1],
      [1, 9],
    ] as const) {
      expect(ok({ part: 'tests', tests: of(pub, hidden) })).toBe(false);
    }
  });
});

describe('createAiProvider', () => {
  it('throws for an unknown AI_PROVIDER', () => {
    expect(() => createAiProvider({ ...env, AI_PROVIDER: 'other' })).toThrow(
      "AI_PROVIDER 'other' is not available",
    );
  });
});
