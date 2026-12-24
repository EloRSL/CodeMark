# Backend: timursic2 and bjaksic84

**Goal:** finish the server side of Part 1, pass Gate 1, and build Part 2's server side: the sandbox, the AI drafts and repeated grading.

Since 2026-12-16 you build everything on the server that isn't done yet, split about evenly. timursic2 takes what needs the Cloudflare account, but EloRSL and tzuntar have access too and can take any of it over (`conventions.md` section 4). The screens are the frontend team's (`roles/frontend.md`): you deliver the endpoint, they build the page. What a screen or a new frontend feature of the design needs beyond your tasks, lukaazman builds in the screen's pull request, and butarca reviews and merges it; one of you only checks that it breaks nothing of yours (`review.md` section 6). butarca takes the Gate 1 script for the deployment and `grading.trial` over from you. You approve each other's pull requests, and the author runs the reviews, fixes what they find and merges (`review.md` sections 1 to 3).

**Read before your first task, and later only what a task needs:** `conventions.md`, `glossary.md`, `review.md`, `architecture.md` (sections 4 to 7), `data-model.md`, the `api.md` rows and `types.md` shapes of your task, `internal-interfaces.md` (sections 1 to 4, and 6 for the runner), `flows.md`, every ADR, and the role log of every module your task touches.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

You may both change all of it. The owner of a module answers its questions, gets its issues and keeps its role log right.

| Owner | What |
| --- | --- |
| bjaksic84 | the modules `accounts`, `exams`, `grading` and `review` in `apps/api/src/modules/`; `lifecycle.ts`, `grade.ts`, `studentView.ts` and `grading.ts` in `packages/core/src/` |
| timursic2 | the modules `platform` and `submissions`; the rest of `apps/api/src/` (`http/`, `db/`, `platform/`, `app.ts`, `scheduled.ts`); `apps/runner/`, `apps/sandbox/` (from S44 on) and `apps/web/src/lib/runner/`; `checkSubmission.ts` and `runHiddenTestCheck.ts` in `apps/web/src/modules/submissions/`; the rest of `packages/core/src/` with the demo data, and `apps/api/seed/`; `docs/ai-quality.md` |

You write the contracts your tasks need, before the code, and Rok approves them (`conventions.md` section 2). He also approves `schema.ts`, migrations, new modules, the endpoint registry, `hiddenData.ts`, dependencies, config files and the test helpers in `apps/api/test/` (`.github/CODEOWNERS`).

The dates are targets that keep the order ("Who finishes what by when" in `scope.md`). Do the tasks from the top down. When one takes longer, the rest moves, and you tell Rok.

## Tasks of timursic2, in order

### By 2026-12-20

