import { describe, expect, it } from 'vitest';
import { DEMO_SUBMISSION_IDS } from './submissions';
import { DEMO_CHECKS } from './checks';

describe('demo submissions', () => {
  it('uses the documented submission IDs', () => {
    expect(DEMO_SUBMISSION_IDS).toEqual({
      ana: '00000000-0000-4000-8000-000000000501',
      bor: '00000000-0000-4000-8000-000000000502',
      cvetka: '00000000-0000-4000-8000-000000000503',
      borLate: '00000000-0000-4000-8000-000000000504',
    });
  });

  it('stores no stderr for successful hidden tests', () => {
    const results = DEMO_CHECKS.flatMap((check) => check.results);
    const passed = results.filter((result) => result.passed);

    expect(passed).toHaveLength(5);

    for (const result of passed) {
      expect(result.stderr).toBe('');
      expect(result.exitCode).toBe(0);
      expect(result.timedOut).toBe(false);
    }
  });
});
