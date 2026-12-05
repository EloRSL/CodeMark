# Role log: submissions (bjaksic84, lukaazman, timursic2, tzuntar)

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. bjaksic84, lukaazman, timursic2 and tzuntar each add the entries for their part of the module; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `expectNoHiddenData(json: unknown, exam: ExamContent): void` (tzuntar)
- Where: `packages/core/src/hiddenData.ts`, exported from `@codemark/core`, so API tests and the Gate 1 script (GT-2) both use it; it throws an `Error`, so it works in Vitest and Playwright. Call it once per version a student could have seen.
- What: checks every string and key of `json` for a hidden test's input or expected output, after the comparison rule's normalisation. Raw response text that is JSON is parsed first, so escaped newlines and characters are found; other text is checked as it is.
- Added: 2026-12-05, pull request #47.

### `getCountedSubmissions`, `isCounted`, `getSubmission`, `getCheckResult`, `submissionExamId` (bjaksic84)
- Where: `apps/api/src/modules/submissions/queries.ts`, exported with `CountedSubmission` and `SubmissionRecord` from the module's `index.ts`. `app.ts` wires `submissionExamId` as the `submission` scope resolver.
- What: as `internal-interfaces.md` section 3 says. Of two submissions by one student for one task that arrive in the same millisecond, the later insert counts, the order `submissions.mine` uses. `getCountedSubmissions` returns the oldest `arrivedAt` first, `isCounted` is false for an unknown ID, and both throw when the exam isn't a practice exam and its current version has no row, instead of counting nothing (G21). `getCheckResult` throws when a stored result breaks `CheckResult` (DM-2).
- Added: 2026-12-02, pull request #48.

## Changed

### `roles/submissions.md`, `expectNoHiddenData` (tzuntar)
- Docs: fails when a hidden test's input or expected output appears anywhere in the JSON.
- Code: only as a whole word or number; numbers, booleans, whole UUIDs, SHA-256 hashes and ISO times aren't checked; a string equal to a public test's text passes, and hidden text equal to a public one or empty isn't looked for.
- Why: short hidden outputs like `9` or `36` appear by chance in IDs, times and other numbers (`09:36:00`), so "anywhere" fails clean responses.
- Added: 2026-12-05, pull request #47.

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
