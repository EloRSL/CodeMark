import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '@codemark/contracts';
import { containerArgs } from './container';
import { commandFor } from './languages';
import { createRunner, PODMAN_MS } from './runner';
import { podman } from './podman';
import { ContainerCleanupError } from './lifecycle';

vi.mock('./podman');

const command = vi.mocked(podman);
const image = `python@sha256:${'a'.repeat(64)}`;
const runner = createRunner(image);
const timeLimitMs = LIMITS.timeLimitMs.default;

const success = {
  stdout: '',
  stderr: '',
  exitCode: 0,
  signal: null,
  timedOut: false,
  durationMs: 100,
};

function queueExecution(stdout: string, exitCode = 0, stderr = '') {
  command.mockResolvedValueOnce(success);
  command.mockResolvedValueOnce({
    ...success,
    stdout,
    stderr,
    exitCode,
  });
  command.mockResolvedValueOnce({
    ...success,
    stdout: `exited ${exitCode}`,
  });
  command.mockResolvedValueOnce(success);
}

describe('Podman runner', () => {
  beforeEach(() => {
    command.mockReset();
    command.mockResolvedValue(success);
  });

  it('returns no results for empty inputs', async () => {
    expect(await runner.run('pass', [], timeLimitMs)).toEqual([]);
    expect(command).not.toHaveBeenCalled();
  });

  it('returns successful execution output', async () => {
    queueExecution('Hello\n');

    const results = await runner.run('print("Hello")', [''], timeLimitMs);

    expect(results).toEqual([
      {
        stdout: 'Hello\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: expect.any(Number),
      },
    ]);
  });

  it('passes input and time limit to Podman', async () => {
    queueExecution('Hello\n');

    await runner.run('print(input())', ['Hello\n'], timeLimitMs);

    expect(command.mock.calls[1]).toEqual([
      ['start', '--attach', '--interactive', expect.any(String)],
      'Hello\n',
      timeLimitMs + PODMAN_MS,
      true,
    ]);
  });

  it('returns Python exception output', async () => {
    queueExecution('', 1, 'ZeroDivisionError');

    const results = await runner.run('1 / 0', [''], timeLimitMs);

    expect(results[0]).toMatchObject({
      stderr: 'ZeroDivisionError',
      exitCode: 1,
      timedOut: false,
    });
  });

  it('preserves a nonzero exit code', async () => {
    queueExecution('', 3);

    const results = await runner.run('import sys; sys.exit(3)', [''], timeLimitMs);

    expect(results[0]?.exitCode).toBe(3);
  });

  it('runs inputs in separate containers in order', async () => {
    queueExecution('first\n');
    queueExecution('second\n');

    const results = await runner.run('print(input())', ['first\n', 'second\n'], timeLimitMs);

    expect(results.map((result) => result.stdout)).toEqual(['first\n', 'second\n']);

    const creates = command.mock.calls.filter(([args]) => args[0] === 'create');

    expect(creates).toHaveLength(2);
    expect(creates[0]?.[0][2]).not.toBe(creates[1]?.[0][2]);
  });

  it('cleans up after a timeout and continues with the next input', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      stdout: 'partial output',
      exitCode: null,
      signal: 'SIGKILL',
      timedOut: true,
    });
    command.mockResolvedValueOnce(success);

    queueExecution('finished\n');

    const results = await runner.run('pass', ['first', 'second'], timeLimitMs);

    expect(results[0]).toEqual({
      stdout: '',
      stderr: '',
      exitCode: -1,
      timedOut: true,
      durationMs: timeLimitMs,
    });

    expect(results[1]?.stdout).toBe('finished\n');
    expect(command.mock.calls[2]?.[0][0]).toBe('rm');
    expect(command.mock.calls[3]?.[0][0]).toBe('create');
  });
  it('does not start another input after timeout cleanup fails', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      exitCode: null,
      signal: 'SIGKILL',
      timedOut: true,
    });
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(runner.run('pass', ['first', 'second'], timeLimitMs)).rejects.toBeInstanceOf(
      ContainerCleanupError,
    );

    expect(command).toHaveBeenCalledTimes(3);
    expect(command.mock.calls[2]?.[0][0]).toBe('rm');
  });

  it('rejects successful execution that exceeds the time limit', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      stdout: 'ok\n',
      durationMs: timeLimitMs + PODMAN_MS + 1,
    });
    command.mockResolvedValueOnce({
      ...success,
      stdout: 'exited 0',
    });
    command.mockResolvedValueOnce(success);

    expect(await runner.run('print("ok")', [''], timeLimitMs)).toEqual([
      {
        stdout: '',
        stderr: '',
        exitCode: -1,
        timedOut: true,
        durationMs: timeLimitMs,
      },
    ]);
  });
  it('rejects infrastructure failures during inspection', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(runner.run('pass', [''], timeLimitMs)).rejects.toThrow(
      'Container inspection failed',
    );

    expect(command.mock.calls[3]?.[0][0]).toBe('rm');
  });

  it('rejects inconsistent exit codes', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      stdout: 'exited 1',
    });

    await expect(runner.run('pass', [''], timeLimitMs)).rejects.toThrow(
      'Container execution status mismatch',
    );
  });

  it("starts the program of the code's language", async () => {
    queueExecution('1\n');

    await runner.run('SELECT 1', [''], timeLimitMs, 'sql');

    expect(command.mock.calls[0]?.[0]).toEqual(
      containerArgs(expect.any(String), image, commandFor.sql('SELECT 1')),
    );
  });

  it("doesn't count Podman's own time against the program", async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      stdout: 'ok\n',
      durationMs: timeLimitMs + PODMAN_MS - 1,
    });
    command.mockResolvedValueOnce({ ...success, stdout: 'exited 0' });

    expect(await runner.run('print("ok")', [''], timeLimitMs)).toEqual([
      { stdout: 'ok\n', stderr: '', exitCode: 0, timedOut: false, durationMs: timeLimitMs },
    ]);
    expect(command.mock.calls[1]?.[2]).toBe(timeLimitMs + PODMAN_MS);
  });

  it('starts code without a language as Python', async () => {
    queueExecution('1\n');

    await runner.run('print(1)', [''], timeLimitMs);

    expect(command.mock.calls[0]?.[0]).toEqual(
      containerArgs(expect.any(String), image, commandFor.python('print(1)')),
    );
  });
});
