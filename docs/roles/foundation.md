# EloRSL: Foundation, reviews and planning

**Goal:** give the team a working base in week 1, keep the whole platform running, and review the team's work.

**Read first:** `conventions.md`, `glossary.md`, `architecture.md`, `data-model.md` (accounts, platform), `types.md`, `api.md` (#1 to #10, T1, T2), `internal-interfaces.md` (section 1; section 3 platform and accounts; section 4; section 5), ADR-001, ADR-005, `gate1.md`, `demo-data.md`.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Repository | root config, `pnpm-workspace.yaml`, the root `package.json` scripts listed in `conventions.md` section 7, `.gitignore` (with the AI agent lines from `conventions.md` section 10), `.github/` (CI, deploy, CODEOWNERS), `AGENTS.md`, `README.md` (structure and your sections) |
| Packages | `packages/contracts` (you keep it equal to `types.md` and `api.md`; only Rok changes those two docs) |
| API | `apps/api/src/http/`, `apps/api/src/db/`, `apps/api/src/app.ts`, `apps/api/src/scheduled.ts`, `apps/api/src/platform/clock.ts`, `apps/api/src/modules/platform/` |
| Web | `apps/web/src/lib/` (except `runner/` and `editor/`), `apps/web/src/i18n/` (you own the files; other roles add their own keys), the app shell, routing, the Demo banner |
| E2E | `e2e/` harness and `e2e/gate1.spec.ts` |
| Tables | `jobs`, `notices` |
| Endpoints | #10, T1, T2 |
| Services | the GitHub repository is Rok's (`EloRSL/CodeMark`); Rok and tzuntar are the two Cloudflare administrators (D23) |

## You provide

| What | To | By |
| --- | --- | --- |
| Repo, CI, deploy, module folders, CODEOWNERS, ESLint boundary rule | everyone | M1 |
| `packages/contracts` with every type and all 33 endpoints registered as `stub` | everyone | M1 |
| `implement`, `ApiError`, the access and Origin checks, the clock | everyone | M1 |
| Demo sign-in and the demo users | everyone | M1 |
| `enqueue`, `enqueueQuery`, `notify`, `notifyQuery`, `runDueJobs`, the cron, `test.clock`, `test.runJobs` | butarca, lukaazman, bjaksic84 | M1 |
| `api()`, `useMe`, `useExamStatus` | butarca, timursic2, lukaazman, bjaksic84 | M1 |
| An API test helper: a signed-in client per demo user, and `runCron(env)` | everyone | M1 |
| The Gate 1 script with stand-ins | everyone | M2 |

## You use

| What | From | Until it exists |
| --- | --- | --- |
| `getExam`, `stateOf` for the status endpoint | butarca | M1, delivered first |
| `closeDueExams` for the cron | butarca | call nothing for closing until M2 |
| `gradeSubmissionJob` for the job handlers | lukaazman | a stand-in handler that returns `wait` with `runAfter` an hour later, so each job stays queued until the real handler grades it (a wait spends no attempt) |
| The fake provider through `createAiProvider`, for CI and the Gate 1 script | lukaazman | M1 |
| `submissionExamId` and `scoreRecordExamId`, the scope resolvers you wire in `app.ts` | bjaksic84 | routes with those scopes fail with `500 INTERNAL` (`internal-interfaces.md` section 3) |
| Every role's screens for the Gate 1 script | everyone | API calls in the test instead of UI steps |

## Tasks in order

Project management (A0) runs alongside every task: the risk register, a short progress report at each milestone from M1 to M5, showing the A22 and A23 work to the course professor at M3, and the final report at M6.

Since 2026-12-09 you do no development tasks. You plan, write the docs, review big features (`conventions.md` section 12, step 4), and start the frontend with lukaazman and butarca; the frontend's tasks come in a later docs update. Tasks 13, 15 and 17, and the tests of task 14, moved to bjaksic84 and timursic2, and so did the `accounts` module, `packages/core/src/demo/` and `apps/api/seed/`.

### M1, by 2026-11-29

1. Monorepo with pnpm, TypeScript strict, ESLint, Prettier; `apps/web`, `apps/api`, `apps/runner`, `packages/contracts`, `packages/core`, `e2e`.
2. CI on every pull request: install, typecheck, lint, `format:check`, `check:i18n`, Vitest, build, Playwright.
3. `packages/contracts` exactly as `types.md`, the registry as `api.md`, every endpoint registered with `stub`; `endpoints.test.ts`.
4. D1 with Drizzle, `db:generate`, `db:reset`; the accounts and platform tables.
5. `implement`, the API-5 check order, `ApiError`, the clock middleware, `test.clock`. `sha256Hex` in `packages/core/src/hash.ts`.
6. Sessions (SEC-5), `auth.demo`, `auth.logout`, `me.get`, `me.update` (the API part only).
7. i18n with `sl.json`, `en.json`, the language switch (saves `locale` with `me.update`), `errors.<CODE>` for every code, `check:i18n`. Then the web part of task 6, so every text is written once: `api()`, `useMe`, the app shell, the sign-in page with demo buttons, `DemoBanner`.
8. Jobs, notices, `runDueJobs`, the cron, `pnpm cron`; `exams.status`; `useExamStatus`; `test.runJobs`, which calls nothing for closing exams until butarca delivers `closeDueExams`.
9. Deploy workflow: on every merge to `main`, apply the migrations and deploy the Worker (`codemark`) and the runner site (`codemark-runner`), with the variables taken from the repository variables (`architecture.md` section 5). Seed the demo data on the deployment once.
10. **Limits test** on the deployed Worker, because local runs don't enforce the 10 ms CPU limit. Measure saving and publishing a 512 KB exam (with butarca's endpoints), and a cron run with two stand-in jobs that each do 10 D1 queries and parse a full-size version. Report the CPU times to Rok. If one of them fails, Rok lowers `versionBytes` or `jobsPerCronRun` before anyone builds on those limits.

