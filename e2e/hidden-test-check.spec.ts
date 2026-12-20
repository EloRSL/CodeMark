import { expect, test } from '@playwright/test';
import { LIMITS, RecheckSubmitBody, type RecheckBatch } from '@codemark/contracts';

test('checks hidden tests using the real Python runner', async ({ page }) => {
  test.setTimeout(60_000);

  const examId = crypto.randomUUID();
  const submissionId = crypto.randomUUID();
  const firstTestId = crypto.randomUUID();
  const secondTestId = crypto.randomUUID();

  const batch: RecheckBatch = {
    items: [
      {
        submissionId,
        version: 2,
        code: 'print(int(input()) * 2)',
        timeLimitMs: LIMITS.timeLimitMs.default,
        tests: [
          { testId: firstTestId, input: '21\n' },
          { testId: secondTestId, input: '10\n' },
        ],
      },
    ],
    remaining: 0,
    sandbox: false,
  };

  let submitted: unknown;

  await page.route(`**/api/exams/${examId}/recheck`, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: batch });
    } else {
      submitted = route.request().postDataJSON();

      await route.fulfill({
        json: { stored: 1, gradingJobsQueued: 1 },
      });
    }
  });

  await page.goto('http://localhost:5173/');

  await page.evaluate(
    async ({ examId, checkPath, runnerPath }) => {
      const { runHiddenTestCheck } = await import(checkPath);
      const { useRunner } = await import(runnerPath);

      await runHiddenTestCheck(examId, useRunner(), new AbortController().signal, () => {});
    },
    {
      examId,
      checkPath: '/src/modules/submissions/runHiddenTestCheck.ts',
      runnerPath: '/src/lib/runner/useRunner.ts',
    },
  );

  expect(RecheckSubmitBody.parse(submitted)).toMatchObject({
    results: [
      {
        submissionId,
        version: 2,
        outputs: [
          {
            testId: firstTestId,
            stdout: '42\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
          },
          {
            testId: secondTestId,
            stdout: '20\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
          },
        ],
      },
    ],
  });
});
