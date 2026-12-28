import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { podman } from './podman';

vi.mock('node:child_process');

const failure = (code: string) =>
  Object.assign(new Error(`spawn podman ${code}: student code`), { code });

describe('Podman process errors', () => {
  it('names the code when the process cannot be started', async () => {
    vi.mocked(spawn).mockImplementationOnce(() => {
      throw failure('E2BIG');
    });

    await expect(podman(['info'])).rejects.toThrow(
      /^Podman process could not be started \(E2BIG\)$/,
    );
  });

  it.each([
    ['ENOENT', 'Podman executable not found'],
    ['EACCES', 'Permission denied'],
    ['EMFILE', 'Process error (EMFILE)'],
  ])('says what a %s error means', async (code, reason) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    vi.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess);

    const result = podman(['info']);
    child.emit('error', failure(code));

    await expect(result).rejects.toThrow(new Error(`Podman failed: ${reason}`));
  });
});
