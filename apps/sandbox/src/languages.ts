import { Language, LIMITS, type Runner } from '@codemark/contracts';
import { JS_PROGRAM, SQL_PROGRAM, testPassed } from '@codemark/core';

// waits for both outputs, then ends whatever timers the student's program left
const NODE_SCRIPT = `${JS_PROGRAM}
const node = process; // the program deletes the global one
const input = require('node:fs').readFileSync(0, 'utf8');
runJavaScript(node.argv[1], input).then(({ stdout, stderr, exitCode }) =>
  node.stdout.write(stdout, () => node.stderr.write(stderr, () => node.exit(exitCode))));
`;

// Python becomes Node, so the start signal, the limits and the exit code stay as for Python.
// A JSON string is a Python string too.
const JS_START = `import os, sys
os.execvp("node", ["node", "-e", ${JSON.stringify(NODE_SCRIPT)}, "--", sys.argv[1]])`;

/** The Python program that runs code in this language, and its arguments (S55, S56). */
export const commandFor: Record<Language, (code: string) => { program: string; args: string[] }> = {
  python: (code) => ({ program: code, args: [] }),
  sql: (code) => ({ program: SQL_PROGRAM, args: [code] }),
  javascript: (code) => ({ program: JS_START, args: [code] }),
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

    console.error(`Sandbox does not run ${language}:`, result);
  } catch (error) {
    console.error(`Sandbox does not run ${language}:`, error);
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

  return working;
}
