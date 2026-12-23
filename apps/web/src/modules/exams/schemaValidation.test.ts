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
const points = (maxPoints: number) => ({ criteria: [{ ...criterion('ai'), maxPoints }] });
const settings = {
  scale: 'percent',
  thresholds: { '6': 50, '7': 60, '8': 70, '9': 80, '10': 90 },
  autocomplete: true,
};

describe('schemaValidationKey', () => {
  it.each([
    ['fieldRequired', { title: '' }],
    ['stringTooLong', { title: 'x'.repeat(201) }],
    ['numberGreaterThan', points(0)],
    ['numberMaximum', points(101)],
    ['numberMultipleOf', points(0.3)],
    ['timeLimitMinimum', { timeLimitMs: LIMITS.timeLimitMs.min - 1 }],
    ['timeLimitMaximum', { timeLimitMs: LIMITS.timeLimitMs.max + 1 }],
    ['invalidFormat', { id: 'not-a-uuid' }],
    ['invalidType', { title: 1 }],
    ['invalidValue', { criteria: [{ ...criterion('ai'), kind: 'other' }] }],
    ['tooManyPublicTests', { tests: tests('public', LIMITS.publicTestsPerTask + 1) }],
    ['tooManyHiddenTests', { tests: tests('hidden', LIMITS.hiddenTestsPerTask + 1) }],
    [
      'oneRunsCriterion',
      { criteria: [criterion('runs'), criterion('runs')], tests: tests('hidden', 1) },
    ],
    ['runsNeedsHiddenTest', { criteria: [criterion('runs')] }],
    ['textTooLong', { starterCode: 'x'.repeat(LIMITS.codeBytes + 1) }],
    ['textTooLong', { tests: tests('public', 1, 'x'.repeat(LIMITS.testIoBytes + 1)) }],
  ])('maps the contract issue for %s', (key, patch) => {
    const result = Task.safeParse({ ...baseTask, ...patch });
    expect(result.error?.issues.map(schemaValidationKey)).toEqual([`exams.validation.${key}`]);
  });

  it.each([
    ['numberMinimum', { '6': -1 }],
    ['thresholdsNotDecreasing', { '6': 90 }],
    ['percentThresholdTen', { '10': 101 }],
  ])('maps the settings issue for %s', (key, patch) => {
    const result = ExamSettings.safeParse({
      ...settings,
      thresholds: { ...settings.thresholds, ...patch },
    });
    expect(result.error?.issues.map(schemaValidationKey)).toEqual([`exams.validation.${key}`]);
  });

  it('says that the text is too long also for the eleventh test', () => {
    const issue = {
      code: 'custom',
      path: ['tests', 10, 'input'],
      message: 'At most 10 KB',
    } as const;
    expect(schemaValidationKey(issue)).toBe('exams.validation.textTooLong');
  });

  it('uses invalidValue for a contract check it does not know', () => {
    expect(schemaValidationKey({ code: 'custom', path: ['tests'], message: 'New check' })).toBe(
      'exams.validation.invalidValue',
    );
    expect(
      schemaValidationKey({ code: 'custom', path: ['instructions'], message: 'New check' }),
    ).toBe('exams.validation.invalidValue');
    expect(schemaValidationKey({ code: 'custom', path: ['criteria'], message: 'New check' })).toBe(
      'exams.validation.invalidValue',
    );
    expect(
      schemaValidationKey({ code: 'custom', path: ['title'], message: "A 'runs' criterion check" }),
    ).toBe('exams.validation.invalidValue');
  });
});
