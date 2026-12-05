# Role log: submissions (bjaksic84, lukaazman, timursic2, tzuntar)

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. bjaksic84, lukaazman, timursic2 and tzuntar each add the entries for their part of the module; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `expectNoHiddenData(json: unknown, exam: ExamContent): void`
- Where: `packages/core/src/hiddenData.ts`, exported from `@codemark/core`, so API tests and the Gate 1 script (GT-2) both use it; it throws an `Error`, so it works in Vitest and Playwright. Call it once per version a student could have seen.
- What: fails when a hidden test's input or expected output appears as a whole word or number in any string or key, after the comparison rule's normalisation. Not checked: numbers, booleans, strings that are a UUID, SHA-256 or ISO time, strings equal to a public test's text, hidden text equal to a public one or empty.
- Why the exceptions: short outputs like `9` or `36` would otherwise match IDs and times by chance.
- Added: 2026-12-02, this pull request.

### `getCountedSubmissions`, `isCounted`, `getSubmission`, `getCheckResult`, `submissionExamId` (bjaksic84)
- Where: `apps/api/src/modules/submissions/queries.ts`, exported with `CountedSubmission` and `SubmissionRecord` from the module's `index.ts`. `app.ts` wires `submissionExamId` as the `submission` scope resolver.
- What: as `internal-interfaces.md` section 3 says. Of two submissions by one student for one task that arrive in the same millisecond, the later insert counts, the order `submissions.mine` uses. `getCountedSubmissions` returns the oldest `arrivedAt` first, `isCounted` is false for an unknown ID, and both throw when the exam isn't a practice exam and its current version has no row, instead of counting nothing (G21). `getCheckResult` throws when a stored result breaks `CheckResult` (DM-2).
- Added: 2026-12-02, pull request #48.

## Changed

### `api.md` #25 `recheck.submit`, rule 1 (lukaazman)
- Docs: skip a result whose submission isn't counted any more (`getCountedSubmissions`).
- Code: `apps/api/src/modules/submissions/recheck.ts` applies the counted-submission rule (`data-model.md`) in its own query, marked `shortcut:`.
- Why: `getCountedSubmissions` isn't in `main` yet (review task 2, M2); it replaces the query once it is.
- Added: 2026-12-01, pull request #46.

### `api.md` #20, rules 2 and 4
- Docs: check the count in rule 2, then insert the row in rule 4.
- Code: the count is a condition of the insert itself (`INSERT ... SELECT ... WHERE count < LIMITS.submissionsPerTask`), so no row returned and no row for the retry key means `LIMIT_EXCEEDED`.
- Why: as two queries, 70 submissions sent at once were all stored; one statement keeps it at 50.
- Added: 2026-11-29, pull request #36.
