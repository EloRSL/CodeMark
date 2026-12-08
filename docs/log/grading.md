# Role log: AI grading (lukaazman)

What the AI grading code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only lukaazman edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `AiStatusPanel({ examId: string })`
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; for the review screen.
- What: the professor's view of `grading.aiStatus`: queued and failed grading jobs, today's Neurons and the finish time. It loads itself every `LIMITS.pollIntervalMs` and needs a `QueryClientProvider`.
- Added: 2026-12-08, pull request #86.

## Changed

### `internal-interfaces.md` section 3, `gradeSubmissionJob` step 1
- Docs: return `done` when the submission is missing, isn't counted, or belongs to a practice exam.
- Code: also returns `done` when the submission already has score records, and `onFailed` then writes nothing.
- Why: the role file asks for no second AI call when the job runs again after a success; without this check every run calls the AI again.
- Added: 2026-12-01, pull request #45.
