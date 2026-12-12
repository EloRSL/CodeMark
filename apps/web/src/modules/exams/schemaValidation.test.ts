import { ExamSettings, LIMITS, Task } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { schemaValidationKey } from './schemaValidation';

const id = () => crypto.randomUUID();
const criterion = (kind: 'ai' | 'runs') => ({
  id: id(),
  name: 'C',
  description: '',
  maxPoints: 1,
  kind,
});
const tests = (visibility: 'public' | 'hidden', count: number, input = '') =>
  Array.from({ length: count }, () => ({ id: id(), visibility, input, expectedOutput: '' }));
const baseTask = {
  id: id(),
  title: 'T',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [criterion('ai')],
  tests: [],
};

describe('schemaValidationKey', () => {
  it.each([
    [
      { code: 'too_small', origin: 'string', path: ['title'], minimum: 1, inclusive: true },
      'exams.validation.fieldRequired',
    ],
    [
      { code: 'too_big', origin: 'string', path: ['title'], maximum: 200, inclusive: true },
      'exams.validation.stringTooLong',
    ],
    [
      { code: 'too_small', origin: 'number', path: ['maxPoints'], minimum: 0, inclusive: false },
      'exams.validation.numberGreaterThan',
    ],
    [
      {
        code: 'too_small',
        origin: 'number',
        path: ['timeLimitMs'],
        minimum: LIMITS.timeLimitMs.min,
        inclusive: true,
      },
      'exams.validation.timeLimitMinimum',
    ],
    [
      { code: 'too_big', origin: 'number', path: ['maxPoints'], maximum: 100, inclusive: true },
      'exams.validation.numberMaximum',
    ],
    [
      { code: 'not_multiple_of', origin: 'number', path: ['maxPoints'], divisor: 0.5 },
      'exams.validation.numberMultipleOf',
    ],
    [{ code: 'invalid_format', path: ['title'] }, 'exams.validation.invalidFormat'],
    [{ code: 'invalid_type', path: ['title'] }, 'exams.validation.invalidType'],
    [{ code: 'invalid_value', path: ['title'] }, 'exams.validation.invalidValue'],
  ])('maps schema issue %# by code and metadata', (issue, expected) => {
    expect(schemaValidationKey({ ...issue, message: 'Contract message' })).toBe(expected);
  });

  it('maps contract custom issues using their actual messages and limits', () => {
    const validTask = { ...baseTask, criteria: [criterion('ai')] };
    const cases = [
      {
        patch: { tests: tests('public', LIMITS.publicTestsPerTask + 1) },
        key: 'exams.validation.tooManyPublicTests',
      },
      {
        patch: { tests: tests('hidden', LIMITS.hiddenTestsPerTask + 1) },
        key: 'exams.validation.tooManyHiddenTests',
      },
      {
        patch: {
          criteria: [criterion('runs'), criterion('runs')],
          tests: tests('hidden', 1),
        },
        key: 'exams.validation.oneRunsCriterion',
      },
      {
        patch: { criteria: [criterion('runs')] },
        key: 'exams.validation.runsNeedsHiddenTest',
      },
      {
        patch: {
          criteria: [{ ...criterion('ai'), id: baseTask.criteria[0]!.id }, baseTask.criteria[0]!],
        },
        key: 'exams.validation.uniqueCriterionIds',
      },
      {
        patch: {
          tests: [
            { id: id(), visibility: 'public' as const, input: '', expectedOutput: '' },
            { id: baseTask.id, visibility: 'public' as const, input: '', expectedOutput: '' },
            { id: baseTask.id, visibility: 'public' as const, input: '', expectedOutput: '' },
          ],
        },
        key: 'exams.validation.uniqueTestIds',
      },
      {
        patch: { starterCode: 'x'.repeat(LIMITS.codeBytes + 1) },
        key: 'exams.validation.textTooLong',
      },
      {
        patch: { tests: tests('public', 1, 'x'.repeat(LIMITS.testIoBytes + 1)) },
        key: 'exams.validation.textTooLong',
      },
    ];

    for (const { patch, key } of cases) {
      const result = Task.safeParse({ ...validTask, ...patch });
      expect(result.success).toBe(false);
      if (result.success) continue;
      expect(result.error.issues.map(schemaValidationKey)).toContain(key);
    }
  });

  it('uses invalidValue for an unrecognized custom issue outside byte-limited fields', () => {
    expect(
      schemaValidationKey({
        code: 'custom',
        path: ['tests'],
        message: 'A new contract validation',
      }),
    ).toBe('exams.validation.invalidValue');
    expect(
      schemaValidationKey({
        code: 'custom',
        path: ['instructions'],
        message: 'A custom issue',
      }),
    ).toBe('exams.validation.invalidValue');
  });

  it('maps byte-limited test output and preserves settings-level custom checks', () => {
    const taskResult = Task.safeParse({
      ...baseTask,
      tests: [
        {
          id: id(),
          visibility: 'public',
          input: '',
          expectedOutput: 'x'.repeat(LIMITS.testIoBytes + 1),
        },
      ],
    });
    expect(taskResult.success).toBe(false);
    if (!taskResult.success) {
      expect(taskResult.error.issues.map(schemaValidationKey)).toEqual([
        'exams.validation.textTooLong',
      ]);
    }

    const settingsResult = ExamSettings.safeParse({
      scale: 'percent',
      thresholds: { '6': 90, '7': 80, '8': 70, '9': 60, '10': 101 },
      autocomplete: true,
    });
    expect(settingsResult.success).toBe(false);
    if (settingsResult.success) return;
    expect(settingsResult.error.issues.map(schemaValidationKey)).toEqual([
      'exams.validation.thresholdsNotDecreasing',
      'exams.validation.percentThresholdTen',
    ]);
  });
});
