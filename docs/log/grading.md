# Role log: AI grading

What the AI grading code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### Code that is too long for the AI
- Where: `gradeSubmissionJob` in `apps/api/src/modules/grading/job.ts`, `LIMITS.aiCodeBytes`.
- What: a submission whose code, as it stands in the prompt with its line numbers, is longer than 20,000 bytes is left for manual grading, with its points from the tests. Without a limit, a few long submissions could use up the day's Neurons for every exam. Trial grading has no such limit: it has its own part of the budget.
- Added: 2026-12-30.

### The quality test sends random criterion IDs and counts bad answers
- Where: `apps/api/src/modules/grading/quality/`.
- What: every grading gets new random UUIDs as criterion IDs, like a real exam; the report keeps the IDs of `scores.csv`. It prints how many first answers and how many retries failed the checks, and `rejected` in the report says why. Reports made before this are refused.
- Added: 2026-12-27.

### `AiStatusPanel`'s `onProgress`
- Where: `apps/web/src/modules/grading/AiStatusPanel.tsx`; the review screen uses it.
- What: called when the number of queued or failed gradings changed since the last answer, so the page can show the new suggestions; with `true` when no grading is left.
- Added: 2026-12-24.

### `TrialGrade({ examId, task })` (S10)
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; on the exam's preview, under each task with an "ai" criterion.
- What: sends sample code to `grading.trial` and shows the suggested points with their reasons; nothing is stored.
- Added: 2026-12-24.

### AI grading quality evaluation
- Where: `docs/ai-quality.md`, ADR-006 and `apps/api/src/modules/grading/quality/`.
- What: eight models evaluated, with an improved grading prompt, repeated runs of the two finalists and cost measurements on a longer submission. The quality runner evaluates all six bars, includes `AI_OTHER_NEURONS` in the shared daily budget check and records estimated timeout Neurons in `lost`. The `--long` mode measures cost without evaluating the quality bars. Neither finalist passes all six bars; the architect selected Gemma 4 26B on 2026-12-19 (#147).
- Added: 2026-12-19, pull request #165.

### Waiting for Workers AI availability
- Where: `apps/api/src/modules/grading/workersAi.ts`, `answer.ts`, `job.ts` and `LIMITS.aiUnavailableWaitMs`.
- What: Workers AI errors 3036 and 4006 are classified as `AiUnavailableError`. The grading job records the failed call and returns `wait` for one hour without spending a job attempt. Other errors retain the normal retry behaviour.
- Added: 2026-12-19, pull request #165.

### `grading.trial`: what the screen gets
- Where: `apps/api/src/modules/grading/trial.ts`.
- What: the suggestions come in the rubric's order, and `neuronsUsed` counts both calls when the first answer failed the checks. A call that the time limit stopped is recorded as `error` with the upper estimate of "A Workers AI call is stopped after 150 s" (a 100 KB trial about 960 Neurons). No call starts once the time is up, and a closed tab doesn't stop the recording (`waitUntil`). A trial answers `422` once today's trials and AI drafts together have used `LIMITS.aiDailyNeuronQuota` minus `LIMITS.aiDailyGradingBudget` (#158; `checkTrialDraftBudget` in `inRequest.ts`, which `grading.draft` uses too since #166). Parallel trials and drafts all read the same total before any is recorded, so together they can still go over either limit.
- Added: 2026-12-17, pull request #159.

### Workers AI binding
- Where: `apps/api/wrangler.toml`, `apps/api/vitest.config.ts`, `apps/api/package.json` and `e2e/playwright.config.ts`.
- What: Workers AI binding is available; local development and tests run without remote bindings or Cloudflare login. The provider remains `fake`.
- Added: 2026-12-17, pull request #146.

### The quality-test script
- Where: `apps/api/src/modules/grading/quality/cli.mjs`; `README.md` there says how to run it. For tzuntar.
- What: `tsx cli.mjs <fake or model> <report.json>` grades every sample, saves after each one, resumes from the report and prints the six bars of ADR-006. The report also holds the Neurons used on its UTC day (`neurons`, `day`), the usage of failed samples (`lost`) and a hash of `scores.csv` and the samples; a run the same day starts from those Neurons, and a report of other fixtures is refused. The printed cost per grading includes `lost`.
- Added: 2026-12-08, pull request #85.

### The Workers AI provider needs a binding named `AI`
- Where: `apps/api/src/modules/grading/workersAi.ts`.
- What: with `AI_PROVIDER=workers-ai` it throws without `env.AI`, or when `AI_MODEL` has no price in `MODEL_PRICES`.
- Added: 2026-12-08, pull request #84.

### A Workers AI call is stopped after 150 s
- Where: `apps/api/src/modules/grading/workersAi.ts`, `LIMITS.jobLockMs / 4`.
- What: the call is recorded as `error` and the job retries. Its usage is unknown, so it counts an upper estimate (`stoppedCallNeurons`): the UTF-8 bytes of the messages sent, the system message included, as input tokens, and the call's `max_tokens` (2,000, or more for a grading with many criteria: `gradingTokens`) as output tokens, at the model's price in `MODEL_PRICES`; its tokens stay 0. The trial's 15 s limit counts the same (#158). A call that failed for another reason counts 0. Parallel calls can still go over the daily limits, as each reads the total before the others are recorded.
- Added: 2026-12-09, pull request #84.

### `AiStatusPanel({ examId: string })`
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; for the review screen.
- What: the professor's view of `grading.aiStatus`: queued and failed grading jobs, today's Neurons and the finish time. It loads itself every `LIMITS.pollIntervalMs` and needs a `QueryClientProvider`.
- Added: 2026-12-08, pull request #86.

## Changed

### `internal-interfaces.md` section 3, the prompt, and `types.md`, `suggestScores`
- Docs: the prompt gives each criterion's ID, and `suggestScores` returns the model's raw text.
- Code: the prompt (`PROMPT_VERSION` 3) lists the criteria as plain text with the short IDs `c1`, `c2`, ..., also in the error of the retry, and shows `quotes` before `reason` and `text` before `line`. The Workers AI provider turns the short IDs back into the real ones in the text it returns (`restoreIds` in `prompt.ts`), so the request and the checked answer keep the UUIDs.
- Why: Gemma copied the JSON of a criterion into its answer and left out the points, or broke the JSON where it ends (#91, `docs/ai-quality.md`).
- Added: 2026-12-27.

### `internal-interfaces.md` section 3, the Workers AI call
- Docs: `{ messages, max_tokens }`, plus `response_format` for JSON-mode models.
- Code: the gpt-oss models also get `reasoning_effort: 'low'`, and Gemma 4 gets `chat_template_kwargs: { enable_thinking: false }`.
- Why: ADR-006 asks for reasoning as low as each model allows, and ADRs come first (`conventions.md` section 3).
- Added: 2026-12-08, pull request #84.

### `internal-interfaces.md` section 3, `gradeSubmissionJob` step 1
- Docs: return `done` when the submission is missing, isn't counted, or belongs to a practice exam.
- Code: also returns `done` when the submission already has score records, and `onFailed` then writes nothing.
- Why: the role file asks for no second AI call when the job runs again after a success; without this check every run calls the AI again.
- Added: 2026-12-01, pull request #45.
