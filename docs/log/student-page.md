
# Role log: student exam page, editor, runner, server sandbox and demo data

What this code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### `demoResetSql(r)` and `seed/generate-reset.ts` (bjaksic84)
- Where: `apps/api/seed/demoReset.ts`, with `DEMO_EXAM_CLOSES_AT`; `generate-reset.ts` writes `seed/demo-reset.sql` (git-ignored).
- What: the demo reset of `demo-data.md` (issue #183): 14 `DELETE` statements for the exams of the demo professor, then `demoSeedSql(r)`, then the Demo exam's closing time. It replaces "a one-time initialization" in the entry of pull request #98. A new table with an `exam_id`, `submission_id` or `score_record_id` column fails `test/demoReset.test.ts` until it is in the list; one that finds its exam another way (as `jobs` does through its payload) needs its own line there and a row in that test's `used`.
- Added: 2026-12-22, pull request #190.

### Finishing early, late decisions and `.txt` upload
- Where: `FinishExam.tsx`, `ReceiptDetails.tsx`, `useLateDecisions.ts` and `CodeFileDrop.tsx` in `apps/web/src/modules/student/`.
- What: The finish overview and the finished page (S53); the receipt, also with a late decision, which is read from the student's notices with `since=0` (S31); upload or drop of a `.txt` file (S13).
- Added: 2026-12-22.

### `PYTHON_COLOURS`
- Where: `apps/web/src/lib/editor/pythonColours.ts`.
- What: the editor's syntax colours (`DESIGN.md` section 2), for code shown outside `CodeEditor`, such as the sign-in demo.
- Added: 2026-12-20, pull request #172.

### Full demo seed
- Where: `packages/core/src/demo/`, exported through `@codemark/core/demo`, and `apps/api/seed/sql.ts`.
- What: Shared demo exams, tasks, submissions and hidden-test results for the seed and Gate 1; the separate export keeps hidden demo fixtures out of the web bundle.
- Added: 2026-12-10, pull request #98.

### Student exam refresh
- Where: `StudentExamPage.tsx` and `ExamPage.tsx`.
- What: The student page reloads exam details when the polled state or version differs. Temporary connection failures preserve edited code. Recovery triggers identity revalidation, with task panels and receipt queries scoped by user ID. New submissions are disabled until recovery and identity verification complete.
- Added: 2026-12-10, pull request #96.

### Student exam page
- Where: `apps/web/src/modules/student/StudentExamPage.tsx` and `StudentTaskPanel.tsx`.
- What: `StudentExamPage` receives `ExamForStudent` from `ExamPage`.
- Added: 2026-12-05, pull request #71.

### `@types/node` in `e2e`
- Where: `e2e/package.json` (dev dependency, G16), with `"types": ["node"]` in `e2e/tsconfig.json`.
- What: Node's types for the e2e tests. `runner.spec.ts` reads `RUN_RUNNER_BENCHMARK` from `process.env` to switch on the startup benchmark.
- Added: 2026-11-28, pull request #20.

## Changed

### `flows.md` section 3, step 5, and `roles/frontend.md`: the key of saved code (S14)
- Docs: `localStorage` key `exam:{examId}:task:{taskId}`.
- Code: `useCodeAutosave.ts` uses `exam:{examId}:task:{taskId}:{userId}`, and removes the keys once the student finishes (S53).
- Why: without the user, the next student on a shared computer would get the previous one's code.
- Added: 2026-12-22.

### Gate 1 step 10
- Docs: gate1.md, step 10.
- Code: The test also verifies late submission confirmation and receipt.
- Why: Regression coverage for the late submission warning (S17, S18).
- Added: 2026-12-14, pull request #95.

### Hidden-test check progress
- Docs: internal-interfaces.md, section 5.
- Code: HiddenTestCheck hides the progress counter when total is 0.
- Why: Avoid showing "0 of 0" when there is nothing to check (#114).
- Added: 2026-12-14, pull request #119.

### Demo seed initialization

- Docs: architecture.md, section 5; demo-data.md.
- Code: The demo seed preserves existing users by ID. Unexpected email conflicts and conflicts in other tables still fail.
- Why: The deployment already contains the four demo accounts. The full seed remains a one-time initialization.
- Added: 2026-12-15, pull request #98.
