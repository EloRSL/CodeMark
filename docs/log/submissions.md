# Role log: submissions (bjaksic84, lukaazman, timursic2, tzuntar)

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. bjaksic84, lukaazman, timursic2 and tzuntar each add the entries for their part of the module; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `expectNoHiddenData(json: unknown, exam: ExamContent): void`
- Where: `packages/core/src/hiddenData.ts`, exported from `@codemark/core`, so API tests and the Gate 1 script (GT-2) both use it; it throws an `Error`, so it works in Vitest and Playwright. Call it once per version a student could have seen.
- What: fails when a hidden test's input or expected output appears as a whole word or number in any string or key, after the comparison rule's normalisation. Not checked: numbers, booleans, strings that are a UUID, SHA-256 or ISO time, strings equal to a public test's text, hidden text equal to a public one or empty.
- Why the exceptions: short outputs like `9` or `36` would otherwise match IDs and times by chance.
- Added: 2026-12-02, this pull request.

## Changed

### `api.md` #20, rules 2 and 4
- Docs: check the count in rule 2, then insert the row in rule 4.
- Code: the count is a condition of the insert itself (`INSERT ... SELECT ... WHERE count < LIMITS.submissionsPerTask`), so no row returned and no row for the retry key means `LIMIT_EXCEEDED`.
- Why: as two queries, 70 submissions sent at once were all stored; one statement keeps it at 50.
- Added: 2026-11-29, pull request #36.
