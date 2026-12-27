import { beforeEach, describe, expect, it, vi } from 'vitest';
import { podman } from './podman';
import { prepareSandbox } from './startup';

vi.mock('./podman');

const command = vi.mocked(podman);

const success = {
  stdout: 'true v2\n',
  stderr: '',
  exitCode: 0,
  signal: null,
  timedOut: false,
};

describe('Sandbox startup', () => {
  beforeEach(() => {
    command.mockReset();
    command.mockResolvedValue(success);
  });

  it('checks rootless Podman before removing sandbox containers', async () => {
    await prepareSandbox();

    expect(command).toHaveBeenCalledTimes(2);

    expect(command).toHaveBeenNthCalledWith(1, [
      'info',
      '--format',
      '{{.Host.Security.Rootless}} {{.Host.CgroupsVersion}}',
    ]);

    expect(command).toHaveBeenNthCalledWith(2, [
      'rm',
      '--force',
      '--ignore',
      '--time=0',
      '--filter',
      'label=codemark.sandbox=true',
    ]);
  });

  it.each(['false v2', 'true v1', ''])(
    'rejects unsupported Podman configuration: %s',
    async (stdout) => {
      command.mockResolvedValueOnce({ ...success, stdout });

      await expect(prepareSandbox()).rejects.toThrow(
        'Sandbox requires rootless Podman with cgroups v2',
      );

      expect(command).toHaveBeenCalledOnce();
    },
  );

  it('rejects a failed Podman info command', async () => {
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(prepareSandbox()).rejects.toThrow(
      'Sandbox requires rootless Podman with cgroups v2',
    );

    expect(command).toHaveBeenCalledOnce();
  });

  it('rejects failed startup cleanup', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(prepareSandbox()).rejects.toThrow('Sandbox startup cleanup failed');
  });

  it('rejects a startup cleanup timeout', async () => {
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...success,
      timedOut: true,
    });

    await expect(prepareSandbox()).rejects.toThrow('Sandbox startup cleanup failed');
  });
});
