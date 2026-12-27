import { LIMITS } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { containerArgs } from './container';
import { PYTHON_BOOTSTRAP } from './bootstrap';

describe('Sandbox container configuration', () => {
  const args = containerArgs('codemark-test', 'test-image');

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

it('passes the arguments of a program after it', () => {
  const args = containerArgs('codemark-test', 'test-image', 'program', ['SELECT "1"']);

  expect(args.slice(-3)).toEqual([PYTHON_BOOTSTRAP, 'program', 'SELECT "1"']);
});

it('passes Python code as a single argument', () => {
  const code = 'print("Hello")\nprint("World")';
  const args = containerArgs('codemark-test', 'test-image', code);

  expect(args.slice(-3)).toEqual(['-c', PYTHON_BOOTSTRAP, code]);
});

it('disables IPC and image volumes', () => {
  const args = containerArgs('codemark-test', 'test-image');

  expect(args).toContain('--ipc=none');
  expect(args).toContain('--image-volume=ignore');
});
