import { Language, LIMITS, type Runner } from '@codemark/contracts';
import { SQL_PROGRAM, testPassed } from '@codemark/core';
import { nodeCommand, pythonCommand } from './bootstrap';
import { describeError } from './errors';
import { ContainerCleanupError } from './lifecycle';

/** The command that runs code in this language in the container (S55, S56). */
export const commandFor: Record<Language, (code: string) => string[]> = {
  python: (code) => pythonCommand(code),
  sql: (code) => pythonCommand(SQL_PROGRAM, code),
  javascript: nodeCommand,
};

const PRINTS_1: Record<Language, string> = {
  python: 'print(1)',
  sql: 'SELECT 1',
  javascript: 'console.log(1)',
};

async function runs(runner: Runner, language: Language): Promise<boolean> {
  try {
    const code = PRINTS_1[language];
    const [result] = await runner.run(code, [''], LIMITS.timeLimitMs.max, language);

    if (result && testPassed(result, '1')) {
      return true;
    }

    const { exitCode, stdout, stderr, timedOut } = result ?? {};
    const reason = timedOut
      ? 'timed out'
      : `exit code ${exitCode}, output ${JSON.stringify(stdout)}, error output ${JSON.stringify(stderr)}`;
    console.error(`Sandbox does not run ${language}: ${reason}`);
  } catch (error) {
    if (error instanceof ContainerCleanupError) {
      throw error;
    }

    console.error(`Sandbox does not run ${language}: ${describeError(error)}`);
  }

  return false;
}

/** The languages the image really runs: the API gives this sandbox only those (api.md #36). */
export async function workingLanguages(runner: Runner): Promise<Language[]> {
  const working: Language[] = [];

  for (const language of Language.options) {
    // twice: the first container after a start can be slow
    if ((await runs(runner, language)) || (await runs(runner, language))) {
      working.push(language);
    }
  }

  if (!working.includes('python')) {
    throw new Error('The image does not run Python');
  }

  return working;
}
