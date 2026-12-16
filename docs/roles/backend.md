# Backend: timursic2 and bjaksic84

**Goal:** finish the server side of Part 1, pass Gate 1, and build Part 2's server side: the sandbox, the AI drafts and repeated grading.

Since 2026-12-16 you build everything on the server that isn't done yet, split about evenly. timursic2 takes what needs the Cloudflare account, but EloRSL and tzuntar have access too and can take any of it over (`conventions.md` section 4). The screens are the frontend team's (`roles/frontend.md`): you deliver the endpoint, they build the page. You approve each other's pull requests, and the author runs the reviews, fixes what they find and merges (`review.md` sections 1 to 3).

**Read first:** `conventions.md`, `glossary.md`, `review.md`, `architecture.md` (sections 4 to 7), `data-model.md`, the `api.md` rows and `types.md` shapes of your task, `internal-interfaces.md` (sections 1 to 4, and 6 for the runner), `flows.md`, every ADR, and the role log of every module your task touches.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

You may both change all of it. The owner of a module answers its questions, gets its issues and keeps its role log right.

| Owner | What |
| --- | --- |
| bjaksic84 | the modules `accounts`, `exams`, `grading` and `review` in `apps/api/src/modules/`; `lifecycle.ts`, `grade.ts`, `studentView.ts` and `grading.ts` in `packages/core/src/` |
| timursic2 | the modules `platform` and `submissions`; the rest of `apps/api/src/` (`http/`, `db/`, `platform/`, `app.ts`, `scheduled.ts`); `apps/runner/`, `apps/sandbox/` (from S44 on) and `apps/web/src/lib/runner/`; `checkSubmission.ts` and `runHiddenTestCheck.ts` in `apps/web/src/modules/submissions/`; the rest of `packages/core/src/` with the demo data, and `apps/api/seed/`; `docs/ai-quality.md` |

You write the contracts your tasks need, before the code, and Rok approves them (`conventions.md` section 2). He also approves `schema.ts`, migrations, new modules, the endpoint registry, `hiddenData.ts`, dependencies, config files and the test helpers in `apps/api/test/` (`.github/CODEOWNERS`).

## Tasks of timursic2, in order

### By 2026-12-18 (M4)

1. The quality test against Workers AI (ADR-006, issue #128): once per candidate model, on UTC days with no grading on the deployment. Then write `docs/ai-quality.md`: the five quality bars and the real tokens per grading for each model, and the `AI_MODEL` you recommend to Rok. Start it on the first day, because a run stops at the day's budget and continues on the next. The report may take until 2026-12-21, never longer: task 4 waits for it.
2. While its runs wait: measure the CPU time of `recheck.submit` with a full batch (`LIMITS.recheckBatchSize` submissions, `LIMITS.hiddenTestsPerTask` hidden tests each, outputs near `LIMITS.storedOutputBytes`) and of `gradeSubmissionJob` on the deployed Worker, as in the limits test (`architecture.md` section 4). Tell Rok when one goes over 10 ms.
3. `grading.trial` (S10, `api.md` #26), and the submission retry that outlives a sign-out (issue #122).

### By 2026-12-23 (M5)

4. The switch to Workers AI (issue #91): the `AI` binding, with `remoteBindings: false` in `apps/api/vitest.config.ts`, so the tests, CI and `pnpm dev` still need no Cloudflare login. The binding goes in first, by 2026-12-18 at the latest, because only a deploy shows whether the deploy token needs another permission. If that deploy fails, the old version stays live and Rok corrects the token; Rok sets `AI_PROVIDER` and `AI_MODEL` when the quality test has picked a model, by 2026-12-22, so that it is live for the Gate 1 run on 2026-12-23.
5. The full demo seed on the deployment (issue #123), with a backup of the database first. It comes after the switch, so that the real AI grades the seeded submissions. Within two hours, move the Demo exam's closing time to after the hand-in, because it closes two hours after the seed and can't be opened again.
6. The sandbox program (S44) in a new workspace, `apps/sandbox/`. It implements the `Runner` contract that already exists (`types.md`, ADR-004), which doesn't change: code, inputs and a time limit in, one `RunResult` per input out. How it gets its work from the API is task 7, so don't build a server that listens for requests: the sandbox opens no port (SEC-14). First propose its container tool and its language to Rok in a `question` issue, because both go in the stack table (G16). It follows every rule of SEC-14 and passes the shared cases and the runner site's tests (`e2e/runner.spec.ts`: standard input, time limit, crash, exit codes, no network, nothing left for the next request, non-English output) on your computer, then on the sandbox's server, which butarca gives you access to.

### By 2026-12-30 (M6)

7. The sandbox runs the hidden-test check (S44). Its contract says which endpoints give the sandbox its work and take the outputs, how the sandbox proves who it is, and when the professor's browser takes over. Open that contract by 2026-12-22, so Rok can approve it before the break. The results of the demo exam are the same as with the browser runner. With the sandbox turned off, the professor's browser runs the check. The same pull request corrects the privacy page (`apps/web/public/privacy.html`): it says that everything runs on Cloudflare and nobody else gets the code. If this isn't in `main` by 2026-12-30, the sandbox leaves the hand-in (`scope.md`); tell Rok as soon as you see it coming.

### Also by 2026-12-30 (M6), if the sandbox is done

8. A later deadline for one student (S51), then re-check requests (S52).

## Tasks of bjaksic84, in order

### By 2026-12-18 (M4)

1. `submissions.lateDecision` (S18, `api.md` #23). It is the last part of a Core item, and task 4 and S31's screen need it. Remove it from `NOT_BUILT` in `access.test.ts`, like `exams.classList` in the next task.
2. `exams.classList` (S3, `api.md` #8).
3. The Gate 1 script on the deployment (`gate1.md`, "On the deployment"): `GATE1_TARGET=deployed` runs `e2e/gate1.spec.ts` against the deployed app, on the real clock and the real AI, with the waits and the checks that section names. Nothing in `e2e/` supports it yet, and Gate 1 needs it on 2026-12-21. Turn step 16 (the CSV) on as well. On 2026-12-21, run it once on the deployment, still with the AI fake, so that the real run on 2026-12-23 has no surprises.
4. A test that an accepted late submission is checked and graded, before and after the release (ADR-002).

### By 2026-12-23 (M5)

5. The AI drafts of a rubric and tests (S45), behind the `AiProvider` interface, with a fake for local work and CI. An answer that breaks the task's schema is never shown as a draft. Open its contract by 2026-12-20.
6. Repeated grading with its warning (S46). Its contract says where the suggestions are kept, how often each submission is graded, and when two suggestions disagree; open it by 2026-12-20 too. The suggestions of one submission never spend more than the daily budget allows (ADR6-5), a confirmed score never changes (ADR-003), and the AI fake can be told to disagree, so CI tests the warning. If it won't be in `main` by 2026-12-23, tell Rok before the break, and he decides who finishes it.

### By 2026-12-30 (M6), if S46 is done

7. S47, S48, S49 and S50, in that order.

## Both

- A fix that Gate 1 or Gate 2 needs comes before every task above.
- Review each other's pull requests before your own tasks, within one working day at the latest. From 28 to 30 December bjaksic84 has less time: nothing timursic2 does then waits for bjaksic84, and Rok approves timursic2's pull requests on those days.
- Whoever finishes early takes the next open Part 2 item of the other one, after telling them.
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
