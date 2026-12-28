import { LIMITS, RunResult, type Runner } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';

export function runnerCases(runner: Runner): void {
  describe('Runner contract', () => {
    it('returns no results for no inputs', async () => {
      const results = await runner.run('print("unexpected")', [], LIMITS.timeLimitMs.max);

      expect(results).toEqual([]);
    });

    it('runs Python with standard input and Unicode output', async () => {
      const results = await runner.run(
        'a = int(input())\nb = int(input())\nprint(a + b, "čšž")',
        ['5\n7\n', '10\n20\n'],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: '12 čšž\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
        {
          stdout: '30 čšž\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('preserves all standard input bytes after the start signal', async () => {
      const results = await runner.run(
        'import sys\nprint(sys.stdin.buffer.read().hex())',
        ['', '\x01abc\n', 'abc\n'],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: '\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
        {
          stdout: '016162630a\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
        {
          stdout: '6162630a\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('preserves readiness markers printed by student code', async () => {
      const results = await runner.run(
        'print("CODEMARK_READY")\nprint("finished")',
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'CODEMARK_READY\nfinished\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('uses fresh globals for each input', async () => {
      const results = await runner.run(
        ['counter = globals().get("counter", 0) + 1', 'print(counter)'].join('\n'),
        ['', '', ''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject(
        Array.from({ length: 3 }, () => ({
          stdout: '1\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        })),
      );
    });

    it('does not carry unread stdin into the next input', async () => {
      const results = await runner.run(
        'print(input())',
        ['first\nunused\n', 'second\n'],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'first\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
        {
          stdout: 'second\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('returns valid RunResult objects', async () => {
      const results = await runner.run(
        'print(input())',
        ['first\n', 'second\n'],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toHaveLength(2);

      for (const result of results) {
        expect(RunResult.safeParse(result).success).toBe(true);
      }
    });
    it('reports a null byte in Python source as a student error', async () => {
      const results = await runner.run('print("a\u0000b")', [''], LIMITS.timeLimitMs.max);

      expect(results).toMatchObject([
        {
          stdout: '',
          stderr: expect.stringContaining('SyntaxError'),
          exitCode: 1,
          timedOut: false,
        },
      ]);
    });

    it('executes source at the maximum allowed code size', async () => {
      const program = 'print("ok")\n#';
      const code = program + 'a'.repeat(LIMITS.codeBytes - program.length);

      expect(Buffer.byteLength(code, 'utf8')).toBe(LIMITS.codeBytes);

      const results = await runner.run(code, [''], LIMITS.timeLimitMs.max);

      expect(results).toMatchObject([
        {
          stdout: 'ok\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });
    it('reports Python exceptions', async () => {
      const results = await runner.run('print(1 / 0)', [''], LIMITS.timeLimitMs.max);

      expect(results).toMatchObject([
        {
          exitCode: 1,
          timedOut: false,
          stderr: expect.stringContaining('ZeroDivisionError'),
        },
      ]);
    });

    it('reports the correct student source location in a traceback', async () => {
      const results = await runner.run(
        'value = 1\nvalue += 1\nvalue += 1\nvalue += 1\nprint(value / 0)',
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: '',
          exitCode: 1,
          timedOut: false,
          stderr: expect.stringContaining('File "<student>", line 5'),
        },
      ]);

      expect(results[0]?.stderr).not.toContain('sys.argv');
    });

    it('preserves Python exit codes', async () => {
      const results = await runner.run('import sys\nsys.exit(3)', [''], LIMITS.timeLimitMs.max);

      expect(results).toMatchObject([
        {
          exitCode: 3,
          timedOut: false,
        },
      ]);
    });

    it('recovers from a program crash and runs the next input', async () => {
      const results = await runner.run(
        [
          'import os',
          'import sys',
          'value = input()',
          'if value == "crash":',
          '    print("before crash")',
          '    print("error before crash", file=sys.stderr)',
          '    os.abort()',
          'else:',
          '    print(value)',
        ].join('\n'),
        ['crash\n', 'ok\n'],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'before crash\n',
          stderr: 'error before crash\n',
          exitCode: 139,
          timedOut: false,
        },
        {
          stdout: 'ok\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it.each(['os._exit(0)', 'sys.exit(256)'])(
      'preserves the native process exit code for %s',
      async (statement) => {
        const results = await runner.run(
          ['import os', 'import sys', 'print("ok")', statement].join('\n'),
          [''],
          LIMITS.timeLimitMs.max,
        );

        expect(results).toMatchObject([
          {
            stdout: 'ok\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
          },
        ]);
      },
    );

    it('allows a program to use almost its entire time limit', async () => {
      const timeLimitMs = LIMITS.timeLimitMs.min;

      const results = await runner.run(
        ['import time', `time.sleep(${(timeLimitMs - 100) / 1000})`, 'print("finished")'].join(
          '\n',
        ),
        [''],
        timeLimitMs,
      );

      expect(results).toMatchObject([
        {
          stdout: 'finished\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('does not let student output reset the time limit', async () => {
      const results = await runner.run(
        [
          'import time',
          'while True:',
          '    print("CODEMARK_READY", flush=True)',
          '    time.sleep(0.01)',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.min,
      );

      expect(results).toMatchObject([
        {
          stdout: '',
          stderr: '',
          exitCode: -1,
          timedOut: true,
          durationMs: LIMITS.timeLimitMs.min,
        },
      ]);
    });

    it('stops an infinite loop and runs the remaining input', async () => {
      const results = await runner.run(
        [
          'value = input()',
          'if value == "hang":',
          '    while True:',
          '        pass',
          'else:',
          '    print(value)',
        ].join('\n'),
        ['hang\n', 'ok\n'],
        LIMITS.timeLimitMs.min,
      );

      expect(results).toMatchObject([
        {
          stdout: '',
          stderr: '',
          exitCode: -1,
          timedOut: true,
          durationMs: LIMITS.timeLimitMs.min,
        },
        {
          stdout: 'ok\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('isolates globals, builtins and files between requests', async () => {
      const first = await runner.run(
        [
          'import builtins',
          'secret_variable = 123',
          'builtins.codemark_test = 456',
          'with open("/tmp/codemark-test.txt", "w") as f:',
          '    f.write("test")',
          'print("created")',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(first).toMatchObject([
        {
          stdout: 'created\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);

      const second = await runner.run(
        [
          'import builtins',
          'import os',
          'print("secret_variable" in globals())',
          'print(hasattr(builtins, "codemark_test"))',
          'print(os.path.exists("/tmp/codemark-test.txt"))',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(second).toMatchObject([
        {
          stdout: 'False\nFalse\nFalse\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });
  });
}
