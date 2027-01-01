# Flows

The exam lifecycle and every main flow, as numbered steps. Names in `code` are endpoints (`api.md`), functions and components (`internal-interfaces.md`), or fields and columns (`types.md`, `data-model.md`).

## 1. Exam lifecycle (ADR-002)

Stored on the exam: `phase` (`draft`, `published`, `released`), `opens_at`, `closes_at`, `closed_at`, `practice`. The state is computed by `stateOf` (`internal-interfaces.md` section 2).

| From | To | Caused by | Side effects |
| --- | --- | --- | --- |
| (none) | Draft | `exams.create` | the professor becomes a member |
| Draft | Scheduled | `exams.publish` | version 1 and its student view are stored |
| Scheduled | Open | the clock reaches `opens_at` | none |
| Open | Closed | the clock reaches `closes_at + 60 s`; the cron then sets `closed_at` once | `exam_closed` notice to the professor |
| Closed | Released | `review.release`, only when ready | `results_released` notice to all students |

There are no other moves. An exam never goes back to Draft, a Closed exam never reopens, and a Released exam never goes back. A practice exam goes Draft, Scheduled, Open and stays Open.

What each state allows:

| State | Students | Professor |
| --- | --- | --- |
| Draft | can't join; the exam isn't visible | edit the draft and settings, publish, trial grading, AI drafts |
| Scheduled | join; see the title and the opening time | edit the draft and settings, make a new version (no notice), change opening and closing times |
| Open | write, run public tests, submit (on time until `closes_at + 60 s`) | new version (with `task_changed` notice), change the closing time, watch submissions |
| Closed | submit (stored as late), see receipts | hidden-test check, late decisions, review and confirm, task and criterion adjustments, settings except times, CSV, release |
| Released | see results | everything Closed allows except release and settings; changes to released scores notify the student |

## 2. Professor creates and publishes an exam

1. The professor signs in (`auth.start`, `auth.callback`, or `auth.demo`).
2. `exams.create` with the title, the times and `practice`.
3. The editor loads the exam with `exams.get` and saves the whole content document with `exams.saveDraft` (debounced, at most once every 2 seconds while typing, and on leaving the page).
4. Optional: the preview renders `buildStudentView(draft)` and tries `grading.trial` with sample code (S10).
5. `exams.updateSettings` for scale, thresholds and autocomplete.
6. `exams.publish`. The state is Scheduled, or Open if `opens_at` has passed.
7. The professor gives students the join code shown by `exams.get`.

## 3. Student joins and takes the exam

1. The student signs in. If `Me.enrolmentNo` is null, the join form asks for it.
2. `exams.join` with the join code and the enrolment number. An error shows its translation `errors.<CODE>`. For `ENROLMENT_TAKEN` and `ENROLMENT_NOT_LISTED`, that text tells the student to ask the professor, and the form shows the number again so the student can correct it.
3. The exam page loads `exams.get` and `submissions.mine`, and starts `useExamStatus`.
4. In Scheduled, the page shows the title and the opening time, and the next poll after `opensAt` reloads `exams.get`.
5. In Open, the page shows each task's instructions, tips and rubric next to `CodeEditor` with the starter code, or the autosaved code from `localStorage` key `exam:{examId}:task:{taskId}:{userId}`. The keys are removed once the student finishes the exam (S53).
6. **Run public tests**: one runner request with the task's public inputs; each result is compared in the browser with `testPassed`. The page states that these results don't decide the grade.
7. **Submit for grading**: a confirmation dialog, then a new `retryKey` (`crypto.randomUUID()`), then `submissions.create`. On a network error (`NetworkError` from `api()`), resend with the **same** `retryKey` up to `LIMITS.submissionMaxRetries` (3) times, waiting `LIMITS.submissionRetryDelaysMs` before each resend, with a retry message on screen meanwhile. When the receipt arrives, show "Submitted at HH:MM" from the receipt's `arrivedAt` (Europe/Ljubljana time) with the submission ID and SHA-256.
8. The page shows an "unsubmitted changes" warning while the editor's code differs from the code of the latest receipt for that task (it compares the SHA-256 of the editor's code with the receipt's).
9. The countdown uses `closesAt` and `serverOffsetMs`. When it reaches zero, the page shows "Time is up" and the Submit dialog warns that work may be marked late. Submitting stays possible (S18).
10. **Finish the exam** (S53): the button is shown only while the exam is open, and never in a practice exam. The overview lists every task without a receipt and every task whose editor code differs from its latest receipt (step 8), and says that finishing is final. The button waits while a submission is being sent. When the exam closes while the overview is on screen, the page closes the overview and says that time is up. Confirming calls `exams.finish`. From then on the page shows `finishedAt` and the receipts and offers no Submit, also after a reload (`ExamForStudent.finishedAt`) and when a task changes (section 4); `submissions.create` would answer `409 EXAM_CLOSED`.

