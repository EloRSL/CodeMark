import { setTimeout as sleep } from 'node:timers/promises';
import { createSandboxApi } from './api';
import { readConfig } from './config';
import { workingLanguages } from './languages';
import { createPoller } from './poll';
import { createRunner } from './runner';
import { prepareSandbox } from './startup';
import { describeError } from './errors';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  await prepareSandbox();

  const api = createSandboxApi(config.origin, config.secret);
  const runner = createRunner(config.image);
  const languages = await workingLanguages(runner);

  if (!languages.includes('python')) {
    throw new Error('The image does not run Python');
  }

  const poll = createPoller(api, runner, languages);

  let stopping = false;

  function stop(): void {
    stopping = true;
  }

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.info('Sandbox service started');
  console.info(`Sandbox languages: ${languages.join(', ')}`);

  while (!stopping) {
    const delay = await poll();

    if (!stopping && delay > 0) {
      await sleep(delay);
    }
  }

  console.info('Sandbox service stopped');
}

main().catch((error: unknown) => {
  console.error(`Sandbox service failed: ${describeError(error)}`);
  process.exitCode = 1;
});
