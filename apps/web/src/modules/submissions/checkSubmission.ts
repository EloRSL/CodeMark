import {
  LIMITS,
  type CheckedOutput,
  type RecheckItem,
  type Runner,
  type RunResult,
} from '@codemark/contracts';
import { RunnerNoReplyError } from '../../lib/runner/createIframeRunner';

const crashResult: RunResult = {
  stdout: '',
  stderr: 'The program crashed the runner.',
  exitCode: 1,
  timedOut: false,
  durationMs: 0,
};

function truncateOutput(text: string): string {
  const bytes = new TextEncoder().encode(text);

  if (bytes.length <= LIMITS.storedOutputBytes) {
    return text;
  }

  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    bytes.subarray(0, LIMITS.storedOutputBytes),
    { stream: true },
  );
}

export async function checkSubmission(
  runner: Runner,
  item: RecheckItem,
  signal?: AbortSignal,
): Promise<CheckedOutput[]> {
  signal?.throwIfAborted();

  if (item.tests.length === 0) {
    return [];
  }

  let results: RunResult[] | undefined;

  try {
    results = await runner.run(
      item.code,
      item.tests.map((test) => test.input),
      item.timeLimitMs,
      item.language,
    );
  } catch (error: unknown) {
    if (!(error instanceof RunnerNoReplyError)) {
      throw error;
    }
  }

  if (results === undefined) {
    results = [];
    let crashes = 0;

    for (const test of item.tests) {
      signal?.throwIfAborted();

      if (crashes >= 2) {
        results.push(crashResult);
        continue;
      }

      try {
        const single = await runner.run(item.code, [test.input], item.timeLimitMs, item.language);

        const result = single[0];

        if (single.length !== 1 || !result) {
          throw new Error('Unexpected number of runner results');
        }

        results.push(result);
      } catch (error: unknown) {
        if (!(error instanceof RunnerNoReplyError)) {
          throw error;
        }

        crashes++;
        results.push(crashResult);
      }
    }
  }

  signal?.throwIfAborted();

  if (results.length !== item.tests.length) {
    throw new Error('Unexpected number of runner results');
  }

  return item.tests.map((test, index) => {
    const result = results[index];

    if (!result) {
      throw new Error('Missing runner result');
    }

    return {
      ...result,
      stdout: truncateOutput(result.stdout),
      stderr: truncateOutput(result.stderr),
      testId: test.testId,
    };
  });
}
