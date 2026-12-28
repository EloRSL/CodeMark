import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunResult, SandboxBatch } from '@codemark/contracts';
import { runBatch } from './batch';
import { ContainerCleanupError } from './lifecycle';

const output: RunResult = {
  stdout: 'ok\n',
  stderr: '',
  exitCode: 0,
  timedOut: false,
  durationMs: 10,
};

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
        {
          testId: '00000000-0000-4000-8000-000000000004',
          input: 'second\n',
        },
      ],
    },
  ],
};

describe('Sandbox batch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not execute an idle batch', async () => {
    const runner = { run: vi.fn() };

    expect(await runBatch(runner, { examId: null, items: [] })).toBeNull();

    expect(runner.run).not.toHaveBeenCalled();
  });

  it('does not execute an empty exam batch', async () => {
    const runner = { run: vi.fn() };

    expect(await runBatch(runner, { ...batch, items: [] })).toBeNull();

    expect(runner.run).not.toHaveBeenCalled();
  });

  it('executes inputs in order and associates test IDs', async () => {
    const second = { ...output, stdout: 'second\n' };
    const runner = {
      run: vi.fn().mockResolvedValue([output, second]),
    };

    expect(await runBatch(runner, batch)).toEqual({
      examId: batch.examId,
      results: [
        {
          submissionId: batch.items[0]?.submissionId,
          version: 1,
          outputs: [
            {
              ...output,
              testId: batch.items[0]?.tests[0]?.testId,
            },
            {
              ...second,
              testId: batch.items[0]?.tests[1]?.testId,
            },
          ],
        },
      ],
    });

    expect(runner.run).toHaveBeenCalledExactlyOnceWith(
      'print(input())',
      ['ok\n', 'second\n'],
      2000,
      undefined, // the language: Python
    );
  });

  it('preserves student errors and timeouts', async () => {
    const error = {
      ...output,
      stdout: '',
      stderr: 'ZeroDivisionError',
      exitCode: 1,
    };

    const timeout = {
      stdout: '',
      stderr: '',
      exitCode: -1,
      timedOut: true,
      durationMs: 2000,
    };

    const runner = {
      run: vi.fn().mockResolvedValue([error, timeout]),
    };

    const result = await runBatch(runner, batch);

    expect(result?.results[0]?.outputs).toMatchObject([error, timeout]);
  });

  it('omits submissions with infrastructure failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const runner = {
      run: vi.fn().mockRejectedValue(new Error('Podman unavailable')),
    };

    expect(await runBatch(runner, batch)).toBeNull();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      `Sandbox failed to execute submission ${batch.items[0]!.submissionId}: Podman unavailable`,
    );
  });

  it('rejects incomplete execution results', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const runner = {
      run: vi.fn().mockResolvedValue([output]),
    };

    expect(await runBatch(runner, batch)).toBeNull();
  });
  it('stops the batch after a container cleanup failure', async () => {
    const first = batch.items[0]!;
    const second = {
      ...first,
      submissionId: '00000000-0000-4000-8000-000000000005',
    };

    const error = new ContainerCleanupError('Container cleanup failed');
    const runner = {
      run: vi.fn().mockRejectedValueOnce(error),
    };

    await expect(runBatch(runner, { ...batch, items: [first, second] })).rejects.toBe(error);

    expect(runner.run).toHaveBeenCalledOnce();
  });
  it('continues with the next submission after an infrastructure failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const first = batch.items[0]!;

    const second = {
      ...first,
      submissionId: '00000000-0000-4000-8000-000000000005',
    };

    const runner = {
      run: vi
        .fn()
        .mockRejectedValueOnce(new Error('Container failed'))
        .mockResolvedValueOnce([output, output]),
    };

    const result = await runBatch(runner, {
      ...batch,
      items: [first, second],
    });

    expect(runner.run).toHaveBeenCalledTimes(2);
    expect(result?.results).toHaveLength(1);
    expect(result?.results[0]?.submissionId).toBe(second.submissionId);
  });

  it("tells the runner each submission's language", async () => {
    const run = vi.fn().mockResolvedValue([output, output]);
    const [item] = batch.items;

    await runBatch({ run }, { ...batch, items: [item!, { ...item!, language: 'sql' }] });

    expect(run.mock.calls.map((call) => call[3])).toEqual([undefined, 'sql']);
  });
});
