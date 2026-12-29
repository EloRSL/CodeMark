import type { Runner, StudentTask } from '@codemark/contracts';
import { testPassed } from '@codemark/core';

export async function runPublicTests(runner: Runner, task: StudentTask, code: string) {
  if (task.publicTests.length === 0) {
    return [];
  }

  const results = await runner.run(
    code,
    task.publicTests.map((test) => test.input),
    task.timeLimitMs,
    task.language,
  );

  if (results.length !== task.publicTests.length) {
    throw new Error('Unexpected number of runner results');
  }

  return task.publicTests.map((test, index) => {
    const result = results[index];

    if (!result) {
      throw new Error('Missing runner result');
    }

    return {
      testId: test.id,
      ...result,
      passed: testPassed(result, test.expectedOutput),
    };
  });
}
