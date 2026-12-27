import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { JS_PROGRAM } from '@codemark/core';
import cases from '../../../../../packages/core/src/languages.cases.json' with { type: 'json' };

// The browser runs the same cases in e2e/runner.spec.ts. A program changes the globals of whoever
// runs it, so each one gets a Node of its own.
describe('JS_PROGRAM in Node', () => {
  const start = `${JS_PROGRAM}
const node = process; // the program deletes the global one
runJavaScript(node.argv[1], node.argv[2]).then((result) =>
  node.stdout.write(JSON.stringify(result), () => node.exit()));`;

  const run = (code: string, input = '') => {
    const ran = spawnSync(process.execPath, ['-e', start, '--', code, input], { encoding: 'utf8' });
    expect(ran.stderr).toBe('');
    return JSON.parse(ran.stdout);
  };

  it.each(cases.filter((c) => c.language === 'javascript'))(
    'runs: $name',
    ({ code, input, stdout, stderr, exitCode }) => {
      expect(run(code, input)).toEqual({ stdout, stderr, exitCode });
    },
  );

  // Safari names no line of the student's code in the stack, only on the error itself: two more
  // than the student's, or a line of our print function
  it.each([
    ['throw error;', ' (line 4)'],
    ['console.log({ toJSON() { throw error; } });', ''],
  ])("gives the line of an error in Safari's shape: %s", (code, line) => {
    const error = "Object.assign(new Error('x'), { stack: 'f@\\nanonymous@', line: 6 })";
    const { stderr } = run(`const error = ${error}; ${code}`);
    expect(stderr).toBe(`Error: x${line}\n`);
  });
});