### M2, by 2026-12-06

11. `e2e/gate1.spec.ts` following `gate1.md`, with the AI fake and the fake clock, using API calls where a screen doesn't exist yet. It runs in CI from now on.
12. OAuth with Google and GitHub (`auth.start`, `auth.callback`), professor role from `PROFESSOR_EMAILS`.

### M3, by 2026-12-15 (Core)

13. Moved to bjaksic84 (`review.md` task 9): `members.update` (S2), the student home page at `/` and the members page. `exams.join` is done (pull request #58).
14. Once bjaksic84's access tests for every endpoint are in (`review.md` task 10), review the access rules and SEC-1 tests of all 33 endpoints (S4, G15).
15. Moved to timursic2 (`student-page.md` task 13): the full demo seed (S40).
16. Plan Part 2: review the six ADRs (ADR-R3), agree the faculty VM's size and access with the course professor (the sandbox can't start without it), decide who builds which Part 2 item, and write Part 2's scope items, role files and Gate 2 check (`scope.md`, M6).

### M4, by 2026-12-18

17. Moved to bjaksic84 (`review.md` task 14): `exams.classList` and its upload form (S3).
18. README: setup, demo accounts, a walk-through of one exam, the three Part 1 statements (S41), and the database export to run after every release (`wrangler d1 export codemark-db --remote`). The export is kept in a private folder that only Rok and tzuntar, the two Cloudflare administrators, can open (D23). Collect each role's section of the README.

### M5, by 2026-12-23

19. Run the Gate 1 script on the deployment with `AI_PROVIDER=workers-ai`, and record the run for the course professor. Afterwards, check the request and D1 usage in the Cloudflare dashboard. An exam with 300 students is about 36,000 requests in two hours, and the total must stay under the 100,000 requests a day, at no cost.

### M6, by 2027-01-12 (Part 2)

20. Your Part 2 tasks from task 16. Then Gate 2 and the hand-in (A34): the full test run, the final docs and guides, the presentation and demo with the team, and the final report.

## Tests you write

- Origin check: a missing and a wrong `Origin` on every method that changes data.
- `runDueJobs`: claim race (two runs, one job), retry delays, a budget wait spends no attempt, failure after 5 attempts calls `onFailed`, an expired lock returns the job to the queue, dedupe.
- `exams.status`: notice visibility for the professor and for a student, `since` handling, `latestNoticeId`.
- `check:i18n` fails on a missing key.

## MUST NOT

- Write another module's business logic, or write to another module's tables.
- Make the test endpoints reachable when `APP_ENV` isn't `test`.
- Commit a secret, `.dev.vars`, or the Cloudflare account email.
- Add a dependency outside `architecture.md` section 2 without Rok's approval.

## Done when

Everyone can sign in with the demo accounts on the deployment, the other modules can queue jobs and send notices, the Gate 1 script runs in CI, the limits test result is reported to Rok, and the Gate 1 script passes on the deployment with the real AI.
