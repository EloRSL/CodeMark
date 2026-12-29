import type { Runner, SandboxBatch, SandboxSubmitBody } from '@codemark/contracts';
import { ContainerCleanupError } from './lifecycle';
import { describeError } from './errors';

export async function runBatch(
  runner: Runner,
  batch: SandboxBatch,
): Promise<SandboxSubmitBody | null> {
  if (batch.examId === null) {
    return null;
  }

  const results: SandboxSubmitBody['results'] = [];

  for (const item of batch.items) {
    try {
      const outputs = await runner.run(
        item.code,
        item.tests.map((test) => test.input),
        item.timeLimitMs,
        item.language,
      );

      if (outputs.length !== item.tests.length) {
        throw new Error('Unexpected number of sandbox results');
      }

      results.push({
        submissionId: item.submissionId,
        version: item.version,
        outputs: item.tests.map((test, index) => {
          const output = outputs[index];

          if (!output) {
            throw new Error('Missing sandbox result');
          }

          return {
            ...output,
            testId: test.testId,
          };
        }),
      });
    } catch (error) {
      if (error instanceof ContainerCleanupError) {
        throw error;
      }

      console.error(
        `Sandbox failed to execute submission ${item.submissionId}: ${describeError(error)}`,
      );
    }
  }

  if (results.length === 0) {
    return null;
  }

  return {
    examId: batch.examId,
    results,
  };
}
