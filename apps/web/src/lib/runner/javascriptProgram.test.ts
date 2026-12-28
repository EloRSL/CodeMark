import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '@codemark/contracts';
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

  it.each(['log', 'error'])('keeps the first part of endless console.%s output', (method) => {
    // 600 MB of text, more than a string can hold
    const result = run(
      `const s = 'x'.repeat(1e6); for (let i = 0; i < 600; i++) console.${method}(s);`,
    );
    const kept = 'x'.repeat(LIMITS.storedOutputBytes);
    expect(result).toEqual({
      stdout: '',
      stderr: '',
      exitCode: 0,
      [`std${method === 'log' ? 'out' : 'err'}`]: kept,
    });
  });

  it('gives the line of an error in the shape of Firefox', () => {
    const stack = '@http://localhost:5174/runJavaScript.js line 9 > AsyncFunction:6:3';
    const { stderr } = run(`throw Object.assign(new Error('x'), { stack: '${stack}' });`);
    expect(stderr).toBe('Error: x (line 4)\n');
  });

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
