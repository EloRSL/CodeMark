# Role log: student exam page, editor and runner (timursic2)

What the student exam page, editor and runner code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only timursic2 edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added


### `@types/node` in `e2e`
- Where: `e2e/package.json` (dev dependency, G16), with `"types": ["node"]` in `e2e/tsconfig.json`.
- What: Node's types for the e2e tests. `runner.spec.ts` reads `RUN_RUNNER_BENCHMARK` from `process.env` to switch on the startup benchmark.
- Added: 2026-11-28, pull request #20.

## Changed

Nothing yet.
