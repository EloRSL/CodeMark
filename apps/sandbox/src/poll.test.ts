import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, type SandboxBatch } from '@codemark/contracts';
import { PermanentApiError, RejectedBatchError } from './api';
import { createPoller } from './poll';
import { ContainerCleanupError } from './lifecycle';

const batch: SandboxBatch = {
  examId: '00000000-0000-4000-8000-000000000001',
  items: [
    {
      submissionId: '00000000-0000-4000-8000-000000000002',
      version: 1,
      code: 'print(input())',
      timeLimitMs: 2000,
      tests: [
        {
          testId: '00000000-0000-4000-8000-000000000003',
          input: 'ok\n',
        },
      ],
    },
  ],
};

function setup() {
  const api = {
    next: vi.fn().mockResolvedValue(batch),
    submit: vi.fn().mockResolvedValue({
      stored: 1,
      gradingJobsQueued: 1,
    }),
  };

  const runner = {
    run: vi.fn().mockResolvedValue([
      {
        stdout: 'ok\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 10,
      },
    ]),
  };

  return {
    api,
    runner,
    poll: createPoller(api, runner, ['python', 'sql']),
  };
}

describe('Sandbox polling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('waits when there is no queued exam', async () => {
    const { api, runner, poll } = setup();

    api.next.mockResolvedValue({
      examId: null,
      items: [],
    });

    expect(await poll()).toBe(LIMITS.sandboxPollMs);
    expect(runner.run).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('polls immediately after an empty exam batch', async () => {
    const { api, runner, poll } = setup();

    api.next.mockResolvedValue({
      ...batch,
      items: [],
    });

    expect(await poll()).toBe(0);
    expect(runner.run).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('executes and submits a batch', async () => {
    const { api, runner, poll } = setup();

    expect(await poll()).toBe(0);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).toHaveBeenCalledOnce();

    expect(api.submit).toHaveBeenCalledWith({
      examId: batch.examId,
      results: [
        {
          submissionId: batch.items[0]?.submissionId,
          version: 1,
          outputs: [
            {
              testId: batch.items[0]?.tests[0]?.testId,
              stdout: 'ok\n',
              stderr: '',
              exitCode: 0,
              timedOut: false,
              durationMs: 10,
            },
          ],
        },
      ],
    });
  });

  it('waits after a failed GET request', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { api, runner, poll } = setup();

    api.next.mockRejectedValueOnce(new Error('Network error'));

    expect(await poll()).toBe(LIMITS.sandboxPollMs);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Sandbox API request failed; retrying: Network error',
    );
    expect(runner.run).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();

    expect(await poll()).toBe(0);
    expect(api.next).toHaveBeenCalledTimes(2);
  });

  it('retries the same results without executing the batch again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { api, runner, poll } = setup();

    api.submit.mockRejectedValueOnce(new Error('Response lost'));

    expect(await poll()).toBe(LIMITS.sandboxPollMs);
    expect(await poll()).toBe(0);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).toHaveBeenCalledOnce();
    expect(api.submit).toHaveBeenCalledTimes(2);

    expect(api.submit.mock.calls[0]).toEqual(api.submit.mock.calls[1]);

    expect(await poll()).toBe(0);
    expect(api.next).toHaveBeenCalledTimes(2);
    expect(runner.run).toHaveBeenCalledTimes(2);
  });
  it.each([401, 404])('stops polling after GET HTTP %i', async (status) => {
    const { api, runner, poll } = setup();
    const error = new PermanentApiError(`sandbox.next: HTTP ${status}`);

    api.next.mockRejectedValueOnce(error);

    await expect(poll()).rejects.toBe(error);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('propagates a permanent submit error without executing the batch again', async () => {
    const { api, runner, poll } = setup();
    const error = new PermanentApiError('sandbox.submit: HTTP 401');

    api.submit.mockRejectedValueOnce(error);

    await expect(poll()).rejects.toBe(error);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).toHaveBeenCalledOnce();
    expect(api.submit).toHaveBeenCalledOnce();

    expect(await poll()).toBe(0);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).toHaveBeenCalledOnce();
    expect(api.submit).toHaveBeenCalledTimes(2);
    expect(api.submit.mock.calls[0]).toEqual(api.submit.mock.calls[1]);
  });
  it.each([400, 404, 409])('discards a batch after submit HTTP %i', async (status) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api, runner, poll } = setup();

    api.submit.mockRejectedValueOnce(new RejectedBatchError(`sandbox.submit: HTTP ${status}`));

    expect(await poll()).toBe(0);
    expect(api.submit).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `Sandbox batch of exam ${batch.examId} rejected; discarding: sandbox.submit: HTTP ${status}`,
    );

    api.next.mockResolvedValueOnce({ examId: null, items: [] });

    expect(await poll()).toBe(LIMITS.sandboxPollMs);
    expect(api.next).toHaveBeenCalledTimes(2);
    expect(runner.run).toHaveBeenCalledOnce();
    expect(api.submit).toHaveBeenCalledOnce();
  });

  it('propagates fatal container cleanup failures', async () => {
    const { api, runner, poll } = setup();
    const error = new ContainerCleanupError('Container cleanup failed');

    runner.run.mockRejectedValueOnce(error);

    await expect(poll()).rejects.toBe(error);

    expect(api.next).toHaveBeenCalledOnce();
    expect(runner.run).toHaveBeenCalledOnce();
    expect(api.submit).not.toHaveBeenCalled();
  });
  it('does not submit results after an infrastructure failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { api, runner, poll } = setup();

    runner.run.mockRejectedValue(new Error('Podman unavailable'));

    expect(await poll()).toBe(0);
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('names its languages when it asks for work', async () => {
    const { api, poll } = setup();

    await poll();

    expect(api.next).toHaveBeenCalledWith(['python', 'sql']);
  });
});
