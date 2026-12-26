# ADR-003: Score lifecycle and grade calculation

**Status:** Accepted · **Owner:** bjaksic84 · **Affects:** everyone

## Decision

The review module owns one score record per criterion per counted submission (`score_records`). A record's state is `suggested`, then `confirmed`. The record is released when `released_at` is set. Grades are calculated by the pure function `grade()` in `packages/core/src/grade.ts` whenever they are shown, and are never stored.

| State | Set by | Meaning |
| --- | --- | --- |
| suggested | `review.suggest`, called only by the grading job | a proposal: points, reason, quotes, source `ai` or `tests`; or no suggestion (grade manually). Students never see it. |
| confirmed | `review.confirm`, `review.confirmAll` | the professor kept or changed the points. Grades use only these. |
| released | `review.release`, or `review.confirm` after the release | students see the confirmed points, the reason and the comment |

## Rules

- **ADR3-1.** Every change of a record adds a `score_history` row in the same batch: old and new points, old and new state, who made the change (null for AI or tests), when, and a note.
- **ADR3-2.** A new suggestion never changes a confirmed record's `points` or `state`. It replaces only the suggestion columns and sets `new_suggestion`.
- **ADR3-3.** `suggest` takes all suggestions of one submission in one call and writes them in one `db.batch()`, so a grading job uses at most 10 D1 queries.
- **ADR3-4.** A record holds one suggestion in its own columns: that of the first grading. Repeated grading (S46) keeps every grading's points in `grading_rounds`, a table of the grading module, and never changes a record.
- **ADR3-5.** The "runs" criterion's points come only from `runsPoints` (`internal-interfaces.md` section 2): all points when every hidden test passes, 2/3 when at least one passes, 1/3 when none passes and the AI says `smallTypo`, otherwise 0. The result is rounded down to a multiple of 0.5. An empty program passes no test and earns 0, because the grading job ignores `smallTypo` when the code is empty after trimming.
- **ADR3-6.** Changing a released score sends that student `grade_changed` (ADR-005).
- **ADR3-7.** `grade(input)` reads nothing and stores nothing. The results page, the review screen and the CSV export all call it.

## Do not build

- A table per stage (suggestions, confirmed scores, released grades) owned by different people (rejected: the copies drift apart, and the history is spread over three places).
- Stored grades updated on every change (rejected: one missed update after a task removal gives a wrong grade).

## Consequences

- The score history and Part 2's measure of "how often the professor keeps the AI's points" both come from one table.
- Grading and review can't change the suggestion shape without Rok changing `types.md`.
- The class statistics (S54) are computed from these records. Part 3 may add a stored summary later, filled from them.

## Action items

| Item | Who | By |
| --- | --- | --- |
| `score_records`, `score_history`, `suggest` with the batch rule | bjaksic84 | M1 (stub), M2 (real) |
| Write suggestions only through `suggest`; use a stand-in until it exists | lukaazman | M2 |
| `grade()` with table-driven tests: both scales, removed task with and without bonus, cap at 10 | butarca | M2 |
| `getCheckResult` for the "runs" criterion | bjaksic84 | M2 |
| Test: a late AI suggestion never overwrites a confirmed score | bjaksic84 | M3 |
