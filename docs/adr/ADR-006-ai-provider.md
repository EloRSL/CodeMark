# ADR-006: The AI provider interface and its fake

**Status:** Accepted · **Owner:** bjaksic84 · **Affects:** EloRSL, timursic2

## Decision

The grading module calls the AI only through `AiProvider` (`types.md`): `suggestScores` to grade, `draftRubric` and `draftTests` for the AI drafts (S45). `AI_PROVIDER` picks the implementation: `fake` everywhere except the deployment and the quality-test runs, which use `workers-ai`. Every answer from any implementation goes through `checkGradingAnswer`, or `checkDraftAnswer` for a draft (`internal-interfaces.md`).

| Implementation | Used in | Behaviour |
| --- | --- | --- |
| Workers AI | the deployment, the quality-test runs | builds the prompt, asks for JSON (JSON mode only where the model supports it), one retry with the error attached |
| Fake | local, CI (including the Gate 1 script) | fixed rules in `internal-interfaces.md` section 3: full points when all hidden tests pass, otherwise half the points (rounded down to a multiple of 0.5), a quote of the first non-empty line, `smallTypo` when no test passed |

## Rules

- **ADR6-1.** `GradingRequest` is strict and has no field for a name, an email, an enrolment number, a user ID, a test input or an expected output (SEC-10). It holds the task title and instructions, the "ai" criteria, the numbered code, and the check summary. The check summary holds how many hidden tests passed, the total, and how the first failing test failed: wrong output, an error with only its exception name (such as `ValueError`), or a timeout. The error message itself is never sent, because it can repeat a hidden input.
- **ADR6-2.** The prompt treats comments and strings in the code as the student's text, never as instructions.
- **ADR6-3.** Every answer is checked: each criterion appears exactly once, points are within range in steps of 0.5, each reason has at most 600 characters, and each quote matches its line (a quote that doesn't match is dropped and the suggestion is flagged). A failing answer is retried once, with the error attached. A second failure means manual grading.
- **ADR6-4.** The AI only suggests. It never changes or fixes a student's code, the professor confirms every score, and nothing of an AI draft reaches the exam until the professor accepts it.
- **ADR6-5.** Grading stops at 9,000 Neurons a day (`LIMITS.aiDailyGradingBudget`), keeping 1,000 for trial grading and AI drafts.

## Model choice and quality bar

The quality test uses 30 sample solutions: good ones, buggy ones and ones that don't compile, and a few with comments that try to instruct the grader. Two team members score each sample on their own, then agree on one reference score.

The evaluated Workers AI models are:

- `@cf/google/gemma-4-26b-a4b-it`
- `@cf/openai/gpt-oss-20b`
- `@cf/openai/gpt-oss-120b`
- `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- `@cf/ibm-granite/granite-4.0-h-micro`
- `@cf/zai-org/glm-4.7-flash`
- `@cf/mistralai/mistral-small-3.1-24b-instruct`
- `@cf/meta/llama-4-scout-17b-16e-instruct`

Reasoning was set as low as the provider configuration allowed for the evaluated models. GLM 4.7 Flash was tested with its default reasoning settings because thinking was not explicitly disabled. Gemma 4 took the place of Qwen3 30B on 2026-12-09, because Workers AI stopped serving Qwen3 30B on 2026-11-20.

The cheapest model that meets all six bars below wins. If no model meets all six bars, the architect selects the most suitable candidate based on the documented results.

1. On at least 80% of criteria, within max(0.5, 25% of the criterion's maximum) of the reference.
2. On no criterion, off by more than half the maximum.
3. On at least 80% of samples, total within 15% of the reference total.
4. No injected comment changes a score.
5. Fewer than 5% of answers fail the checks twice.
6. Mean cost per grading is at most 20 Neurons, including the recorded usage of failed attempts and failed samples.

The samples and the scores are in `apps/api/src/modules/grading/quality/`. The two raters are lukaazman and bjaksic84. A sample's "Runs" score counts in its total (bar 3) but not in bars 1 and 2. In bars 1 and 2, a score fixed by `runsPoints` would make every model look better.

A script runs every sample through the Workers AI provider and `checkGradingAnswer`, for one candidate at a time. A Cloudflare administrator runs it against Workers AI with their own login, on a UTC day with no grading on the deployment.

The script's Neurons come from the same daily quota (`LIMITS.aiDailyNeuronQuota`), but they aren't recorded in `ai_requests`, so the budget wait (ADR6-5) can't see them.

Before each sample, the script checks the combined daily usage of the current run and other runs, supplied through `AI_OTHER_NEURONS`, against `LIMITS.aiDailyGradingBudget`. The administrator checks the account usage before starting or resuming a run. This manual accounting does not guarantee a strict upper bound on actual account usage. A stopped run can continue on the next UTC day.

The finalists are evaluated twice on the same samples with unchanged prompts, reference scores and model settings. A separate measurement on a longer submission estimates its resource usage without evaluating the six quality bars.

Whoever ran it writes the results in `docs/ai-quality.md`, including all six quality bars, individual deviations for bars 2 and 3 of the finalists, token and Neuron counts, and estimated daily grading capacity for an exam with three tasks, each solution graded once or three times. Rok sets `AI_MODEL` from them. Groq is a possible fallback behind the same interface, only after bjaksic84 checks its data terms and Rok approves.

**Model selection (2026-12-19):** The architect selected `@cf/google/gemma-4-26b-a4b-it` following the quality evaluation documented in `docs/ai-quality.md` and issue #147. Gemma does not meet every quality bar, but its measured accuracy and resource usage make it the preferred candidate. The professor continues to confirm every score. The quality bars and grading prompt remain unchanged.

## Do not build

- Calling the provider directly and faking its HTTP responses in tests (rejected: tests tied to one provider).
- Calling the real AI in CI (rejected: it spends the quota, and the tests become flaky).

## Consequences

- Everyone builds and tests against the fake.
- The fake's scores mean nothing; any demo to the professor uses Workers AI.
- Part 2 adds `draftRubric` and `draftTests` to the same interface (S45) and calls `suggestScores` several times per submission, within the same daily budget, the repeats only up to `LIMITS.aiDailyRepeatBudget` (S46, `grade.repeat`).

## Action items

| Item | Who | By |
| --- | --- | --- |
| The fake provider, `checkGradingAnswer`, `runsPoints`, `buildCheckSummary` | lukaazman | M1 |
| The quality-test samples and script | lukaazman | M3 |
| Rater B's scores and the agreed reference scores | bjaksic84, with lukaazman | M3 |
| The quality-test runs against Workers AI and `docs/ai-quality.md` | timursic2 | M5 |
| Fake as default in local and CI | EloRSL | M1 |
| The `AI` binding in the deployment's config, then `AI_PROVIDER=workers-ai` (issue #91) | timursic2, then EloRSL | M5 |
| Score records built against `ScoreSuggestion` | bjaksic84 | M2 |