## 4. Task change during the exam (S24)

1. The professor edits the draft and calls `exams.newVersion` with a note.
2. The server stores version n+1 and adds a `task_changed` notice `{ version, note }` for all students.
3. Within 60 seconds, each student's poll returns the notice. The page reloads `exams.get` and shows a banner with the note. For each task the student already submitted, it shows "This task changed. You can submit again."
4. The editor keeps the student's code. New submissions send the new `version`.

## 5. Closing time change (S9, D26)

1. The professor calls `exams.updateSettings` with `closesAt` while the state is Draft, Scheduled or Open. A time in the past is stored as now.
2. Each student's next poll returns the new `closesAt`, and the countdown follows. No notice is sent.
3. For the demo: setting `closesAt` to now makes the exam Closed 60 seconds later, and the next cron run sends `exam_closed`.

## 6. Submitting (S18 to S20, S25)

1. `submissions.create` checks the `retryKey` first, then the state, whether the student has finished the exam (S53), the version, the task and the count.
2. It computes the SHA-256, takes `arrivedAt = now`, sets `late` with `isOnTime`, stores the row, and returns the receipt. Nothing else happens on submit.
3. Late submissions (state Closed) are stored with `late_decision = pending` and appear in the professor's `submissions.list` as `lateWaiting`.

## 7. After the deadline: check, grade, review, release

