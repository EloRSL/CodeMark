import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/*',
      'apps/*',
      { test: { name: 'eslint-rules', include: ['eslint.config.test.js'] } },
    ],
    // Only with --coverage (CI). Istanbul, because the Workers pool doesn't support v8 coverage.
    // Screens, the runner site and flows are Playwright's job, so they have no threshold here.
    // The thresholds sit just under the coverage on 2026-11-29: raise them, never lower them.
    coverage: {
      provider: 'istanbul',
      include: ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.*'],
      reporter: ['text-summary', 'html'],
      thresholds: {
        'packages/core/src/**': { statements: 95, branches: 92, functions: 98, lines: 98 },
        'packages/contracts/src/**': { statements: 97, branches: 98, functions: 95, lines: 97 },
        'apps/api/src/**': { statements: 91, branches: 83, functions: 93, lines: 95 },
        'apps/web/src/lib/**': { statements: 80, branches: 75, functions: 87, lines: 80 },
      },
    },
  },
});
