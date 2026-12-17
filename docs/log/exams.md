# Role log: exams

What the exams code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### `getDraft(db: Db, examId: string): Promise<ExamContent | null>`
- Where: `apps/api/src/modules/exams/service.ts`, exported from the module's `index.ts`.
- What: the exam's draft, in every state, for `grading.trial`. Only for the professor's requests (CAP-5). `null` when the exam doesn't exist.
- Added: 2026-12-17, pull request #TBD.

### The app runs in a data router, and the exam editor blocks leaving
- Where: `apps/web/src/App.tsx` (`createBrowserRouter`), `useBlocker` in `apps/web/src/modules/exams/ExamPage.tsx`.
- What: every way out of the editor (its Back, Students and Review, the browser's Back) asks about unsaved changes and saves the draft first. A page that uses `useBlocker` must be tested in `createMemoryRouter` with `RouterProvider`, not in `MemoryRouter`.
- Added: 2026-12-17, pull request #143.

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
