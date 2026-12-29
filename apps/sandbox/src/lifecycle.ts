import { randomUUID } from 'node:crypto';
import { pythonCommand } from './bootstrap';
import { containerArgs } from './container';
import { podman } from './podman';

export class ContainerCleanupError extends Error {}

async function removeContainer(name: string): Promise<void> {
  try {
    const removed = await podman(['rm', '--force', '--ignore', '--time=0', name]);

    if (removed.timedOut || removed.exitCode !== 0) {
      throw new Error('Container removal failed');
    }
  } catch (error) {
    throw new ContainerCleanupError('Container cleanup failed', {
      cause: error,
    });
  }
}

export async function withContainer<T>(
  image: string,
  run: (name: string) => Promise<T>,
  command: string[] = pythonCommand('pass'),
): Promise<T> {
  if (!/^.+@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error('Sandbox image must be pinned by digest');
  }

  const name = `codemark-${randomUUID()}`;
  let result: T;

  try {
    const created = await podman(containerArgs(name, image, command));

    if (created.timedOut) {
      throw new Error('Container creation timed out');
    }

    if (created.exitCode !== 0) {
      const reason = created.stderr.includes('image not known')
        ? 'image not known'
        : `exit code ${created.exitCode}`;

      throw new Error(`Container creation failed: ${reason}`);
    }

    result = await run(name);
  } catch (error) {
    try {
      await removeContainer(name);
    } catch (cleanupError) {
      throw new ContainerCleanupError('Container execution and cleanup failed', {
        cause: new AggregateError([error, cleanupError]),
      });
    }

    throw error;
  }

  await removeContainer(name);
  return result;
}