1. **Close.** The first cron run at or after `closes_at + 60 s` runs `closeDueExams`, which sets `closed_at` once and then sends `exam_closed` to the professor.
2. **Hidden-test check.** The professor opens the review screen, and `HiddenTestCheck` starts on its own. `recheck.next` gives up to 10 counted submissions, with hidden inputs only. Each submission runs in the runner (one runner request per submission, in a fresh interpreter). If a submission's code makes the runner stop answering (it can kill the runner's process), `HiddenTestCheck` runs that submission again one input at a time, and the input that stops the runner again gets the crash result, so one submission can't block the check (`internal-interfaces.md` section 5). `recheck.submit` sends the outputs. With the server sandbox on (S44), the cron's close puts the exam on `sandbox_queue`, and the sandbox checks it the same way through `sandbox.next` and `sandbox.submit`. Until the time limits of the sandbox's last batch plus `LIMITS.sandboxSeenMs` have passed, `recheck.next` tells `HiddenTestCheck` to wait instead of running the tests. When the sandbox is off or stops answering, or doesn't send back an exam's batch `LIMITS.sandboxTries` times, the professor's browser checks as above.
3. **Compare and queue.** `recheck.submit` compares each output with the expected output using `testPassed`. In one batch, it stores the `hidden_results` rows and one `grade.submission` job per submission.
4. **Resume.** If the tab closes, the next visit continues: `recheck.next` returns only submissions without a check result.
5. **Grade.** Each cron run claims one job (`LIMITS.jobsPerCronRun`), and `LIMITS.cronRunsPerMinute` runs start each minute, so four submissions are graded a minute. `gradeSubmissionJob` builds the `GradingRequest` (no test inputs, no expected outputs, no personal data), checks the answer, computes the "runs" points, and calls `review.suggest` once. When the task has "ai" criteria, it also stores this grading as round 1 and queues `grade.repeat` for round 2. Each repeat grades again, stores its round and queues the next, up to `LIMITS.gradingRounds` (S46). Repeats never change a score record, they wait behind every first grading, and they stop for the day at `LIMITS.aiDailyRepeatBudget`, so a later exam's first gradings find `LIMITS.aiDailyGradingBudget` minus `LIMITS.aiDailyRepeatBudget` (2,500). Runs that start together each read today's Neurons before any of them records its call, so a day can end a few gradings over a budget; the 1,000 Neurons above `LIMITS.aiDailyGradingBudget` cover that.
6. **Wait.** When today's grading budget is used up, the job waits until 00:05 UTC the next day without spending an attempt. Workers AI errors 3036 and 4006 make the job wait for one hour, also without spending an attempt. For other AI call failures, the job retries after 1, 5, 15 and 60 minutes. After 5 failed job attempts, `onFailed` leaves the "ai" criteria without a suggestion for manual grading.
7. **Review.** `review.queue` lists counted submissions with filters. `review.submission` shows the code with the quoted lines highlighted, the suggestions, the check results, the history, and the points of each grading round, with how many of the rounds are in and a warning on each "ai" criterion whose rounds disagree (S46). Scores are saved without a button per criterion: changing a criterion's points or comment confirms it (`review.confirm`) when the professor leaves it, and the button under the submission confirms every other suggestion (`review.confirmAll`), then goes to the next item of the queue page it came from (`review.queue`). It stays at a criterion that has no points yet. Leaving the page with points that weren't stored asks first. Only a confirmed score with a new suggestion has a button of its own, which keeps the current points.
8. **Release.** `review.release` succeeds only when every counted submission is checked and fully confirmed. It sets the phase to `released`, marks the confirmed records released, and sends all students a `results_released` notice.
9. **Results.** Each student's next poll gets `results_released`, and the results page loads `review.myResults`.
10. **After release.** The professor exports `exams.gradesCsv`. Then a Cloudflare administrator exports the database (D23).

## 8. Late work (S18, S31)

1. A student submits while the state is Closed. The receipt shows `late: true`; the Submit dialog warned about this before sending (section 3, step 9).
2. The professor sees it in `submissions.list` under `lateWaiting` and calls `submissions.lateDecision`.
3. The student gets a `late_decision` notice.
4. **Accepted**, and the submission is now the counted one: it has no check result, so it appears in the next `recheck.next` batch, and the exam goes back on `sandbox_queue` for the server sandbox (S44). When the professor next opens the review screen, `HiddenTestCheck` checks it, and its grading job is queued.
5. If the exam is already Released: when the professor confirms the accepted submission's scores, `review.confirm` sets `released_at` and sends the student a `grade_changed` notice. Until then, `review.myResults` shows null points for that task.
6. **Rejected**: nothing else happens. The earlier counted submission, if any, stays counted.

## 9. Task or criterion removal after the exam (S26, S27, S50)

1. In Closed or Released, the professor calls `exams.adjustTask` with `removed` and `keepAsBonus`.
2. `grade()` leaves the task out of `max`, and adds its confirmed points to `total` only with `keepAsBonus`.
3. A task removed without bonus doesn't need confirmed scores for release.
4. If the exam is Released, all students get a `grade_changed { taskId }` notice.
5. `exams.adjustCriterion` does the same for one criterion of a task: its maximum leaves `max`, its confirmed points stay only with `keepAsBonus`, and without bonus it needs no confirmed score for release (S50).

## 10. Practice exam (S11, D25)

1. The professor creates it with `practice: true` and `closesAt: null`, and publishes it.
2. From `opens_at` on, it stays Open forever. The page shows no countdown.
3. Submissions are stored, never late, never counted, never checked, never graded. `review.release` refuses it.
