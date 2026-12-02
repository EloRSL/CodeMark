# Role log: review and results (bjaksic84)

What the review and results code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only bjaksic84 edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `review.release`: the `RELEASE_NOT_READY` counts
- Where: `apps/api/src/modules/review/release.ts`.
- What: `notChecked` and `notConfirmed` count counted submissions, without tasks removed without bonus. A submission without a check result has no confirmed scores either, so it counts in both. Every case of the error has them; a practice exam has no counted submissions, so both are 0. The `results_released` notice goes out with `notifyOnceQuery`, so a second release at the same time adds none.
- Added: 2026-12-02, pull request #49.

### `review.queue` and `review.submission`: cursor, order and history names
- Where: `apps/api/src/modules/review/queue.ts`.
- What: a `cursor` that isn't base64url JSON of `{ t, e, s }` answers `400 BAD_REQUEST`, like a query that fails its schema (API-6). In the queue order, a student without an enrolment number comes first, as SQLite sorts null. A history row without an actor is `Tests` for the note `tests`, `AI` for `ai`, and by the criterion's kind when there was no suggestion. A submission whose task isn't in the final version answers `404 NOT_FOUND`, because there is no `task` to return.
- Added: 2026-12-02, pull request #49.

## Changed

### `api.md` #32 rule 1: the stored `releasedAt`
- Docs: return the stored `releasedAt`. G3 lets review read the `exams` table only in a join, and `getExam` returns no `releasedAt`.
- Code: `release.ts` reads `exams.released_at` on its own, for rule 1 and for the answer after a release.
- Why: no function of the exams module returns it. Asked Rok in pull request #49 whether `getExam` should.
- Added: 2026-12-02, pull request #49.

### `api.md` #32 rule 3 and `data-model.md` `score_history`: no history rows on release
- Docs: `data-model.md` asks for a history row for every change of a score record; `api.md` #32 rule 3 lists the release batch without them.
- Code: the release sets `released_at` and writes no history rows, as `api.md` says (`conventions.md` section 3). Points and state don't change, so a row would hold nothing new.
- Added: 2026-12-02, pull request #49.
