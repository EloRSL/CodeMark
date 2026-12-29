import { LIMITS } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { containerArgs } from './container';
import { nodeCommand, pythonCommand } from './bootstrap';

describe('Sandbox container configuration', () => {
  const args = containerArgs('codemark-test', 'test-image', []);
  it('sets an independent container watchdog', () => {
    expect(args[args.indexOf('--timeout') + 1]).toBe(
      String(Math.ceil((LIMITS.runnerReadyMs + LIMITS.timeLimitMs.max) / 1000)),
    );
  });
  it('labels containers for sandbox startup cleanup', () => {
    expect(args).toContain('--label=codemark.sandbox=true');
  });
  it('disables networking', () => {
    expect(args).toContain('--network=none');
  });

  it('uses a read-only filesystem', () => {
    expect(args).toContain('--read-only');
    expect(args).toContain('--read-only-tmpfs=false');
  });

  it('limits the writable temporary directory', () => {
    expect(args).toContain(`/tmp:rw,noexec,nosuid,nodev,size=${LIMITS.sandboxTmpBytes}`);
  });

  it('runs without root privileges', () => {
    expect(args).toContain('--user=65534:65534');
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--security-opt=no-new-privileges');
  });

  it('limits memory and swap', () => {
    expect(args[args.indexOf('--memory') + 1]).toBe(String(LIMITS.sandboxMemoryBytes));
    expect(args[args.indexOf('--memory-swap') + 1]).toBe(String(LIMITS.sandboxMemoryBytes));
  });

  it('limits CPU and processes', () => {
    expect(args[args.indexOf('--cpus') + 1]).toBe(String(LIMITS.sandboxCpus));
    expect(args[args.indexOf('--pids-limit') + 1]).toBe(String(LIMITS.sandboxPids));
  });

  it('disables automatic image pulls and container logging', () => {
    expect(args).toContain('--pull=never');
    expect(args).toContain('--log-driver=none');
  });

  it('does not forward host proxy settings', () => {
    expect(args).toContain('--http-proxy=false');
  });
});

it('ends with the image and its command', () => {
  const command = pythonCommand('pass');

  expect(containerArgs('codemark-test', 'test-image', command).slice(-8)).toEqual([
    'test-image',
    ...command,
  ]);
});

it('passes the arguments of a program after it', () => {
  const parts = pythonCommand('program', 'SELECT "č"', '').at(-1)?.split('.');

  expect(parts?.map((part) => Buffer.from(part, 'base64').toString('utf8'))).toEqual([
    'program',
    'SELECT "č"',
    '',
  ]);
});

it.each([
  '',
  'print("Hello")\nprint("World")',
  'print("čšž")',
  'print("a\u0000b")',
  '#'.repeat(LIMITS.codeBytes),
])('preserves encoded source %#', (code) => {
  const chunks = pythonCommand(code).slice(6); // after python, its four options and the bootstrap

  expect(nodeCommand(code).slice(4)).toEqual(chunks);
  expect(Buffer.from(chunks.join(''), 'base64').toString('utf8')).toBe(code);

  for (const chunk of chunks) {
    expect(chunk.length).toBeLessThanOrEqual(65536);
    expect(chunk).not.toContain('\u0000');
  }
});

it('disables IPC and image volumes', () => {
  const args = containerArgs('codemark-test', 'test-image', []);

  expect(args).toContain('--ipc=none');
  expect(args).toContain('--image-volume=ignore');
});
