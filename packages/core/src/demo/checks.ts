import type { StoredTestResult } from '@codemark/contracts';
import { DEMO_SUBMISSION_IDS } from './submissions';
import { DEMO_TASKS } from './tasks';
import { testPassed } from '../compare';

const hiddenTests = DEMO_TASKS.sumOfDigits.tests.filter((test) => test.visibility === 'hidden');

function demoResults(failsNegative: boolean): StoredTestResult[] {
  return hiddenTests.map((test) => {
    const failed = failsNegative && test.input === '-45\n';

    const output = {
      stdout: failed ? '' : test.expectedOutput,
      stderr: failed
        ? 'Traceback (most recent call last):\n  File "<string>", line 4, in <module>\nValueError: invalid literal for int() with base 10: \'-\'\n'
        : '',
      exitCode: failed ? 1 : 0,
      timedOut: false,
      durationMs: 1,
    };

    return {
      testId: test.id,
      ...output,
      passed: testPassed(output, test.expectedOutput),
    };
  });
}

export const DEMO_CHECKS = [
  {
    submissionId: DEMO_SUBMISSION_IDS.ana,
    results: demoResults(false),
  },
  {
    submissionId: DEMO_SUBMISSION_IDS.bor,
    results: demoResults(true),
  },
];
