# Role log: AI grading (lukaazman)

What the AI grading code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only lukaazman edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

Nothing yet.

## Changed

### `internal-interfaces.md` section 3, `gradeSubmissionJob` step 1
- Docs: return `done` when the submission is missing, isn't counted, or belongs to a practice exam.
- Code: also returns `done` when the submission already has score records, and `onFailed` then writes nothing.
- Why: the role file asks for no second AI call when the job runs again after a success; without this check every run calls the AI again.
- Added: 2026-12-01, pull request #45.

### `roles/grading.md`, "You use" `isCounted`, `getSubmission`, `getCheckResult`
- Docs: use bjaksic84's functions; until they exist, demo data rows.
- Code: `apps/api/src/modules/grading/job.ts` reads the submission, its check result and the counted-submission rule (`data-model.md`) in its own read-only joins, marked `shortcut:`.
- Why: the functions aren't in `main` yet (review task 2, M2). They replace the joins once they are.
- Added: 2026-12-01, pull request #45.
