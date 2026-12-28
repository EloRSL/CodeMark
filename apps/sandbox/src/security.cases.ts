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

    it('blocks external network access', async () => {
      const results = await runner.run(
        [
          'import errno',
          'import socket',
          'print(sorted(name for _, name in socket.if_nameindex()))',
          'try:',
          '    with socket.create_connection(("192.0.2.1", 443), timeout=1):',
          '        print(False)',
          'except OSError as error:',
          '    print(error.errno == errno.ENETUNREACH)',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: "['lo']\nTrue\n",
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('enforces the configured memory and swap limits', async () => {
      const results = await runner.run(
        [
          'from pathlib import Path',
          'print(Path("/sys/fs/cgroup/memory.max").read_text().strip())',
          'print(Path("/sys/fs/cgroup/memory.swap.max").read_text().strip())',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: `${LIMITS.sandboxMemoryBytes}\n0\n`,
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('enforces the configured CPU limit', async () => {
      const results = await runner.run(
        [
          'from pathlib import Path',
          'quota, period = map(int, Path("/sys/fs/cgroup/cpu.max").read_text().split())',
          'print(quota / period)',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: `${LIMITS.sandboxCpus.toFixed(1)}\n`,
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('enforces the configured process limit', async () => {
      const results = await runner.run(
        [
          'from pathlib import Path',
          'print(Path("/sys/fs/cgroup/pids.max").read_text().strip())',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: `${LIMITS.sandboxPids}\n`,
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('enforces the temporary storage limit', async () => {
      const results = await runner.run(
        ['import os', 'info = os.statvfs("/tmp")', 'print(info.f_blocks * info.f_frsize)'].join(
          '\n',
        ),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: `${LIMITS.sandboxTmpBytes}\n`,
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('drops capabilities and prevents privilege escalation', async () => {
      const results = await runner.run(
        [
          'from pathlib import Path',
          'status = dict(line.split(":", 1) for line in Path("/proc/self/status").read_text().splitlines())',
          'print(int(status["CapEff"].strip(), 16) == 0)',
          'print(status["NoNewPrivs"].strip() == "1")',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: 'True\nTrue\n',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('allows a list of five million integers', async () => {
      const results = await runner.run(
        'a = list(range(5_000_000))\nprint(len(a))',
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toMatchObject([
        {
          stdout: '5000000\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      ]);
    });

    it('rejects allocations exceeding the memory limit', async () => {
      const results = await runner.run(
        [
          'try:',
          `    data = bytearray(${LIMITS.sandboxMemoryBytes * 2})`,
          'except MemoryError:',
          '    print("blocked")',
          'else:',
          '    print("allocated")',
        ].join('\n'),
        [''],
        LIMITS.timeLimitMs.max,
      );

      expect(results).toHaveLength(1);

      const result = results[0];
      if (!result) {
        throw new Error('Missing sandbox result');
      }

      expect(result.timedOut).toBe(false);
      expect(
        (result.exitCode === 0 && result.stdout === 'blocked\n') || result.exitCode === 137,
      ).toBe(true);
    });

    it('blocks writes when temporary storage is exhausted', async () => {
      const results = await runner.run(
        [
          'import errno',
          'try:',
          '    with open("/tmp/full.bin", "wb") as f:',
          `        for _ in range(${Math.ceil(LIMITS.sandboxTmpBytes / 1048576) + 1}):`,
          '            f.write(b"x" * 1048576)',
          'except OSError as error:',
          '    print(error.errno == errno.ENOSPC)',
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

    it('blocks creation of processes beyond the configured limit', async () => {
      const results = await runner.run(
        [
          'import errno',
          'import subprocess',
          'import sys',
          'children = []',
          'blocked = False',
          'try:',
          `    for _ in range(${LIMITS.sandboxPids + 1}):`,
          '        children.append(subprocess.Popen([sys.executable, "-c", "import time; time.sleep(20)"]))',
          'except OSError as error:',
          '    blocked = error.errno == errno.EAGAIN',
          'finally:',
          '    for child in children:',
          '        child.terminate()',
          '    for child in children:',
          '        child.wait()',
          'print(blocked)',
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
