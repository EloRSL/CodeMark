# Role log: review, results, submissions and accounts (bjaksic84)

What the review, results, submissions and accounts code adds to the docs (the `accounts` module's entries up to 2026-12-09 are in `foundation.md`), and where it differs from them. Read it before you use anything from this module. Only bjaksic84 edits this file. Rules and format: `conventions.md` G20 and section 11.

## Added

### The review screen's routes
- Where: `apps/web/src/modules/review/ReviewPage.tsx` and `SubmissionReviewPage.tsx`, routed in `apps/web/src/App.tsx`. The professor's exam page links to the first one once the exam is closed.
- What: `/exams/:examId/review` is the queue with the filters and the Release button, and `/exams/:examId/review/:submissionId` is one submission. Both are children of `ReviewLayout`, which runs `HiddenTestCheck` at the top of both, so opening a submission doesn't stop the check. A link to the second one that passes `{ queue: string[] }` (the queue page's submission IDs) as its location state gets a Next button.
- Added: 2026-12-07, pull request #79.

### `review.release`: the `RELEASE_NOT_READY` counts
- Where: `apps/api/src/modules/review/release.ts`.
- What: every case of the error has the counts: a practice exam has no counted submissions, so both are 0, and an exam that isn't closed yet has the counts so far. The `results_released` notice goes out with `notifyOnceQuery`, so a second release at the same time adds none.
- Added: 2026-12-02, pull request #49.

### `review.queue` and `review.submission`: cursor, order and history names
- Where: `apps/api/src/modules/review/queue.ts`.
- What: a `cursor` that isn't base64url JSON of `{ t, e, s }` answers `400 BAD_REQUEST`, like a query that fails its schema (API-6). In the queue order, a student without an enrolment number comes first, as SQLite sorts null. A history row without an actor is `Tests` for the "runs" criterion and `AI` for the others.
- Added: 2026-12-02, pull request #49.

## Changed

### `api.md` #30 and #31: `409 CONFLICT` when a score changed meanwhile
- Docs: the errors of `review.confirm` and `review.confirmAll` list `409 CONFLICT` only for an exam that isn't closed or released, and #31 confirms every suggested record.
- Code: when a record changed between the endpoint's read and its write (a new suggestion, a confirm in another tab: any column a suggestion or a confirm writes), nothing is written and the answer is `409 CONFLICT` "The score changed while it was being confirmed; reload it". A release meanwhile isn't such a change; the record is then released.
- Why: otherwise the write undoes the other one, or confirms a suggestion the professor never saw. Rok asked for it in pull request #49.
- Added: 2026-12-06, pull request #49.

