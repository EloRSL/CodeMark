# Role log: submissions

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### `SubmissionLists` and `SubmissionCounts` (S31)
- Where: `apps/web/src/modules/submissions/SubmissionLists.tsx`.
- What: the live list from `submissions.list`, with who finished and the late submissions to accept or reject through `submissions.lateDecision`. Polled every `LIMITS.pollIntervalMs` until the exam closes (`closed`); after that it loads with the page and when the tab is shown again, because each read grows with the exam (CAP-8).
- Added: 2026-12-23.

## Changed

### Decided late submissions don't stay on the professor's list
- Docs: the design (A2, S31) lists accepted and rejected late submissions with who decided.
- Code: the list shows the waiting ones, and a decision made on the page stays there until the tab or the page is left; no name of who decided.
- Why: `submissions.list` returns only the waiting late submissions (`api.md` #22).
- Added: 2026-12-23.
