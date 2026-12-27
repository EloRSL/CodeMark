import { describe, expect, it, vi } from 'vitest';
import type { RecheckItem } from '@codemark/contracts';
import { createFakeRunner } from '../../lib/runner/createFakeRunner';
import { checkSubmission } from './checkSubmission';
import { RunnerNoReplyError } from '../../lib/runner/createIframeRunner';
import { LIMITS } from '@codemark/contracts';

const item: RecheckItem = {
  submissionId: '00000000-0000-4000-8000-000000000001',
  version: 2,
  code: 'print(input())',
  timeLimitMs: 2000,
  tests: [
    {
      testId: '00000000-0000-4000-8000-000000000002',
      input: 'Hello\n',
    },
    {
      testId: '00000000-0000-4000-8000-000000000003',
      input: '42\n',
    },
  ],
};

describe('checkSubmission', () => {
  it('returns results in hidden test order', async () => {
    const results = await checkSubmission(createFakeRunner(), item);

    expect(results).toEqual([
      {
        testId: item.tests[0]?.testId,
        stdout: 'Hello\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
      {
        testId: item.tests[1]?.testId,
        stdout: '42\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
    ]);
  });
});

it('retries one input at a time when the runner stops replying', async () => {
  const runner = createFakeRunner();

  const run = vi.spyOn(runner, 'run').mockRejectedValueOnce(new RunnerNoReplyError('No reply'));

  const results = await checkSubmission(runner, item);

  expect(run).toHaveBeenCalledTimes(3);

  expect(run).toHaveBeenNthCalledWith(
    1,
    item.code,
    ['Hello\n', '42\n'],
    item.timeLimitMs,
    undefined,
  );

  expect(run).toHaveBeenNthCalledWith(2, item.code, ['Hello\n'], item.timeLimitMs, undefined);

  expect(run).toHaveBeenNthCalledWith(3, item.code, ['42\n'], item.timeLimitMs, undefined);

  expect(results.map((result) => result.stdout)).toEqual(['Hello\n', '42\n']);
});

it('skips the remaining inputs after two runner crashes', async () => {
  const submission: RecheckItem = {
    ...item,
    tests: ['first', 'second', 'third', 'fourth'].map((input) => ({
      testId: crypto.randomUUID(),
      input,
    })),
  };

  const runner = createFakeRunner();

  const run = vi
    .spyOn(runner, 'run')
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'))
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'))
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'));

  const results = await checkSubmission(runner, submission);

  expect(run).toHaveBeenCalledTimes(3);

  expect(results).toEqual(
    submission.tests.map((test) => ({
      testId: test.testId,
      stdout: '',
      stderr: 'The program crashed the runner.',
      exitCode: 1,
      timedOut: false,
      durationMs: 0,
    })),
  );
});

it.each([false, true])('propagates other runner errors (during retry: %s)', async (duringRetry) => {
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');

  if (duringRetry) {
    run.mockRejectedValueOnce(new RunnerNoReplyError('No reply'));
  }

  const error = new Error('Pyodide failed to load');

  run.mockRejectedValueOnce(error);

  await expect(checkSubmission(runner, item)).rejects.toBe(error);

  expect(run).toHaveBeenCalledTimes(duringRetry ? 2 : 1);
});

it('truncates stdout and stderr without splitting UTF-8 characters', async () => {
  const runner = createFakeRunner();
  const encoder = new TextEncoder();

  const prefix = 'a'.repeat(LIMITS.storedOutputBytes - 1);
  const output = prefix + 'čšž';

  vi.spyOn(runner, 'run').mockResolvedValue(
    item.tests.map(() => ({
      stdout: output,
      stderr: output,
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
    })),
  );

  const results = await checkSubmission(runner, item);

  for (const result of results) {
    expect(result.stdout).toBe(prefix);
    expect(result.stderr).toBe(prefix);

    expect(encoder.encode(result.stdout).length).toBeLessThanOrEqual(LIMITS.storedOutputBytes);

    expect(encoder.encode(result.stderr).length).toBeLessThanOrEqual(LIMITS.storedOutputBytes);
  }
});

it('does not call the runner when there are no hidden tests', async () => {
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');

  const results = await checkSubmission(runner, {
    ...item,
    tests: [],
  });

  expect(results).toEqual([]);
  expect(run).not.toHaveBeenCalled();
});

it('preserves successful results between runner crashes', async () => {
  const submission: RecheckItem = {
    ...item,
    tests: ['first', 'second', 'third', 'fourth'].map((input) => ({
      testId: crypto.randomUUID(),
      input,
    })),
  };

  const runner = createFakeRunner();

  const run = vi
    .spyOn(runner, 'run')
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'))
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'))
    .mockResolvedValueOnce([
      {
        stdout: 'second',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
    ])
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'));

  const results = await checkSubmission(runner, submission);

  expect(run).toHaveBeenCalledTimes(4);
  expect(results.map((result) => result.exitCode)).toEqual([1, 0, 1, 1]);
  expect(results[1]?.stdout).toBe('second');
});

it('does not start the runner when already aborted', async () => {
  const controller = new AbortController();
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');

  controller.abort();

  await expect(checkSubmission(runner, item, controller.signal)).rejects.toBe(
    controller.signal.reason,
  );

  expect(run).not.toHaveBeenCalled();
});

it('does not retry after cancellation', async () => {
  const controller = new AbortController();
  const runner = createFakeRunner();

  const run = vi.spyOn(runner, 'run').mockImplementationOnce(async () => {
    controller.abort();
    throw new RunnerNoReplyError('No reply');
  });

  await expect(checkSubmission(runner, item, controller.signal)).rejects.toBe(
    controller.signal.reason,
  );

  expect(run).toHaveBeenCalledTimes(1);
});

it('rejects an incorrect number of runner results', async () => {
  const runner = createFakeRunner();

  vi.spyOn(runner, 'run').mockResolvedValueOnce([]);

  await expect(checkSubmission(runner, item)).rejects.toThrow(
    'Unexpected number of runner results',
  );
});

it('rejects multiple results for a single retried input', async () => {
  const runner = createFakeRunner();

  const result = {
    stdout: '42\n',
    stderr: '',
    exitCode: 0,
    timedOut: false,
    durationMs: 1,
  };

  vi.spyOn(runner, 'run')
    .mockRejectedValueOnce(new RunnerNoReplyError('No reply'))
    .mockResolvedValueOnce([result, result]);

  await expect(checkSubmission(runner, item)).rejects.toThrow(
    'Unexpected number of runner results',
  );
});

it('preserves the UTF-8 BOM when truncating output', async () => {
  const runner = createFakeRunner();

  const prefix = '\uFEFF' + 'a'.repeat(LIMITS.storedOutputBytes - 3);

  vi.spyOn(runner, 'run').mockResolvedValue(
    item.tests.map(() => ({
      stdout: prefix + 'extra',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
    })),
  );

  const results = await checkSubmission(runner, item);

  expect(results.map((result) => result.stdout)).toEqual([prefix, prefix]);
});

it("tells the runner the submission's language, also in the one-by-one retry", async () => {
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run').mockRejectedValueOnce(new RunnerNoReplyError('No reply'));

  await checkSubmission(runner, { ...item, language: 'sql' });

  expect(run.mock.calls.map(([, , , language]) => language)).toEqual(['sql', 'sql', 'sql']);
});
