import { describe, expect, it, vi } from 'vitest';
import { LIMITS } from '@codemark/contracts';
import { createRunner } from './runner';
import { runnerCases } from './runner.cases';
import { securityCases } from './security.cases';
import { withContainer } from './lifecycle';
import { podman } from './podman';

vi.setConfig({
  testTimeout: LIMITS.runnerInputsPerRequest * (3 * LIMITS.runnerReadyMs + LIMITS.timeLimitMs.max),
});

const image = process.env.SANDBOX_TEST_IMAGE;

describe.skipIf(!image)('Podman integration', () => {
  const runner = createRunner(image ?? '');

  runnerCases(runner);
  securityCases(runner);

  it('does not execute student code without a valid start signal', async () => {
    const result = await withContainer(
      image ?? '',
      (name) =>
        podman(['start', '--attach', '--interactive', name], '\x02', LIMITS.timeLimitMs.max),
      'print("STUDENT_EXECUTED")',
    );

    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('CODEMARK_READY\n');
    expect(result.stderr).toContain('Missing sandbox start signal');
  });
});
