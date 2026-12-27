import { setTimeout as sleep } from 'node:timers/promises';
import { createSandboxApi, PermanentApiError } from './api';
import { readConfig } from './config';
import { createPoller } from './poll';
import { createRunner } from './runner';
import { ContainerCleanupError } from './lifecycle';
import { prepareSandbox } from './startup';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  await prepareSandbox();

  const api = createSandboxApi(config.origin, config.secret);
  const runner = createRunner(config.image);
  const poll = createPoller(api, runner);

  let stopping = false;

  function stop(): void {
    stopping = true;
  }

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.info('Sandbox service started');

  while (!stopping) {
    const delay = await poll();

    if (!stopping && delay > 0) {
      await sleep(delay);
    }
  }

  console.info('Sandbox service stopped');
}

main().catch((error: unknown) => {
  console.error(
    error instanceof PermanentApiError || error instanceof ContainerCleanupError
      ? `Sandbox service failed: ${error.message}`
      : 'Sandbox service failed',
  );
  process.exitCode = 1;
});
