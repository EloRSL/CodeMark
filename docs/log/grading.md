# Role log: AI grading (lukaazman)

What the AI grading code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only lukaazman edits this file. Rules and format: `conventions.md` G20 and section 11.

## Added

### The Workers AI provider needs a binding named `AI`
- Where: `apps/api/src/modules/grading/workersAi.ts`; `wrangler.toml` has none yet.
- What: with `AI_PROVIDER=workers-ai` it throws without `env.AI`, or when `AI_MODEL` has no price in `MODEL_PRICES`.
- Added: 2026-12-08, pull request #84.

### A Workers AI call is stopped after 150 s
- Where: `apps/api/src/modules/grading/workersAi.ts`, `LIMITS.jobLockMs / 4`.
- What: the call is recorded as `error` and the job retries. Its Neurons are unknown, so it counts 0 toward the Neurons used today.
- Added: 2026-12-09, pull request #84.

### `AiStatusPanel({ examId: string })`
- Where: `apps/web/src/modules/grading/`, exported from its `index.ts`; for the review screen.
- What: the professor's view of `grading.aiStatus`: queued and failed grading jobs, today's Neurons and the finish time. It loads itself every `LIMITS.pollIntervalMs` and needs a `QueryClientProvider`.
- Added: 2026-12-08, pull request #86.

## Changed

### `internal-interfaces.md` section 3, the Workers AI call
- Docs: `{ messages, max_tokens: 2000 }`, plus `response_format` for JSON-mode models.
- Code: the gpt-oss models also get `reasoning_effort: 'low'`, and Gemma 4 gets `chat_template_kwargs: { enable_thinking: false }`.
- Why: ADR-006 asks for reasoning as low as each model allows, and ADRs come first (`conventions.md` section 3).
- Added: 2026-12-08, pull request #84.

### `internal-interfaces.md` section 3, `gradeSubmissionJob` step 1
- Docs: return `done` when the submission is missing, isn't counted, or belongs to a practice exam.
- Code: also returns `done` when the submission already has score records, and `onFailed` then writes nothing.
- Why: the role file asks for no second AI call when the job runs again after a success; without this check every run calls the AI again.
- Added: 2026-12-01, pull request #45.
