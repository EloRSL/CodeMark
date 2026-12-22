import { describe, vi } from 'vitest';
import { LIMITS } from '@codemark/contracts';
import { createRunner } from './runner';
import { runnerCases } from './runner.cases';
import { securityCases } from './security.cases';

vi.setConfig({
  testTimeout: LIMITS.runnerInputsPerRequest * (3 * LIMITS.runnerReadyMs + LIMITS.timeLimitMs.max),
});

const image = process.env.SANDBOX_TEST_IMAGE;

describe.skipIf(!image)('Podman integration', () => {
  const runner = createRunner(image ?? '');

  runnerCases(runner);
  securityCases(runner);
});
