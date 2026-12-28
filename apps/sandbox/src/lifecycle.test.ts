import { beforeEach, describe, expect, it, vi } from 'vitest';
import { podman } from './podman';
import { ContainerCleanupError, withContainer } from './lifecycle';

vi.mock('./podman');

const command = vi.mocked(podman);
const image = `python@sha256:${'a'.repeat(64)}`;

const success = {
  stdout: '',
  stderr: '',
  exitCode: 0,
  signal: null,
  timedOut: false,
};

describe('Sandbox container lifecycle', () => {
  beforeEach(() => {
    command.mockReset();
    command.mockResolvedValue(success);
  });

  it('rejects images without a pinned digest', async () => {
    await expect(withContainer('python:latest', async () => 0)).rejects.toThrow('pinned by digest');

    expect(command).not.toHaveBeenCalled();
  });

  it('creates and removes a container', async () => {
    const result = await withContainer(image, async () => 42);

    expect(result).toBe(42);
    expect(command).toHaveBeenCalledTimes(2);

    const create = command.mock.calls[0]?.[0];
    const remove = command.mock.calls[1]?.[0];

    expect(create?.[0]).toBe('create');
    expect(remove?.[0]).toBe('rm');
    expect(remove?.at(-1)).toBe(create?.[2]);
    expect(remove).toContain('--force');
  });

  it('removes the container after execution fails', async () => {
    await expect(
      withContainer(image, async () => {
        throw new Error('Execution failed');
      }),
    ).rejects.toThrow('Execution failed');

    expect(command.mock.calls[1]?.[0][0]).toBe('rm');
  });

  it('does not execute code after creation fails', async () => {
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    const run = vi.fn(async () => 0);

    await expect(withContainer(image, run)).rejects.toThrow(
      'Container creation failed: exit code 125',
    );

    expect(run).not.toHaveBeenCalled();
    expect(command.mock.calls[1]?.[0][0]).toBe('rm');
  });

  it('says when the image is missing', async () => {
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
      stderr: `Error: ${image}: image not known\n`,
    });

    await expect(withContainer(image, async () => 0)).rejects.toThrow(
      'Container creation failed: image not known',
    );
  });

  it('reports cleanup failures', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(withContainer(image, async () => 0)).rejects.toBeInstanceOf(ContainerCleanupError);
  });

  it('uses a different container for each execution', async () => {
    const first = await withContainer(image, async (name) => name);
    const second = await withContainer(image, async (name) => name);

    expect(first).not.toBe(second);
  });
});

it('preserves execution and cleanup errors', async () => {
  command.mockReset();
  command.mockResolvedValueOnce(success);

  const executionError = new Error('Execution failed');
  const cleanupError = new Error('Cleanup failed');

  command.mockRejectedValueOnce(cleanupError);

  await expect(
    withContainer(image, async () => {
      throw executionError;
    }),
  ).rejects.toMatchObject({
    message: 'Container execution and cleanup failed',
    cause: {
      name: 'AggregateError',
      errors: [
        executionError,
        expect.objectContaining({
          message: 'Container cleanup failed',
          cause: cleanupError,
        }),
      ],
    },
  });
});
