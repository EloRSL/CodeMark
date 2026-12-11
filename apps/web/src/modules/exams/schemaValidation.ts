import { LIMITS } from '@codemark/contracts';

type SchemaIssue = {
  code: string;
  path: readonly PropertyKey[];
  message: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  divisor?: number;
};

export function schemaValidationKey(issue: SchemaIssue) {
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
    if (path === 'starterCode' || /^tests\.\d+\.(input|expectedOutput)$/.test(path)) {
      return 'exams.validation.textTooLong';
    }
    return 'exams.validation.invalidValue';
  }

  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') return 'exams.validation.fieldRequired';
      if (issue.path.join('.') === 'timeLimitMs') return 'exams.validation.timeLimitMinimum';
      if (issue.inclusive === false) return 'exams.validation.numberGreaterThan';
      return 'exams.validation.numberMinimum';
    case 'too_big':
      if (issue.origin === 'string') return 'exams.validation.stringTooLong';
      if (issue.path.join('.') === 'timeLimitMs') return 'exams.validation.timeLimitMaximum';
      return 'exams.validation.numberMaximum';
    case 'invalid_format':
      return 'exams.validation.invalidFormat';
    case 'invalid_value':
      return 'exams.validation.invalidValue';
    case 'invalid_type':
      return 'exams.validation.invalidType';
    case 'not_multiple_of':
      return 'exams.validation.numberMultipleOf';
    default:
      return 'exams.validation.invalidValue';
  }
}

export function schemaValidationValues(issue: SchemaIssue) {
  return { replace: { ...LIMITS, ...issue } };
}
