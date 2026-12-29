# Gate 1 script

Part 1 is done when this script runs without help on the deployed platform with the real AI (M5). From M2 on, the same script runs in CI as `e2e/gate1.spec.ts` with the AI fake and the fake clock.

Rules:

- **GT-1.** The script uses the UI wherever the screen exists. Until a step's screen exists, that step calls the API instead and is marked `// stand-in` in the test. The pull request that gives the screen what the step needs replaces its stand-in.
- **GT-2.** Every response a student receives during the script is checked with `expectNoHiddenData` (SEC-1). On the deployment, the AI's reasons are left out: the AI never gets a hidden test, and a number in its text can match one by chance.
- **GT-3.** In CI, the clock is fake and starts at T0 = `2026-12-01T09:00:00.000Z`. Expected numbers below are for the AI fake. On the deployment, the AI is real, so the script checks shapes and rules instead of exact points (last section, "On the deployment (M5)").
- **GT-4.** A change that breaks this script is not merged (definition of done, `conventions.md` section 8). A step that fails on the deployment goes to butarca when the screen is wrong, and to the module's owner (`conventions.md` section 6) when the server is. Both come before any other work.

## Steps

| # | Step | How | Expected |
| --- | --- | --- | --- |
| 0 | Set up | fresh database with the demo seed; `test.clock` T0 | |
| 1 | Professor signs in | sign-in page, "Demo professor" (`auth.demo`) | `Me.role` is `professor`; the Demo banner shows |
| 2 | Create the exam | create form (`exams.create`): title "Gate exam" (no digit: hidden test `...0405` expects `1`, which GT-2 would find in the title), opens T0 + 10 min, closes T0 + 70 min, not practice | state `draft` |
| 3 | Write the task | editor (`exams.saveDraft`): "Sum of digits" exactly as in `demo-data.md`, with new IDs from the editor | saved |
| 4 | Publish | publish button (`exams.publish`) | version 1, state `scheduled`; note the join code |
| 5 | Students join | Ana, Bor, Cvetka sign in and join (`exams.join`) with 63240001, 63240002, 63240003 | each gets the `examId`; the page shows the title and the opening time |
| 6 | The exam opens | `test.clock` T0 + 11 min, then each page's next poll | state `open`; tasks and editor shown |
| 7 | Run public tests | each student pastes their code (`demo-data.md`) and clicks **Run public tests** | Ana 2 of 2, Bor 2 of 2, Cvetka 0 of 2 with `SyntaxError` in the output |
| 7a | Signing out stops a submission that waits to be sent again | a new browser with its clock fixed at T0 + 16 min: Ana signs in, writes `print(42)` and submits while every submission request fails; she signs out and Bor signs in in the same browser | after one request "Connection lost. Retrying submission..." shows; sign-out opens the sign-in page and Bor lands on his home page (#157); after the first retry delay (`LIMITS.submissionRetryDelaysMs[0]`) no second request was sent |
| 8 | Submit | **Submit for grading**, confirm (`submissions.create`) | a receipt each: `late: false`, `version: 1`, `sha256` equals `sha256Hex(code)`; "Submitted at 10:11" (Ljubljana time) |
| 8a | The task changes | the professor adds a sentence to the instructions and publishes a new version with a note (`exams.newVersion`) | version 2; on Ana's page the note, the new instructions and "This task changed. You can submit again." (Slovenian text); the code she has in the editor stays |
| 9 | Close now | settings, "Close now" (`exams.updateSettings`, `closesAt` = now) at T0 + 12 min | `closesAt` T0 + 12 min; state still `open` (grace) |
| 10 | The exam closes | `test.clock` T0 + 13 min + 1 s; `test.runJobs`; then Ana submits other code late | `examsClosed: 1`; state `closed`; the professor's status has an `exam_closed` notice; Ana's receipt: `late: true`, `version: 2`; the professor's list shows it waiting for a decision |
| 11 | Hidden-test check | the professor opens the review screen; `HiddenTestCheck` runs (`recheck.next`, `recheck.submit`) | 3 stored, 3 jobs queued, `notChecked` 0; Ana 3 of 3, Bor 2 of 3 (first failure `error`), Cvetka 0 of 3 |
| 12 | AI grading | `test.runJobs` | `jobsRun: 9`: each submission graded `LIMITS.gradingRounds` (3) times, first gradings first (S46); suggestions as in the table below, from round 1 |
| 13 | Review | Ana: **Accept all**. Bor: change "Uses a loop over the digits" from 1 to 2 with the comment "Correct loop; negative numbers are scored separately.", then **Accept all**. Cvetka: **Accept all**. | every record confirmed; Bor's history shows the change |
| 14 | Release | release button (`review.release`) | `releasedAt` set; each student's next poll has `results_released` |
| 15 | Students see results | results page (`review.myResults`) | the table below; the label "Suggested by AI, confirmed by your professor"; no suggestion, quote, hidden input or expected output in the response |
| 16 | CSV | `exams.gradesCsv` | 3 rows by enrolment number; totals 7, 5, 3; grades 10, 8, 5 |

## Expected suggestions with the AI fake (step 12)

| Student | Reads the input correctly (max 1) | Uses a loop over the digits (max 2) | Handles negative numbers (max 1) | Runs (max 3) | Total |
| --- | --- | --- | --- | --- | --- |
| Ana | 1 | 2 | 1 | 3 (all passed) | 7 |
| Bor | 0.5 | 1 | 0.5 | 2 (2 of 3 passed: 2/3 of 3) | 4 |
| Cvetka | 0.5 | 1 | 0.5 | 1 (none passed, fake sets `smallTypo`: 1/3 of 3) | 3 |

Each "ai" suggestion quotes line 1 (`n = int(input())`), the first non-empty line.

## Expected results (step 15), percent scale 50, 60, 70, 80, 90

| Student | Total | Max | Percent | Grade |
| --- | --- | --- | --- | --- |
| Ana | 7 | 7 | 100 | 10 |
| Bor | 5 (4 before the professor's change) | 7 | 71.43 (57.14 before) | 8 (6 before) |
| Cvetka | 3 | 7 | 42.86 | 5 |

## On the deployment (M5)

butarca writes the deployed mode and tries it once. EloRSL then does the Gate 1 run on 2026-12-30 with `GATE1_TARGET=deployed`, on the real clock and `AI_PROVIDER=workers-ai`:

- To start it, run `GATE1_TARGET=deployed pnpm e2e` from the repository root in bash, or `$env:GATE1_TARGET='deployed'; try { pnpm e2e } finally { Remove-Item Env:GATE1_TARGET }` in PowerShell (so that after Ctrl+C the next `pnpm e2e` in that window runs locally again). It runs only `e2e/gate1.spec.ts`, against `https://codemark.elorsl.workers.dev`, starts no local servers and prints the exam's ID. It takes 10 to 25 minutes, mostly waiting for the opening, the cron and the AI. Nobody merges meanwhile (`conventions.md` section 12).
- It records one video for each person (the professor and the three students) in `e2e/test-results/gate1-video/`, for the professor. The next run deletes them, so copy them out first.

- Step 0 is skipped. The script doesn't reset the deployed database. It needs only the four demo accounts, which are there; it makes its own exam and doesn't use the exams of the full demo seed.
- Every run leaves one more exam called "Gate exam" on the deployment. That is fine until the hand-in. A run works only with the exam it made (by its ID), never with one it finds by its title.
- Before the hand-in, on 2027-01-03, and after the rehearsal on 2027-01-04, a Cloudflare administrator makes a backup and runs the demo reset (`docs/demo-data.md`). It removes every "Gate exam" and the other exams of the demo professor with everything that belongs to them, so that the demo shows only the exams of the demo seed. Only a Cloudflare administrator runs it, after a backup, and never during a gate run; while a grading job of these exams runs, it changes nothing and says so.
- In step 2, the exam opens 2 minutes from now. Step 6 waits for the opening. Step 10 waits for the cron: up to 3 minutes after "Close now" (the 60-second grace period, up to one minute until the next cron run, and a minute more for a late trigger). Step 12 waits until `grading.aiStatus` shows `jobsQueued: 0` (up to 15 minutes).
- Step 6 doesn't set the students' browser clocks 5 minutes ahead; the browser keeps the computer's clock, and the countdown is checked against the server's clock.
- Step 7a is skipped. It fixes the browser's clock and makes the submission requests fail, which only a local run can do.
- In step 11 the server sandbox runs the hidden tests when it is on, and the professor's browser when it is off. The results must be the same, and the run prints who did it (`Hidden tests checked by: sandbox`). Read that line: when the sandbox doesn't answer, the browser takes over and the run still passes. Gate 2 needs one run of each.
- Step 12 checks shapes, not numbers: every "ai" record has a suggestion with points in range and a reason, or is left for manual grading because the AI's answer for that submission failed; "runs" points are Ana 3, Bor 2, and Cvetka 1 or 0. It fails when the AI suggested no "ai" criterion at all: that run had no AI.
- Step 13 gives 0 points, with a comment, to each criterion left for manual grading, then **Accept all** as in the table.
- Step 15 checks that each grade equals `grade()` of the confirmed points.
- Afterwards, check request and D1 usage in the Cloudflare dashboard (ADR-005).
