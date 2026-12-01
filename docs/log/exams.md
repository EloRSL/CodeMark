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

### Atomic closing and Markdown links
- Where: `apps/api/src/modules/exams/service.ts`, `apps/api/src/modules/platform/service.ts`, and `apps/web/src/modules/exams/MarkdownContent.tsx`.
- What: Closing an exam and its professor notice use one batch, notices are inserted once per exam and kind, missing or broken published-version task rows fail loudly, and Markdown links open without leaking the React tree prop.
- Added: 2026-12-01, pending review.

### Save feedback and unsaved editor changes
- Where: `apps/web/src/modules/exams/ExamsPage.tsx` and `ExamPage.tsx`.
- What: Exam creation, draft saves, and settings saves show green success or red failure feedback. The editor Back action prompts when settings or exercise changes are unsaved; confirming saves the exercise draft and discards unsaved settings.
- Added: 2026-11-25, pending review.
