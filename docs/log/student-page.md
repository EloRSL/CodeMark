
# Role log: student exam page, editor and runner (timursic2)

What the student exam page, editor and runner code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only timursic2 edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `LIMITS.submissionMaxRetries`
- Where: `packages/contracts/src/limits.ts`.
- What: limits automatic submission retries to three after a network error, approved by Rok.
- Added: 2026-12-08, pull request #83.

### Submit flow
- Where: `apps/web/src/modules/student/SubmissionForm.tsx` and `submitCode.ts`.
- What: confirmation, submission receipts, and network retries with the same retry key. Receipts are restored through `submissions.mine`.
- Added: 2026-12-08, pull request #83.

### Student exam page
- Where: `apps/web/src/modules/student/StudentExamPage.tsx` and `StudentTaskPanel.tsx`.
- What: `StudentExamPage` receives `ExamForStudent` from `ExamPage`.
- Added: 2026-12-05, pull request #71.

### `@types/node` in `e2e`
- Where: `e2e/package.json` (dev dependency, G16), with `"types": ["node"]` in `e2e/tsconfig.json`.
- What: Node's types for the e2e tests. `runner.spec.ts` reads `RUN_RUNNER_BENCHMARK` from `process.env` to switch on the startup benchmark.
- Added: 2026-11-28, pull request #20.

## Changed

Nothing yet.
