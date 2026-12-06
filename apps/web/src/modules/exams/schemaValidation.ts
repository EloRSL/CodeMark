type SchemaIssue = {
  code: string;
  path: readonly unknown[];
  message: string;
};

export type SchemaValidationKey =
  | 'exams.validation.tooSmall'
  | 'exams.validation.tooBig'
  | 'exams.validation.invalidFormat'
  | 'exams.validation.invalidValue'
  | 'exams.validation.invalidType'
  | 'exams.validation.notMultipleOf'
  | 'exams.validation.textTooLong'
  | 'exams.validation.examContentTooLarge'
  | 'exams.validation.tooManyPublicTests'
  | 'exams.validation.tooManyHiddenTests'
  | 'exams.validation.runsNeedsHiddenTest'
  | 'exams.validation.oneRunsCriterion'
  | 'exams.validation.uniqueCriterionIds'
  | 'exams.validation.uniqueTestIds'
  | 'exams.validation.uniqueTaskIds'
  | 'exams.validation.thresholdsNotDecreasing'
  | 'exams.validation.percentThresholdTen';

export function schemaValidationKey(issue: SchemaIssue): SchemaValidationKey {
  if (issue.code === 'custom') {
    const path = issue.path.join('.');

    if (path === 'tests') {
      if (issue.message.includes('public tests')) return 'exams.validation.tooManyPublicTests';
      if (issue.message.includes('hidden tests')) return 'exams.validation.tooManyHiddenTests';
      if (issue.message.includes("'runs' criterion")) {
        return 'exams.validation.runsNeedsHiddenTest';
      }
      if (issue.message.includes('Test IDs')) return 'exams.validation.uniqueTestIds';
    }

    if (path === 'criteria') {
      if (issue.message.includes("'runs' criterion")) {
        return 'exams.validation.oneRunsCriterion';
      }
      if (issue.message.includes('Criterion IDs')) return 'exams.validation.uniqueCriterionIds';
    }

    if (path === 'thresholds.10') {
      return 'exams.validation.percentThresholdTen';
    }
    if (path === 'thresholds') {
      return 'exams.validation.thresholdsNotDecreasing';
    }
    if (path === 'tasks') return 'exams.validation.uniqueTaskIds';
    if (path !== '') return 'exams.validation.textTooLong';
    return 'exams.validation.examContentTooLarge';
  }

  switch (issue.code) {
    case 'too_small':
      return 'exams.validation.tooSmall';
    case 'too_big':
      return 'exams.validation.tooBig';
    case 'invalid_format':
      return 'exams.validation.invalidFormat';
    case 'invalid_value':
      return 'exams.validation.invalidValue';
    case 'invalid_type':
      return 'exams.validation.invalidType';
    case 'not_multiple_of':
      return 'exams.validation.notMultipleOf';
    default:
      return 'exams.validation.invalidValue';
  }
}
