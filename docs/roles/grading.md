# lukaazman: AI grading

**Goal:** useful, honest score suggestions from a free AI, behind an interface with a fake for tests.

**Read first:** `conventions.md`, `glossary.md`, `data-model.md` (`ai_requests`, `score_records`, `hidden_results`), `types.md` (`ai.ts`, `api/grading.ts`, `api/review.ts`, `api/submissions.ts`), `api.md` (#25, #26, #27), `internal-interfaces.md` (section 2 `grading.ts`; section 3 grading, and the jobs part of platform), `flows.md` (section 7), ADR-006, ADR-003, ADR-005, ADR-004.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Core | `packages/core/src/grading.ts` and its tests |
| API | `apps/api/src/modules/grading/` (providers, prompt, job, endpoints); `recheck.submit` (#25) in `apps/api/src/modules/submissions/`. bjaksic84 owns that module and its tables, so bjaksic84 or butarca approves your pull requests there (G18) |
| Web | `apps/web/src/modules/grading/`: AI status panel, trial grading result view |
| Docs | `docs/ai-quality.md` (the quality test results) |
| Tables | `ai_requests` |
| Endpoints | #25, #26, #27 |

## You provide

| What | To | By |
| --- | --- | --- |
| The fake provider and `createAiProvider` | EloRSL (CI, Gate 1) | M1 |
| `runsPoints`, `buildCheckSummary`, `numberLines`, `checkGradingAnswer` | you | M1 |
| `gradeSubmissionJob` (with `onFailed`) | EloRSL (cron wiring) | M2 |
| `recheck.submit` (results plus grading jobs in one batch) | timursic2 (`HiddenTestCheck`), tzuntar (the CPU measurement) | M2 |
| `grading.trial` | butarca (preview) | M4 |
| `grading.aiStatus` and the panel | bjaksic84 (review screen) | M3 |

## You use

| What | From | Until it exists |
| --- | --- | --- |
| `review.suggest` | bjaksic84 | the M1 stub from bjaksic84 |
| `getSubmission`, `isCounted`, `getCheckResult` | bjaksic84 | demo data rows from the seed |
| `getFinalVersion`, `getExam` | butarca | M1 |
| `JobHandlerDef`, the cron, `enqueueQuery` | EloRSL | M1 |
| `testPassed` | timursic2 | M1 |
| Rater B's scores for the quality test | bjaksic84 | M3; agree the reference scores with bjaksic84 |
| The quality-test runs against Workers AI | tzuntar | M3; you never call Workers AI yourself |

## Tasks in order

### M1, by 2026-11-29

1. The fake provider, exactly as in `internal-interfaces.md` section 3 (grading).
2. `grading.ts` with table tests; test `checkGradingAnswer` against bad JSON, fenced JSON, missing and extra criteria, out-of-range points and points that aren't a multiple of 0.5, and wrong quotes.
3. Start the quality test: 20 to 30 samples (good, buggy, not compiling, a few with comments that try to instruct the grader) with reference scores from two team members (you and bjaksic84), in `apps/api/src/modules/grading/quality/`.

### M2, by 2026-12-06

4. `ai_requests` table; `gradeSubmissionJob` with the fake, writing through `review.suggest`; `onFailed`.
5. `recheck.submit` (S23): the server compares the outputs, and the results and the grading jobs are written in one batch. Once it is deployed, tzuntar measures its CPU time (M3).

### M3, by 2026-12-15 (Core)

6. The Workers AI provider and the prompt (all rules in `internal-interfaces.md` section 3, grading), `PROMPT_VERSION`, `MODEL_PRICES`, `JSON_MODE_MODELS`.
7. The budget wait at 9,000 Neurons; retries come from the platform (S30).
8. The quality-test script (ADR-006), tested with the fake, with instructions for running it in `quality/README.md`. tzuntar runs it against Workers AI. From tzuntar's output, write `docs/ai-quality.md` with the results for each of the five quality bars and the real tokens per grading, and recommend a value for `AI_MODEL` to Rok.
9. `grading.aiStatus` and the panel.

### M4, by 2026-12-18

10. `grading.trial` (S10).
11. With bjaksic84: test that an accepted late submission is graded before and after the release.

## Tests you write

- `gradeSubmissionJob`: runs twice with the same payload without double records, and without double AI calls after a success; skips a submission that isn't counted; waits when over budget; retries once on a bad answer; manual grading after two bad answers; "runs" points when all tests pass, when some pass, and when none pass, with and without `smallTypo`.
- The `GradingRequest` built for a seeded submission contains no name, email, enrolment number, user ID, test input or expected output (strict schema plus a string search).
- Gate 1 expected values with the fake (`gate1.md`).
- `recheck.submit`: a wrong version or wrong test IDs give `BAD_REQUEST`; resubmitting a stored result stores nothing and queues nothing; a result for a submission that is no longer counted is skipped.

## MUST NOT

- Put anything personal, any test input or any expected output in a `GradingRequest` (SEC-10).
- Call Workers AI in CI or local work.
- Write `score_records` yourself. Write them only through `review.suggest`.
- Let the AI change or fix student code.
- Store a check result against any version except the final version.

## Done when

Every counted submission in the demo exam gets checked suggestions, the quality test results are in `docs/ai-quality.md`, and CI runs on the fake.
