# Role log: AI grading

What the AI grading code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### Code that is too long for the AI
- Where: `gradeSubmissionJob` in `apps/api/src/modules/grading/job.ts`, `LIMITS.aiCodeBytes`.
- What: a submission whose code, as it stands in the prompt with its line numbers, is longer than 20,000 bytes is left for manual grading, with its points from the tests. Without a limit, a few long submissions could use up the day's Neurons for every exam. Trial grading has no such limit: it has its own part of the budget.
- Added: 2026-12-30.

### `AiStatusPanel`'s `onProgress`
- Where: `apps/web/src/modules/grading/AiStatusPanel.tsx`; the review screen uses it.
- What: called when the number of queued or failed gradings changed since the last answer, so the page can show the new suggestions; with `true` when no grading is left.
- Added: 2026-12-24.

### `TrialGrade({ examId, task })` (S10)
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; on the exam's preview, under each task with an "ai" criterion.
- What: sends sample code to `grading.trial` and shows the suggested points with their reasons; nothing is stored.
- Added: 2026-12-24.

### `AiStatusPanel({ examId: string })`
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; for the review screen.
- What: the professor's view of `grading.aiStatus`: queued and failed grading jobs, today's Neurons and the finish time. It loads itself every `LIMITS.pollIntervalMs` and needs a `QueryClientProvider`.
- Added: 2026-12-08, pull request #86.

## Changed

Nothing at the moment.
