import base, { changedLines, inPart, partBreak } from './stryker.config.mjs';

// Mutation testing of the API (pnpm mutate): as stryker.config.mjs, with the API's own tsconfig
// for the type check (Workers types instead of the DOM).

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  ...base,
  tsconfigFile: 'apps/api/tsconfig.json',
  // Not the tables: the tests build the database from the migrations, and CI's db:generate check
  // fails when a schema.ts changes without its migration.
  mutate: inPart(['apps/api/src/**/*.ts', '!**/*.test.ts', '!**/schema.ts']),
  // Just under the score on 2026-12-03 without the tables (71.47%): raise it, never lower it.
  thresholds: { ...base.thresholds, break: changedLines ? 80 : partBreak(71) },
  htmlReporter: { fileName: 'coverage/mutation/api.html' },
  jsonReporter: { fileName: 'coverage/mutation/api.json' },
};
