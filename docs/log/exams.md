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

### Mutation regression tests
- Where: `packages/core/src/grade.test.ts`, `lifecycle.test.ts`, `studentView.test.ts`, `apps/web/src/modules/exams/dateTime.test.ts`, and `apps/api/src/modules/exams/routes.test.ts`.
- What: Adds two-task grade thresholds, null-closing-time submission timing, multiple hidden/public tests, DST gap and malformed text cases, removed-task CSV scoring, and an open-exam task-change notice.
- Added: 2026-12-10, pull request #99.
