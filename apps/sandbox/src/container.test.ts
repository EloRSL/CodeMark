import { LIMITS } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { containerArgs } from './container';
import { PYTHON_BOOTSTRAP } from './bootstrap';

describe('Sandbox container configuration', () => {
  const args = containerArgs('codemark-test', 'test-image');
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

it.each([
  '',
  'print("Hello")\nprint("World")',
  'print("čšž")',
  'print("a\u0000b")',
  '#'.repeat(LIMITS.codeBytes),
])('preserves encoded Python source %#', (code) => {
  const args = containerArgs('codemark-test', 'test-image', code);
  const bootstrapIndex = args.indexOf(PYTHON_BOOTSTRAP);
  const chunks = args.slice(bootstrapIndex + 1);

  expect(bootstrapIndex).toBeGreaterThan(0);
  expect(Buffer.from(chunks.join(''), 'base64').toString('utf8')).toBe(code);

  for (const chunk of chunks) {
    expect(chunk.length).toBeLessThanOrEqual(65536);
    expect(chunk).not.toContain('\u0000');
  }
});

it('disables IPC and image volumes', () => {
  const args = containerArgs('codemark-test', 'test-image');

  expect(args).toContain('--ipc=none');
  expect(args).toContain('--image-volume=ignore');
});
