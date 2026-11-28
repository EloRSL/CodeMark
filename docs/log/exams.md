# Role log: exams (butarca)

What the exams code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only butarca edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### Core lifecycle, student view, and grades
- Where: `packages/core/src/lifecycle.ts`, `studentView.ts`, and `grade.ts`, with their tests.
- What: Pure exam-state, student-safe view, and grade calculations using UTC milliseconds.
- Added: 2026-11-22, pull request #5

### Exams API and query functions
- Where: `apps/api/src/modules/exams/`; exports are in its `index.ts`.
- What: Exam CRUD, versioning, deadline closing, grading adjustments, CSV export, and scoped student reads; tests cover endpoint access and errors.
- Added: 2026-11-22, pull request #5

### Professor exam web module
- Where: `apps/web/src/modules/exams/`; routes are wired in `apps/web/src/App.tsx`.
- What: Professor list/editor with pagination, tabs, separate Markdown instructions/tips and starter code, student preview, grading indicators, time units, and Europe/Ljubljana settings.
- Added: 2026-11-22, pull request #5

## Changed

### Save feedback and unsaved editor changes
- Where: `apps/web/src/modules/exams/ExamsPage.tsx` and `ExamPage.tsx`.
- What: Exam creation, draft saves, and settings saves show green success or red failure feedback. The editor Back action prompts when settings or exercise changes are unsaved; confirming saves the exercise draft and discards unsaved settings.
- Added: 2026-11-25, pending review.

### CSV confirmed-score source
- Docs: `exams.gradesCsv` reads confirmed scores through `review.getConfirmedScores`.
- Code: The route uses the review interface, the accounts student-member query, and computes each student's task points and grade from confirmed scores. The current review implementation still returns the documented empty stand-in until M2.
- Why: `review.getConfirmedScores` remains the documented empty-list stand-in until review's M2 implementation.
- Added: 2026-11-28, pending review.

### Grades CSV formula safety and exam API race handling
- Where: `apps/api/src/modules/exams/`.
- What: CSV text beginning with spreadsheet formula characters is prefixed with an apostrophe. Exam creation retries only join-code uniqueness collisions; concurrent publish/version collisions return `409 CONFLICT`. Professor detail selects task IDs and titles via SQLite JSON extraction rather than decoding the full final snapshot.
- Added: 2026-11-28, pending review.
