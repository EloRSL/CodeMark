import { ExamSettings, Task } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { schemaValidationKey } from './schemaValidation';

const baseTask = {
  id: '00000000-0000-4000-8000-000000000001',
  title: '',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [
    {
      id: '00000000-0000-4000-8000-000000000002',
      name: 'Runs',
      description: '',
      maxPoints: 1,
      kind: 'runs',
    },
  ],
  tests: [],
};

describe('schemaValidationKey', () => {
  it.each([
    ['too_small', 'exams.validation.tooSmall'],
    ['too_big', 'exams.validation.tooBig'],
    ['invalid_format', 'exams.validation.invalidFormat'],
    ['invalid_value', 'exams.validation.invalidValue'],
    ['invalid_type', 'exams.validation.invalidType'],
    ['not_multiple_of', 'exams.validation.notMultipleOf'],
  ])('maps standard Zod issue code %s', (code, expected) => {
    expect(schemaValidationKey({ code, path: ['title'], message: 'Contract message' })).toBe(
      expected,
    );
  });

  it('maps a standard title issue by code', () => {
    const result = Task.safeParse(baseTask);
    expect(result.success).toBe(false);
    if (result.success) return;

    const titleIssue = result.error.issues.find((issue) => issue.path.join('.') === 'title');
    expect(titleIssue).toBeDefined();
    expect(schemaValidationKey(titleIssue!)).toBe('exams.validation.tooSmall');
  });

  it('maps the runs criterion custom check by path and contract text', () => {
    const result = Task.safeParse(baseTask);
    expect(result.success).toBe(false);
    if (result.success) return;

    const runsIssue = result.error.issues.find(
      (issue) => issue.code === 'custom' && issue.path.join('.') === 'tests',
    );
    expect(runsIssue).toBeDefined();
    expect(schemaValidationKey(runsIssue!)).toBe('exams.validation.runsNeedsHiddenTest');
  });

  it.each([
    ['At most 10 public tests', ['tests'], 'exams.validation.tooManyPublicTests'],
    ['At most 10 hidden tests', ['tests'], 'exams.validation.tooManyHiddenTests'],
    ["At most one 'runs' criterion", ['criteria'], 'exams.validation.oneRunsCriterion'],
    [
      'Criterion IDs must be unique within the task',
      ['criteria'],
      'exams.validation.uniqueCriterionIds',
    ],
    ['Test IDs must be unique within the task', ['tests'], 'exams.validation.uniqueTestIds'],
    ['Task IDs must be unique', ['tasks'], 'exams.validation.uniqueTaskIds'],
  ])('maps custom contract issue %s', (message, path, expected) => {
    expect(schemaValidationKey({ code: 'custom', path, message })).toBe(expected);
  });

  it('maps remaining custom issue paths', () => {
    expect(
      schemaValidationKey({ code: 'custom', path: ['thresholds'], message: 'Threshold check' }),
    ).toBe('exams.validation.thresholdsNotDecreasing');
    expect(
      schemaValidationKey({
        code: 'custom',
        path: ['thresholds', '10'],
        message: 'Threshold check',
      }),
    ).toBe('exams.validation.percentThresholdTen');
    expect(
      schemaValidationKey({ code: 'custom', path: ['instructions'], message: 'Text check' }),
    ).toBe('exams.validation.textTooLong');
    expect(schemaValidationKey({ code: 'custom', path: [], message: 'Exam size check' })).toBe(
      'exams.validation.examContentTooLarge',
    );
  });

  it('maps settings custom checks by path', () => {
    const result = ExamSettings.safeParse({
      scale: 'percent',
      thresholds: { '6': 90, '7': 80, '8': 70, '9': 60, '10': 101 },
      autocomplete: true,
    });
    expect(result.success).toBe(false);
    if (result.success) return;

    const thresholdIssue = result.error.issues.find(
      (issue) => issue.code === 'custom' && issue.path.join('.') === 'thresholds.10',
    );
    expect(thresholdIssue).toBeDefined();
    expect(schemaValidationKey(thresholdIssue!)).toBe('exams.validation.percentThresholdTen');
  });
});
