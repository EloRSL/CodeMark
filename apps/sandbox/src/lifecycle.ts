import { randomUUID } from 'node:crypto';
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
  code = 'pass',
): Promise<T> {
  if (!/^.+@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error('Sandbox image must be pinned by digest');
  }

  const name = `codemark-${randomUUID()}`;
  let result: T;

  try {
    const created = await podman(containerArgs(name, image, code));

    if (created.timedOut || created.exitCode !== 0) {
      throw new Error(`Container creation failed: ${created.stderr}`);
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
