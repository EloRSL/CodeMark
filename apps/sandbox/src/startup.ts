import { podman } from './podman';

export async function prepareSandbox(): Promise<void> {
  const info = await podman([
    'info',
    '--format',
    '{{.Host.Security.Rootless}} {{.Host.CgroupsVersion}}',
  ]);

  if (info.timedOut || info.exitCode !== 0 || info.stdout.trim() !== 'true v2') {
    throw new Error('Sandbox requires rootless Podman with cgroups v2');
  }
  const controllers = await podman(['info', '--format', '{{.Host.CgroupControllers}}']);

    const available: string[] = controllers.stdout.match(/[a-z]+/g) ?? [];

  if (
    controllers.timedOut ||
    controllers.exitCode !== 0 ||
    !['cpu', 'memory', 'pids'].every((name) => available.includes(name))
  ) {
    throw new Error('Sandbox requires CPU, memory and PID cgroup controllers');
  }
  const cleanup = await podman([
    'rm',
    '--force',
    '--ignore',
    '--time=0',
    '--filter',
    'label=codemark.sandbox=true',
  ]);

  if (cleanup.timedOut || cleanup.exitCode !== 0) {
    throw new Error('Sandbox startup cleanup failed');
  }
}
