# Role log: review and results (bjaksic84)

What the review and results code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only bjaksic84 edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `review.release`: the `RELEASE_NOT_READY` counts
- Where: `apps/api/src/modules/review/release.ts`.
- What: every case of the error has the counts: a practice exam has no counted submissions, so both are 0, and an exam that isn't closed yet has the counts so far. The `results_released` notice goes out with `notifyOnceQuery`, so a second release at the same time adds none.
- Added: 2026-12-02, pull request #49.

### `review.queue` and `review.submission`: cursor, order and history names
- Where: `apps/api/src/modules/review/queue.ts`.
- What: a `cursor` that isn't base64url JSON of `{ t, e, s }` answers `400 BAD_REQUEST`, like a query that fails its schema (API-6). In the queue order, a student without an enrolment number comes first, as SQLite sorts null. A history row without an actor is `Tests` for the "runs" criterion and `AI` for the others.
- Added: 2026-12-02, pull request #49.

## Changed

### ADR3-2 and `api.md` #31: writes that land during `review.confirm` or `review.confirmAll`
- Docs: a new suggestion on a confirmed record sets `new_suggestion` (ADR3-2), and "Accept all" leaves records already confirmed unchanged (#31).
- Code: the confirm writes from what it read just before, so a write that lands in between is lost: a new suggestion loses its `new_suggestion` mark, and a confirm in another tab is overwritten by "Accept all". Marked `shortcut:` in `confirm.ts`.
- Why: each needs two writes to one record at the same moment. Rok agreed to the first in pull request #49; asked him about the second there.
- Added: 2026-12-03, pull request #49.
