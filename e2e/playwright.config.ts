import { defineConfig, devices } from '@playwright/test';

const db = '.wrangler/e2e';

// GATE1_TARGET=deployed runs only the Gate 1 script, against the live site, with no local servers
// (docs/gate1.md, "On the deployment (M5)").
const target = process.env.GATE1_TARGET;
if (target !== undefined && target !== 'deployed') {
  throw new Error(`GATE1_TARGET is "${target}": leave it unset, or set it to "deployed"`);
}
const deployed = target === 'deployed';

export default defineConfig({
  testDir: '.',
  ...(deployed && { testMatch: 'gate1.spec.ts' }),
  // The tests of one file spread over the workers; Gate 1 still runs in order (test.describe.serial).
  fullyParallel: true,
  // A test.only left in a commit fails CI instead of quietly skipping every other test.
  forbidOnly: !!process.env.CI,
  // A failed test keeps its trace in test-results/, which CI uploads.
  use: { trace: 'retain-on-failure' },

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        headless: true,
      },
    },
  ],

  webServer: deployed
    ? []
    : [
        {
          // The API Worker on a fresh local D1 with the demo seed, apart from pnpm dev's database.
          // APP_ENV test turns on test.clock and test.runJobs (api.md T1, T2). wrangler stops without
          // the assets folder (../web/dist in wrangler.toml), so it's made as in pnpm dev.
          command: [
            `node -e "require('node:fs').rmSync('${db}', { recursive: true, force: true })"`,
            `node -e "require('node:fs').mkdirSync('../web/dist', { recursive: true })"`,
            `pnpm exec wrangler d1 migrations apply codemark-db --local --persist-to ${db}`,
            'pnpm exec tsx seed/generate.ts',
            `pnpm exec wrangler d1 execute codemark-db --local --persist-to ${db} --file=seed/demo.sql`,
            `pnpm exec wrangler dev --local --port 8787 --persist-to ${db} --var APP_ENV:test`,
          ].join(' && '),
          cwd: '../apps/api',
          url: 'http://localhost:8787/api/me',
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          // The web app, in demo mode, sending /api to the Worker (apps/web/vite.config.ts).
          command: 'pnpm --filter @codemark/web dev',
          url: 'http://localhost:5173/',
          reuseExistingServer: false,
          timeout: 30_000,
        },
        {
          command: 'pnpm --filter @codemark/runner exec vite preview --port 5174 --strictPort',
          url: 'http://localhost:5174/',
          reuseExistingServer: false,
          timeout: 30_000,
        },
      ],
});
