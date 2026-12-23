// Mutation testing (pnpm mutate): Stryker changes the code one small step at a time (a mutant) and
// runs the tests; a mutant no test fails on is a test gap. Every test runs, the API's in the
// Workers runtime included, so a contract or core mutant is caught wherever the code is used.
// This file mutates the packages and the web app; stryker.api.config.mjs mutates the API, which
// needs its own tsconfig for the type check.
import process from 'node:process';

// A run on chosen lines (--mutate, as .github/scripts/mutate-changed.mjs does for a pull request)
// stops each mutant at the first test that catches it, and needs 80% of them caught.
export const changedLines = process.argv.some((a) => /^(?:-m|--mutate)(?:=|$)/.test(a));

// The nightly workflow runs the files in parts, each with the full run's settings. MUTATE_PART holds
// a part's globs or, each with a !, the globs of all the other parts.
const part = process.env.MUTATE_PART?.split(',') ?? [];
export const inPart = (globs) =>
  part.some((g) => !g.startsWith('!'))
    ? [...part, ...globs.filter((g) => g.startsWith('!'))]
    : [...globs, ...part];
export const partBreak = (fullRun) => Number(process.env.MUTATE_BREAK || fullRun);

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  // Vitest's "related" filter misses the API's tests, so every test runs; Stryker then reruns only
  // the tests that reach each mutant.
  vitest: { configFile: 'vitest.config.ts', related: false },
  // pnpm keeps the plugins out of Stryker's own search, so they are resolved from here.
  plugins: ['@stryker-mutator/vitest-runner', '@stryker-mutator/typescript-checker'].map((p) =>
    import.meta.resolve(p),
  ),
  // A mutant that doesn't compile can't happen, so it isn't a test gap.
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.stryker.json',
  // The web app's screens are Playwright's job, as for coverage: only its .ts files and lib/.
  mutate: inPart([
    'packages/*/src/**/*.ts',
    'apps/web/src/**/*.ts',
    'apps/web/src/lib/**/*.tsx',
    '!**/*.test.{ts,tsx}',
  ]),
  // Every mutator, code that runs on import included (such a mutant reruns every test). The full
  // run runs every test against every mutant, so the report shows which tests catch it.
  mutator: { excludedMutations: [] },
  ignoreStatic: false,
  disableBail: !changedLines,
  // Such a mutant reruns all 423 tests, about 30 s, and longer while the runners share the CPU;
  // with the default 5 s it would time out (which counts as caught) before its tests end.
  timeoutMS: 60_000,
  // The mutants go into the files themselves, which are put back at the end. In a copy, the API's
  // and web app's tests would import @codemark/contracts and @codemark/core through their
  // node_modules links, which lead to the real files, and never see those packages' mutants.
  inPlace: true,
  // The full run's break sits just under the score on 2026-12-03 (65.67%): raise it, never lower it.
  // Each nightly part is held on its own to this one, or to its higher one in mutation.yml.
  thresholds: { high: 95, low: 85, break: changedLines ? 80 : partBreak(65) },
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'coverage/mutation/packages.html' },
  jsonReporter: { fileName: 'coverage/mutation/packages.json' },
  // Files Stryker doesn't need to read.
  ignorePatterns: [
    '**/dist',
    'coverage',
    '.claude',
    'Claude outputs',
    'apps/runner/public/pyodide',
    '**/.wrangler',
    'e2e/test-results',
    'e2e/playwright-report',
  ],
  // The copies of the original files while they're mutated, in a folder git and Prettier skip.
  tempDirName: '.cache',
  cleanTempDir: 'always',
};
