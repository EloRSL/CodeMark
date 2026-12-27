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

  it.each(cases.filter((c) => c.language === 'javascript'))(
    'runs: $name',
    ({ code, input, stdout, stderr, exitCode }) => {
      const ran = spawnSync(process.execPath, ['-e', start, '--', code, input], {
        encoding: 'utf8',
      });
      expect(ran.stderr).toBe('');
      expect(JSON.parse(ran.stdout)).toEqual({ stdout, stderr, exitCode });
    },
  );
});
