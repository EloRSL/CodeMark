# Role log: submissions (bjaksic84, lukaazman, timursic2, tzuntar)

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. bjaksic84, lukaazman, timursic2 and tzuntar each add the entries for their part of the module; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `getCountedSubmissions`, `isCounted`, `getSubmission`, `getCheckResult`, `submissionExamId` (bjaksic84)
- Where: `apps/api/src/modules/submissions/queries.ts`, exported with `CountedSubmission` and `SubmissionRecord` from the module's `index.ts`. `app.ts` wires `submissionExamId` as the `submission` scope resolver.
- What: as `internal-interfaces.md` section 3 says. Of two submissions by one student for one task that arrive in the same millisecond, the later insert counts, the order `submissions.mine` uses. `getCountedSubmissions` returns the oldest `arrivedAt` first, `isCounted` is false for an unknown ID, and both throw when the exam isn't a practice exam and its current version has no row, instead of counting nothing (G21). `getCheckResult` throws when a stored result breaks `CheckResult` (DM-2).
- Added: 2026-12-02, pull request #48.

## Changed

### `api.md` #20, rules 2 and 4
- Docs: check the count in rule 2, then insert the row in rule 4.
- Code: the count is a condition of the insert itself (`INSERT ... SELECT ... WHERE count < LIMITS.submissionsPerTask`), so no row returned and no row for the retry key means `LIMIT_EXCEEDED`.
- Why: as two queries, 70 submissions sent at once were all stored; one statement keeps it at 50.
- Added: 2026-11-29, pull request #36.
