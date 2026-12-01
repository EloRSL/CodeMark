# Role log: submissions (bjaksic84, lukaazman, timursic2, tzuntar)

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. bjaksic84, lukaazman, timursic2 and tzuntar each add the entries for their part of the module; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

Nothing yet.

## Changed

### `api.md` #20, rules 2 and 4
- Docs: check the count in rule 2, then insert the row in rule 4.
- Code: the count is a condition of the insert itself (`INSERT ... SELECT ... WHERE count < LIMITS.submissionsPerTask`), so no row returned and no row for the retry key means `LIMIT_EXCEEDED`.
- Why: as two queries, 70 submissions sent at once were all stored; one statement keeps it at 50.
- Added: 2026-11-29, pull request #36.
