# Backend: timursic2 and bjaksic84

**Goal:** the server side of both parts works in every exam, up to Gate 2 and the presentation.

You build and fix everything on the server. timursic2 takes what needs the Cloudflare account, but EloRSL and tzuntar have access too and can take any of it over (`conventions.md` section 4). The screens are the frontend team's (`roles/frontend.md`): you deliver the endpoint, they build the page. What a screen or a new frontend feature of the design needs beyond your tasks, lukaazman builds in the screen's pull request, and butarca reviews and merges it; one of you only checks that it breaks nothing of yours (`review.md` section 6). You approve each other's pull requests, and the author runs the reviews, fixes what they find and merges (`review.md` sections 1 to 3).

**Read before your first task, and later only what a task needs:** `conventions.md`, `glossary.md`, `review.md`, `architecture.md` (sections 4 to 7), `data-model.md`, the `api.md` rows and `types.md` shapes of your task, `internal-interfaces.md` (sections 1 to 4, and 6 for the runner), `flows.md`, every ADR, and the role log of every module your task touches.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

You may both change all of it. The owner of a module answers its questions, gets its issues and keeps its role log right.

| Owner | What |
| --- | --- |
| bjaksic84 | the modules `accounts`, `exams`, `grading` and `review` in `apps/api/src/modules/`; `lifecycle.ts`, `grade.ts`, `studentView.ts` and `grading.ts` in `packages/core/src/` |
| timursic2 | the modules `platform` and `submissions`; the rest of `apps/api/src/` (`http/`, `db/`, `platform/`, `app.ts`, `scheduled.ts`); `apps/runner/`, `apps/sandbox/` and `apps/web/src/lib/runner/`; `checkSubmission.ts` and `runHiddenTestCheck.ts` in `apps/web/src/modules/submissions/`; the rest of `packages/core/src/` with the demo data, and `apps/api/seed/`; `docs/ai-quality.md` |

You write the contracts your tasks need, before the code, and Rok approves them (`conventions.md` section 2). He also approves `schema.ts`, migrations, new modules, the endpoint registry, `hiddenData.ts`, dependencies, config files and the test helpers in `apps/api/test/` (`.github/CODEOWNERS`).

## Tasks of timursic2

1. The demo reset on the live site (`runbook.md` section 6, issue #183): on 2027-01-03, and again after the rehearsal on 2027-01-04.
2. For Gate 2 on 2027-01-04, one exam with the sandbox on and one with it off (`runbook.md` section 3). Agree the times with Rok.
3. Keep the sandbox running until the presentation is over, and look at its log after the team test and after Gate 2.
4. The part of the presentation about how the server side is built, and about the AI grading with its tests.

## Tasks of bjaksic84

1. The fixes on the server that the team test and Gate 2 need.
2. The answers to technical questions after the presentation.

## Both

- A fix that the team test or Gate 2 needs comes before every other task.
- Review each other's pull requests before your own tasks, within one working day at the latest.
- butarca helps with single server tasks while no screen is waiting (`roles/frontend.md`). You review that work like each other's (`review.md` section 2).
- A server bug the frontend team reports is yours, and so is a frontend pull request that changes your files (`review.md` section 6).
- When you run out of tasks: the tests the nightly Mutation run finds missing on the server (`conventions.md` section 7), then the open server issues. Ask Rok before you start anything that isn't in `scope.md`.

## Tests you write

- Every endpoint: the normal case, every error in its `api.md` row, and the access cases (G15); `expectNoHiddenData` on everything a student can receive (SEC-1); `expectRowsGrowth` on every endpoint that reads an exam (CAP-8).
- Whatever calls the AI: an answer that isn't JSON, misses a field or goes over a limit; a student's or professor's text that tries to instruct the AI; no name, test input or expected output in the request (SEC-10); the day's whole budget used.
- Every job: a run twice with the same payload (G11).
- The sandbox: each rule of SEC-14 has a test that tries to break it, such as a program that opens a connection, reads another program's files, forks without end, fills the disk or the memory, or runs past the time limit.

## MUST NOT

- Write another module's tables (G3), or `score_records` other than through `review.suggest`.
- Let anything but `review.confirm` and `review.confirmAll` change confirmed points, or store a grade or an exam state anywhere (ADR-002, ADR-003).
- Read `draft` or `snapshot` in a request a student makes (CAP-5), or change a row of `exam_versions` after inserting it.
- Let `closesAt` change once the exam is Closed or Released, let a practice exam close, or store a check result against any version but the final one.
- Return anything but the receipt from `submissions.create`.
- Put a name, an enrolment number, a user ID, a test input or an expected output in a `GradingRequest` (SEC-10), or send an expected output to the runner or the sandbox (SEC-2).
- Call Workers AI in CI or local work. The only exception is the quality-test runs (ADR-006).
- Load Pyodide from a CDN, relax the runner site's CSP (SEC-7), or use `"*"` as a `postMessage` target (SEC-6).
- Make the test endpoints reachable when `APP_ENV` isn't `test`.
- Commit a secret, `.dev.vars`, the Cloudflare account's email, or anything about the sandbox's server (SEC-14).

## Done when

Every endpoint in `api.md` works, Gate 2 has passed on the deployment with the sandbox on and off, and nothing on the server breaks an exam.
