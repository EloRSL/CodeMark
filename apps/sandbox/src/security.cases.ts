import { LIMITS, type Runner } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';

export function securityCases(runner: Runner): void {
  describe('Sandbox security (SEC-14)', () => {
    it('does not run student code as root', async () => {
      const results = await runner.run(
        'import os\nprint(os.getuid() != 0)',
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'True\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('blocks writes outside the temporary directory', async () => {
      const results = await runner.run(
        [
          'import errno',
          'try:',
          '    with open("/etc/codemark-test.txt", "w") as f:',
          '        f.write("test")',
          'except OSError as error:',
          '    print(error.errno == errno.EROFS)',
          'else:',
          '    print(False)',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'True\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('allows writes inside the temporary directory', async () => {
      const results = await runner.run(
        [
          'with open("/tmp/codemark-test.txt", "w") as f:',
          '    f.write("temporary")',
          'with open("/tmp/codemark-test.txt") as f:',
          '    print(f.read())',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'temporary\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('does not expose the sandbox API secret', async () => {
      const results = await runner.run(
        'import os\nprint("SANDBOX_SECRET" in os.environ)',
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'False\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('limits both standard output and standard error', async () => {
      const results = await runner.run(
        [
          'import sys',
          `sys.stdout.write("a" * ${LIMITS.storedOutputBytes * 2})`,
          `sys.stderr.write("b" * ${LIMITS.storedOutputBytes * 2})`,
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'a'.repeat(LIMITS.storedOutputBytes),
          stderr: 'b'.repeat(LIMITS.storedOutputBytes),
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });
  });
}
