# Role log: exams

What the exams code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### A task's language (S55)
- Where: `languageOf(task)` in `packages/core/src/languages.ts`; `LanguagePicker.tsx`, with an icon for each language; `newExamVersion` refuses a changed one.
- What: ask `languageOf` instead of reading `task.language`, which is missing for Python. `languageLocked` disables the picker for a task of the current version; one added after publishing can still choose.
- Added: 2026-12-27.

### `exams.adjustCriterion` and `getCriterionAdjustments` (S50)
- Where: `adjustCriterion` in `apps/api/src/modules/exams/service.ts`, the table `criterion_adjustments`, and `grade()` in `packages/core/src/grade.ts`.
- What: removes one criterion of a task from the grade, as `exams.adjustTask` does for a task. Everything that calls `grade()` passes `criterionAdjustments` too. `neededCriteria` in `review/release.ts`, which replaces `skippedTasks`, says which criteria still need a confirmed score.
- Added: 2026-12-26.

### A draft that is open twice
- Where: `useDraftSaving.ts` (`rev`, `PAGE_ID`, `isConflict`, `unsure`), `useLeaveGuard.ts`, `ExamPage.tsx`.
- What: every save sends the revision the page started from and the page's ID, and the one on closing the tab `closing` too (`api.md` #14). When a newer draft is stored, the page keeps what was typed and says so; a page where nothing was changed takes the newer draft over. After saves whose answers were lost, the page compares the stored draft with what it sent, so its own save isn't a conflict. Until it knows, a draft changed back to the last saved one is saved again too, at the latest before the page is left. A page that the browser's Back brings to life after a stored save on closing reloads itself, because its revision is old by then. A refused page saves nothing more by itself, and leaving it asks whether to lose the changes.
- Added: 2026-12-24.

### AI drafts in the task editor (S45)
- Where: `apps/web/src/modules/exams/AiDraft.tsx`; `TaskTestsSection` and `TaskScoringSection` take `requestDraft`.
- What: the professor asks for tests or criteria, changes them, and accepts (they replace the current ones) or rejects. The draft is saved before the request (`api.md` #34 rule 1); a closed exam offers none.
- Added: 2026-12-24.

### The overview tab of a published exam
- Where: `ExamOverview.tsx` and `closing.tsx` in `apps/web/src/modules/exams/`.
- What: the first tab from publishing on: the join code, the closing time, the live list and the versions; after the exam the tasks in the grade. The CSV link is in the exam's header. `useExamSettings().saveClosingTime` saves the closing time and no other changed setting.
- Added: 2026-12-23.

### Task points, a new criterion and the closed state
- Where: `apps/web/src/modules/exams/criteria.ts` (`pointsOf`, `newCriterion`) and `apps/web/src/lib/examState.ts` (`isClosed`).
- What: One place for a task's points, for the criterion a new task starts with, and for "is the exam closed or released".
- Added: 2026-12-22.

### `getDraft(db: Db, examId: string): Promise<ExamContent | null>`
- Where: `apps/api/src/modules/exams/service.ts`, exported from the module's `index.ts`.
- What: the exam's draft, in every state, for `grading.trial`. Only for the professor's requests (CAP-5). `null` when the exam doesn't exist.
- Added: 2026-12-17, pull request #159.

### `formatExamDateTime(value: string, language: string): string`
- Where: `apps/web/src/modules/exams/dateTime.ts`.
- What: an exam's date and time for a person: Ljubljana time, 24-hour clock, no seconds. `15. 12. 2026 10:00` in Slovene, `15 December 2026 10:00` in English (lukaazman, #179). The professor's exam list, the student's home page and the publish dialog use it, so a date looks the same on each.
- Added: 2026-12-20.

### The exam editor's hooks: `useDraftSaving`, `useExamSettings`, `useLeaveGuard`
- Where: `apps/web/src/modules/exams/`; `ExamPage.tsx` only puts them together and `ExamEditor.tsx` draws the page.
- What: the draft and its saves (by hand, 2 seconds after the last change, before leaving), the settings form with its two saves (the form, and Close now), and everything that asks before the page is left. They live above the tabs, because the editor shows one tab at a time. Leaving waits for a running settings save and, if it fails, saves the tasks and stays. It also waits for a running Publish, New version (from its draft save on) or change of a published task, and stays with its error if that fails; a published task's changes run one at a time. Typing in the tasks during the save before leaving is saved too, and settings typed meanwhile are asked about. When the draft can't be saved, signing out asks once more and then goes on, so an expired session never keeps the professor on the page. The settings form and Close now never save at the same time. When `exams.status` reports a new state, the page loads the exam again. Close now sends the server's time (`exams.status` `serverTime`), and the closing-time check uses it, so a wrong computer clock changes neither.
- Added: 2026-12-20.

### The app runs in a data router, and the exam editor blocks leaving
- Where: `apps/web/src/App.tsx` (`createBrowserRouter`), `useBlocker` in `apps/web/src/modules/exams/useLeaveGuard.ts`.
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
