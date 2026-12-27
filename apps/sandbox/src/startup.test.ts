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

const controllers = {
  ...success,
  stdout: '[cpu memory pids]\n',
};

describe('Sandbox startup', () => {
  beforeEach(() => {
    command.mockReset();
    command.mockResolvedValue(success);
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce(controllers);
  });

  it('checks Podman and controllers before removing sandbox containers', async () => {
    await prepareSandbox();

    expect(command).toHaveBeenCalledTimes(3);

    expect(command).toHaveBeenNthCalledWith(1, [
      'info',
      '--format',
      '{{.Host.Security.Rootless}} {{.Host.CgroupsVersion}}',
    ]);

    expect(command).toHaveBeenNthCalledWith(2, ['info', '--format', '{{.Host.CgroupControllers}}']);

    expect(command).toHaveBeenNthCalledWith(3, [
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
      command.mockReset();
      command.mockResolvedValueOnce({ ...success, stdout });

      await expect(prepareSandbox()).rejects.toThrow(
        'Sandbox requires rootless Podman with cgroups v2',
      );

      expect(command).toHaveBeenCalledOnce();
    },
  );

  it('rejects a failed Podman info command', async () => {
    command.mockReset();
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(prepareSandbox()).rejects.toThrow(
      'Sandbox requires rootless Podman with cgroups v2',
    );

    expect(command).toHaveBeenCalledOnce();
  });

  it.each(['[memory pids]', '[cpu pids]', '[cpu memory]', '[]'])(
    'rejects missing cgroup controllers: %s',
    async (stdout) => {
      command.mockReset();
      command.mockResolvedValueOnce(success);
      command.mockResolvedValueOnce({ ...controllers, stdout });

      await expect(prepareSandbox()).rejects.toThrow(
        'Sandbox requires CPU, memory and PID cgroup controllers',
      );

      expect(command).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects a failed controller check', async () => {
    command.mockReset();
    command.mockResolvedValueOnce(success);
    command.mockResolvedValueOnce({
      ...controllers,
      exitCode: 125,
    });

    await expect(prepareSandbox()).rejects.toThrow(
      'Sandbox requires CPU, memory and PID cgroup controllers',
    );

    expect(command).toHaveBeenCalledTimes(2);
  });

  it('rejects failed startup cleanup', async () => {
    command.mockResolvedValueOnce({
      ...success,
      exitCode: 125,
    });

    await expect(prepareSandbox()).rejects.toThrow('Sandbox startup cleanup failed');
  });

  it('rejects a startup cleanup timeout', async () => {
    command.mockResolvedValueOnce({
      ...success,
      timedOut: true,
    });

    await expect(prepareSandbox()).rejects.toThrow('Sandbox startup cleanup failed');
  });
});
