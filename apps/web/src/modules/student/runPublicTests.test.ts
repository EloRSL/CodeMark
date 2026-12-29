import { describe, expect, it, vi } from 'vitest';
import type { StudentTask } from '@codemark/contracts';
import { createFakeRunner } from '../../lib/runner/createFakeRunner';
import { runPublicTests } from './runPublicTests';

const task: StudentTask = {
  id: crypto.randomUUID(),
  title: 'Public tests',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [],
  hiddenTestCount: 2,
  publicTests: [
    {
      id: crypto.randomUUID(),
      input: '42\n',
      expectedOutput: '42\n',
    },
    {
      id: crypto.randomUUID(),
      input: '10\n',
      expectedOutput: '20\n',
    },
  ],
};

describe('runPublicTests', () => {
  it('rejects a missing runner result', async () => {
    const runner = createFakeRunner();

    const results = await runner.run(
      'print(input())',
      task.publicTests.map((test) => test.input),
      task.timeLimitMs,
    );

    delete results[1];

    vi.spyOn(runner, 'run').mockResolvedValueOnce(results);

    await expect(runPublicTests(runner, task, '')).rejects.toThrow('Missing runner result');
  });

  it('runs all public inputs in one request', async () => {
    const runner = createFakeRunner();
    const run = vi.spyOn(runner, 'run');
    const code = 'print(input())';

    const results = await runPublicTests(runner, task, code);

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(code, ['42\n', '10\n'], task.timeLimitMs, undefined);

    expect(results).toEqual([
      {
        testId: task.publicTests[0]?.id,
        stdout: '42\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
        passed: true,
      },
      {
        testId: task.publicTests[1]?.id,
        stdout: '10\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
        passed: false,
      },
    ]);
  });

  it('does not run when there are no public tests', async () => {
    const runner = createFakeRunner();
    const run = vi.spyOn(runner, 'run');

    const results = await runPublicTests(runner, { ...task, publicTests: [] }, '');

    expect(results).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it('rejects an incorrect number of runner results', async () => {
    const runner = createFakeRunner();
    vi.spyOn(runner, 'run').mockResolvedValueOnce([]);

    await expect(runPublicTests(runner, task, '')).rejects.toThrow(
      'Unexpected number of runner results',
    );
  });

  it('rejects more runner results than public tests', async () => {
    const runner = createFakeRunner();

    const result = {
      stdout: '42\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
    };

    vi.spyOn(runner, 'run').mockResolvedValueOnce([result, result, result]);

    await expect(runPublicTests(runner, task, '')).rejects.toThrow(
      'Unexpected number of runner results',
    );
  });

  it('propagates runner errors', async () => {
    const runner = createFakeRunner();
    const error = new Error('Runner failed');

    vi.spyOn(runner, 'run').mockRejectedValueOnce(error);

    await expect(runPublicTests(runner, task, '')).rejects.toBe(error);
  });

  it('fails timed-out tests and non-zero exit codes', async () => {
    const runner = createFakeRunner();

    vi.spyOn(runner, 'run').mockResolvedValueOnce([
      {
        stdout: '42\n',
        stderr: '',
        exitCode: -1,
        timedOut: true,
        durationMs: 2000,
      },
      {
        stdout: '20\n',
        stderr: 'Runtime error',
        exitCode: 1,
        timedOut: false,
        durationMs: 1,
      },
    ]);

    const results = await runPublicTests(runner, task, '');

    expect(results.map((result) => result.passed)).toEqual([false, false]);
  });
});

it("tells the runner the task's language", async () => {
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');

  await runPublicTests(runner, { ...task, language: 'sql' }, 'SELECT 1');

  expect(run).toHaveBeenCalledWith('SELECT 1', ['42\n', '10\n'], task.timeLimitMs, 'sql');
});
