import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecheckItem } from '@codemark/contracts';
import { api } from '../../lib/api';
import { createFakeRunner } from '../../lib/runner/createFakeRunner';
import { runHiddenTestCheck } from './runHiddenTestCheck';
import { RunnerNoReplyError } from '../../lib/runner/createIframeRunner';

vi.mock('../../lib/api', () => ({
  api: vi.fn(),
}));
const mockApi = vi.mocked(api<'recheck.next' | 'recheck.submit'>);

const examId = '00000000-0000-4000-8000-000000000001';

const item: RecheckItem = {
  submissionId: '00000000-0000-4000-8000-000000000002',
  version: 2,
  code: 'print(input())',
  timeLimitMs: 2000,
  tests: [
    {
      testId: '00000000-0000-4000-8000-000000000003',
      input: '42\n',
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('runHiddenTestCheck', () => {
  it('checks and submits a batch', async () => {
    mockApi
      .mockResolvedValueOnce({
        items: [item],
        remaining: 0,
      })
      .mockResolvedValueOnce({
        stored: 1,
        gradingJobsQueued: 1,
      });

    const controller = new AbortController();
    const onProgress = vi.fn();

    await runHiddenTestCheck(examId, createFakeRunner(), controller.signal, onProgress);

    expect(api).toHaveBeenCalledTimes(2);

    expect(api).toHaveBeenNthCalledWith(1, 'recheck.next', {
      params: { examId },
    });

    expect(api).toHaveBeenNthCalledWith(2, 'recheck.submit', {
      params: { examId },
      body: {
        results: [
          {
            submissionId: item.submissionId,
            version: 2,
            outputs: [
              {
                testId: item.tests[0]?.testId,
                stdout: '42\n',
                stderr: '',
                exitCode: 0,
                timedOut: false,
                durationMs: 1,
              },
            ],
          },
        ],
      },
    });

    expect(onProgress.mock.calls).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });
});

it('continues checking until no submissions remain', async () => {
  const secondItem: RecheckItem = {
    ...item,
    submissionId: crypto.randomUUID(),
  };

  mockApi
    .mockResolvedValueOnce({
      items: [item],
      remaining: 1,
    })
    .mockResolvedValueOnce({
      stored: 1,
      gradingJobsQueued: 1,
    })
    .mockResolvedValueOnce({
      items: [secondItem],
      remaining: 0,
    })
    .mockResolvedValueOnce({
      stored: 1,
      gradingJobsQueued: 1,
    });

  const controller = new AbortController();
  const onProgress = vi.fn();

  await runHiddenTestCheck(examId, createFakeRunner(), controller.signal, onProgress);

  expect(mockApi.mock.calls.map(([key]) => key)).toEqual([
    'recheck.next',
    'recheck.submit',
    'recheck.next',
    'recheck.submit',
  ]);

  expect(onProgress.mock.calls).toEqual([
    [0, 2],
    [1, 2],
    [1, 2],
    [2, 2],
  ]);
});

it('does not submit a batch when a submission fails', async () => {
  const secondItem: RecheckItem = {
    ...item,
    submissionId: crypto.randomUUID(),
  };

  mockApi.mockResolvedValueOnce({
    items: [item, secondItem],
    remaining: 0,
  });

  const runner = createFakeRunner();
  const error = new Error('Pyodide failed to load');

  const run = vi
    .spyOn(runner, 'run')
    .mockResolvedValueOnce([
      {
        stdout: '42\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
    ])
    .mockRejectedValueOnce(error);

  const controller = new AbortController();

  await expect(runHiddenTestCheck(examId, runner, controller.signal, vi.fn())).rejects.toBe(error);

  expect(run).toHaveBeenCalledTimes(2);
  expect(api).toHaveBeenCalledTimes(1);

  expect(api).toHaveBeenCalledWith('recheck.next', {
    params: { examId },
  });
});

it('submits the crash result when an individual input gets no reply', async () => {
  mockApi
    .mockResolvedValueOnce({
      items: [item],
      remaining: 0,
    })
    .mockResolvedValueOnce({
      stored: 1,
      gradingJobsQueued: 1,
    });

  const runner = createFakeRunner();

  const run = vi.spyOn(runner, 'run').mockRejectedValue(new RunnerNoReplyError('No reply'));

  const controller = new AbortController();

  await runHiddenTestCheck(examId, runner, controller.signal, vi.fn());

  expect(run).toHaveBeenCalledTimes(2);

  expect(api).toHaveBeenNthCalledWith(2, 'recheck.submit', {
    params: { examId },
    body: {
      results: [
        {
          submissionId: item.submissionId,
          version: item.version,
          outputs: [
            {
              testId: item.tests[0]?.testId,
              stdout: '',
              stderr: 'The program crashed the runner.',
              exitCode: 1,
              timedOut: false,
              durationMs: 0,
            },
          ],
        },
      ],
    },
  });
});

it('does not request a batch when already aborted', async () => {
  const controller = new AbortController();
  controller.abort();

  await expect(
    runHiddenTestCheck(examId, createFakeRunner(), controller.signal, vi.fn()),
  ).rejects.toBe(controller.signal.reason);

  expect(api).not.toHaveBeenCalled();
});

it('rejects an empty batch with remaining submissions', async () => {
  mockApi.mockResolvedValueOnce({
    items: [],
    remaining: 1,
  });

  await expect(
    runHiddenTestCheck(examId, createFakeRunner(), new AbortController().signal, vi.fn()),
  ).rejects.toThrow('Empty batch with remaining submissions');

  expect(api).toHaveBeenCalledTimes(1);
});

it('stops when aborted while fetching a batch', async () => {
  const controller = new AbortController();
  const onProgress = vi.fn();

  mockApi.mockImplementationOnce(async () => {
    controller.abort();

    return {
      items: [item],
      remaining: 0,
    };
  });

  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');

  await expect(runHiddenTestCheck(examId, runner, controller.signal, onProgress)).rejects.toBe(
    controller.signal.reason,
  );

  expect(run).not.toHaveBeenCalled();
  expect(onProgress).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(1);
});