1. The `AI` binding (issue #91), with `remoteBindings: false` in `apps/api/vitest.config.ts`, so the tests, CI and `pnpm dev` still need no Cloudflare login. It comes first, because only a deploy shows whether the deploy token needs another permission. If that deploy fails, the old version stays live and Rok corrects the token. `AI_PROVIDER` stays `fake` for now.
2. The submission retry that outlives a sign-out, and a time limit for Google and GitHub sign-in (issue #122). If the time limit doesn't fit, it can follow by 2026-12-30.

### By 2026-12-23

3. The quality test against Workers AI (ADR-006, issue #91): once per candidate model. A run stops at the day's budget and continues on the next UTC day, so start it early and let it run next to your other work. Then write `docs/ai-quality.md`: the six quality bars and the real tokens per grading for each model, and the `AI_MODEL` you recommend to Rok. He then switches the deployment to Workers AI.
4. Measure the CPU time of `recheck.submit` with a full batch (`LIMITS.recheckBatchSize` submissions, `LIMITS.hiddenTestsPerTask` hidden tests each, outputs near `LIMITS.storedOutputBytes`) and of `gradeSubmissionJob` on the deployed Worker, as in the limits test (`architecture.md` section 4). Tell Rok when one goes over 10 ms.

### By 2026-12-26

5. The sandbox program (S44) in a new workspace, `apps/sandbox/`. It implements the `Runner` contract that already exists (`types.md`, ADR-004), which doesn't change: code, inputs and a time limit in, one `RunResult` per input out. bjaksic84 builds the API side, which gives it its work (bjaksic84's task 5), so don't build a server that listens for requests: the sandbox opens no port (SEC-14). First propose its container tool and its language to Rok in a `question` issue, because both go in the stack table (G16). It follows every rule of SEC-14 and passes the shared cases and the runner site's tests (`e2e/runner.spec.ts`: standard input, time limit, crash, exit codes, no network, nothing left for the next request, non-English output) on your computer, then on the sandbox's server, which butarca gives you access to.

### By 2026-12-30

6. The sandbox runs the hidden-test check (S44): connect the program to bjaksic84's API side and put the sandbox's secret in the Worker's Cloudflare secrets and on the server. The results of the demo exam are the same as with the browser runner. With the sandbox turned off, the professor's browser runs the check. The same pull request corrects the privacy page (`apps/web/privacy.html`): it says that everything runs on Cloudflare and nobody else gets the code. This has to be finished before the hand-in, so tell Rok as soon as you see it slip, and he finds you help.
7. The full demo seed on the deployment (issue #91), after the switch to Workers AI, with a backup of the database first and with the reset of issue #183, so that it can be loaded again. Check that the Demo exam closes after the hand-in, because a closed exam can't be opened again.

## Tasks of bjaksic84, in order

### By 2026-12-20

1. `submissions.lateDecision` (S18, `api.md` #23), with issue #132. It is the last part of a Core item, and S31's screen needs it. Remove it from `NOT_BUILT` in `access.test.ts`, like `exams.classList` in the next task.

### By 2026-12-23

2. `exams.classList` (S3, `api.md` #8).
3. A test that an accepted late submission is checked and graded, before and after the release (ADR-002).

### By 2026-12-26

4. The AI drafts of a rubric and tests (S45), behind the `AiProvider` interface, with a fake for local work and CI. An answer that breaks the task's schema is never shown as a draft. Open its contract by 2026-12-23.
5. The API side of the sandbox (S44). Its contract says which endpoints give the sandbox its work and take the outputs, how the sandbox proves who it is (SEC-14), and when the professor's browser takes over. Agree it with timursic2, who builds the program, and open it by 2026-12-23: it doesn't have to wait for the program, because the `Runner` contract already says what goes in and what comes out. `recheck.next` and `recheck.submit` already do the same for the browser, so reuse their code. You need no access to the sandbox's server: tests play the sandbox. What isn't in `main` by 2026-12-26 goes to timursic2, because you have little time after that.

### By 2027-01-03

6. Repeated grading with its warning (S46). Open its contract by 2026-12-23 too, and start before 2026-12-27, so that someone can go on with it while you have little time. It says where the suggestions are kept, how often each submission is graded, and when two suggestions disagree. The suggestions of one submission never spend more than the daily budget allows (ADR6-5), a confirmed score never changes (ADR-003), and the AI fake can be told to disagree, so CI tests the warning. On 2026-12-26, tell Rok how far it is; he decides whether timursic2 or butarca goes on with it.

## Both

- A fix that Gate 1 or Gate 2 needs comes before every task above.
- Review each other's pull requests before your own tasks, within one working day at the latest. From 27 to 30 December bjaksic84 has little time: nothing timursic2 does then waits for bjaksic84, and Rok approves timursic2's pull requests on those days.
- Whoever finishes early takes the next open task of the other one, after telling them. S47 to S52 come after S44, S45 and S46, or while those wait for someone.
- butarca helps with single server tasks while no screen is waiting (`roles/frontend.md`). You review that work like each other's (`review.md` section 2).
- A server bug the frontend team reports is yours, and so is a frontend pull request that changes your files (`review.md` section 6).
- When you run out of tasks: the tests the nightly Mutation run finds missing on the server (`conventions.md` section 7), then the open server issues. Ask Rok before you start anything that isn't in `scope.md`.

## Tests you write

- Every endpoint: the normal case, every error in its `api.md` row, and the access cases (G15); `expectNoHiddenData` on everything a student can receive (SEC-1); `expectRowsGrowth` on every endpoint that reads an exam (CAP-8).
- S3: numbers that aren't 8 digits, duplicates, an empty list, more than `LIMITS.classListMax`, and joining with the list on and off.
- S10: the day's whole budget used, an exam that isn't yours, and no name, test input or expected output in the `GradingRequest` (SEC-10).
- S44: each rule of SEC-14 has a test that tries to break it: a program that opens a connection, reads another program's files, forks without end, fills the disk or the memory, or runs past the time limit.
- S45 and S46: an answer that isn't JSON, misses a field or goes over a limit; a student's or professor's text that tries to instruct the AI; a job that runs twice with the same payload (G11).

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

Every endpoint in `api.md` works, Gate 1 has passed on the deployment, and the server side of every Core item of Part 2 is in `main` with its tests.
