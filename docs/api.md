# API

All 39 endpoints, plus 2 test-only endpoints. Types are in `types.md`. The endpoint registry in `packages/contracts/src/endpoints.ts` holds the same information, and the Worker registers its routes from it.

## Conventions

- **API-1.** Every path starts with `/api`. Registry paths omit `/api` and use Hono parameters (`/exams/:examId`).
- **API-2.** Requests and responses are JSON (`Content-Type: application/json`), except `auth.start` and `auth.callback` (redirects) and `exams.gradesCsv` (CSV).
- **API-3.** Every success is `200` with the response type named below. No other success codes, except the `302` redirects of #1 and #2.
- **API-4.** Errors are `ApiErrorBody` with the status from `types.md` (G10).
- **API-5.** The Worker checks every request in this order, before the handler runs:
  1. POST, PUT, PATCH, DELETE: the `Origin` header equals `APP_ORIGIN`, or `403 FORBIDDEN_ORIGIN` (SEC-4). Access `sandbox` skips this step: no browser sends those requests.
  2. Access `signed-in`, `professor` or `student`: a valid, unexpired session, or `401 UNAUTHENTICATED`. Access `sandbox` reads no session: while `SANDBOX_SECRET` isn't set, `404 NOT_FOUND`; otherwise the `Authorization` header is `Bearer ` and `SANDBOX_SECRET`, compared in constant time, or `401 UNAUTHENTICATED` (SEC-14).
  3. Scope `exam`, `submission` or `scoreRecord`: the exam, submission or score record exists and the caller is a member of its exam, or `404 NOT_FOUND`. A `submission` or `scoreRecord` resolves to its exam first.
  4. Access `professor` or `student`: the caller's role matches, or `403 FORBIDDEN`. The role checked is the caller's role in the exam when the endpoint's scope isn't `none`, and the user's role otherwise.
  5. Query and body pass their schemas, or `400 BAD_REQUEST` with the zod issues in `details`. Path parameters have no schemas: they are strings, and a wrong or unknown ID ends in `404 NOT_FOUND` from the scope check or the handler.
- **API-6.** These errors can come from any endpoint and are not repeated below: `FORBIDDEN_ORIGIN`, `UNAUTHENTICATED`, `NOT_FOUND` from scope checks, `FORBIDDEN` from role checks, `BAD_REQUEST` from schemas, `INTERNAL`. Each entry lists only its other errors.
- **API-7.** "State" means `stateOf(exam, now)`. Handlers MUST NOT compare times themselves (G4).
- **API-8.** A handler that writes more than one row puts all writes in one `db.batch()` (G11).
- **API-9.** No response to a student contains a hidden test's input or expected output (SEC-1).

Index:

| # | Key | Method and path | Access | Module | Owner |
| --- | --- | --- | --- | --- | --- |
| 1 | `auth.start` | GET `/api/auth/{provider}/start` | public | accounts | bjaksic84 |
| 2 | `auth.callback` | GET `/api/auth/{provider}/callback` | public | accounts | bjaksic84 |
| 3 | `auth.demo` | POST `/api/auth/demo` | public | accounts | bjaksic84 |
| 4 | `auth.logout` | POST `/api/auth/logout` | signed-in | accounts | bjaksic84 |
| 5 | `me.get` | GET `/api/me` | signed-in | accounts | bjaksic84 |
| 6 | `me.update` | PATCH `/api/me` | signed-in | accounts | bjaksic84 |
| 7 | `exams.join` | POST `/api/exams/join` | student | accounts | bjaksic84 |
| 8 | `exams.classList` | PUT `/api/exams/{examId}/class-list` | professor, exam | accounts | bjaksic84 |
| 9 | `members.update` | PATCH `/api/exams/{examId}/members/{userId}` | professor, exam | accounts | bjaksic84 |
| 10 | `exams.status` | GET `/api/exams/{examId}/status` | signed-in, exam | platform | timursic2 |
| 11 | `exams.create` | POST `/api/exams` | professor | exams | bjaksic84 |
| 12 | `exams.list` | GET `/api/exams` | signed-in | exams | bjaksic84 |
| 13 | `exams.get` | GET `/api/exams/{examId}` | signed-in, exam | exams | bjaksic84 |
| 14 | `exams.saveDraft` | PUT `/api/exams/{examId}/draft` | professor, exam | exams | bjaksic84 |
| 15 | `exams.updateSettings` | PATCH `/api/exams/{examId}/settings` | professor, exam | exams | bjaksic84 |
| 16 | `exams.publish` | POST `/api/exams/{examId}/publish` | professor, exam | exams | bjaksic84 |
| 17 | `exams.newVersion` | POST `/api/exams/{examId}/versions` | professor, exam | exams | bjaksic84 |
| 18 | `exams.adjustTask` | PUT `/api/exams/{examId}/tasks/{taskId}/adjustment` | professor, exam | exams | bjaksic84 |
| 19 | `exams.gradesCsv` | GET `/api/exams/{examId}/grades.csv` | professor, exam | exams | bjaksic84 |
| 20 | `submissions.create` | POST `/api/exams/{examId}/tasks/{taskId}/submissions` | student, exam | submissions | timursic2 |
| 21 | `submissions.mine` | GET `/api/exams/{examId}/my-submissions` | student, exam | submissions | timursic2 |
| 22 | `submissions.list` | GET `/api/exams/{examId}/submissions` | professor, exam | submissions | timursic2 |
| 23 | `submissions.lateDecision` | POST `/api/submissions/{submissionId}/late-decision` | professor, submission | submissions | bjaksic84 |
| 24 | `recheck.next` | GET `/api/exams/{examId}/recheck` | professor, exam | submissions | timursic2 |
| 25 | `recheck.submit` | POST `/api/exams/{examId}/recheck` | professor, exam | submissions | timursic2 |
| 26 | `grading.trial` | POST `/api/exams/{examId}/tasks/{taskId}/trial-grade` | professor, exam | grading | butarca |
| 27 | `grading.aiStatus` | GET `/api/exams/{examId}/ai-status` | professor, exam | grading | bjaksic84 |
| 28 | `review.queue` | GET `/api/exams/{examId}/review` | professor, exam | review | bjaksic84 |
| 29 | `review.submission` | GET `/api/submissions/{submissionId}/review` | professor, submission | review | bjaksic84 |
| 30 | `review.confirm` | POST `/api/score-records/{scoreRecordId}/confirm` | professor, scoreRecord | review | bjaksic84 |
| 31 | `review.confirmAll` | POST `/api/submissions/{submissionId}/confirm-all` | professor, submission | review | bjaksic84 |
| 32 | `review.release` | POST `/api/exams/{examId}/release` | professor, exam | review | bjaksic84 |
| 33 | `review.myResults` | GET `/api/exams/{examId}/my-results` | student, exam | review | bjaksic84 |
| 34 | `grading.draft` | POST `/api/exams/{examId}/tasks/{taskId}/ai-draft` | professor, exam | grading | bjaksic84 |
| 35 | `exams.finish` | POST `/api/exams/{examId}/finish` | student, exam | accounts | butarca |
| 36 | `sandbox.next` | GET `/api/sandbox/recheck` | sandbox | submissions | bjaksic84 |
| 37 | `sandbox.submit` | POST `/api/sandbox/recheck` | sandbox | submissions | bjaksic84 |
| 38 | `review.statistics` | GET `/api/exams/{examId}/statistics` | professor, exam | review | bjaksic84 |
| 39 | `exams.adjustCriterion` | PUT `/api/exams/{examId}/tasks/{taskId}/criteria/{criterionId}/adjustment` | professor, exam | exams | bjaksic84 |
| T1 | `test.clock` | POST `/api/test/clock` | test only | platform | timursic2 |
| T2 | `test.runJobs` | POST `/api/test/run-jobs` | test only | platform | timursic2 |

---

## accounts (bjaksic84; #35 butarca)

### 1. `auth.start`: GET `/api/auth/{provider}/start`

- **Params:** `provider`: `OAuthProvider`. **Query:** `AuthStartQuery`.
- **Response:** `302` to the provider's sign-in page.
- **Errors:** an unknown provider gives `404 NOT_FOUND`.
- **Rules:**
  1. Create the OAuth state and, for Google, a PKCE code verifier with `arctic`.
  2. Set the cookie `__Host-oauth` (SEC-5, Max-Age 600) holding `{ state, codeVerifier, returnTo }` as JSON. `returnTo` is the parsed query value: `safeReturnTo` (`types.md`, `api/accounts.ts`) has already turned a missing or unsafe value into `/`.
  3. Request the scopes `openid email profile` (Google) or `read:user user:email` (GitHub).

### 2. `auth.callback`: GET `/api/auth/{provider}/callback`

- **Response:** `302` to `returnTo` with `__Host-session` set. On any failure, `302` to `/sign-in?error=<ErrorCode>`.
- **Errors (as the `error` query parameter):** `NOT_FOUND` (unknown provider), `BAD_REQUEST` (missing or mismatched state, expired cookie, or no code because the user cancelled at the provider), `FORBIDDEN` (no verified email), `INTERNAL` (provider error).
- **Rules:**
  1. Check `state` against the cookie, exchange the code, and delete `__Host-oauth`.
  2. Take the email: Google's `email` with `email_verified: true`, or GitHub's primary verified email from `GET https://api.github.com/user/emails`. Lowercase it.
  3. Find the user by `oauth_accounts (provider, provider_user_id)`. If there is none, find a user by email and add an `oauth_accounts` row. If there is still none, create a user (locale `sl`, `demo` 0) and its `oauth_accounts` row.
  4. Set `role` on every sign-in: `professor` if the email is in `PROFESSOR_EMAILS`, otherwise `student` (SEC-11). Set `name` from the profile only when the user is created (Google: `name`, or the email when there's none; GitHub: `name`, or `login` when `name` is empty); a later sign-in, with either provider, keeps it.
  5. Create a session (SEC-5) and set the cookie.
  6. Every request to Google or GitHub has the time limit `LIMITS.requestMs`; after it, the answer is the redirect with `INTERNAL`.

### 3. `auth.demo`: POST `/api/auth/demo`

- **Body:** `DemoLoginBody`. **Response:** `Me`, with `__Host-session` set.
- **Errors:** `403 DEMO_DISABLED` when `DEMO_MODE` isn't `"true"`; `404 NOT_FOUND` when the demo user isn't in the database (the seed didn't run).
- **Rules:** map `professor`, `student1`, `student2`, `student3` to the fixed demo user IDs in `docs/demo-data.md`. Create a session as in `auth.callback`.

### 4. `auth.logout`: POST `/api/auth/logout`

- **Response:** `Ok`. Deletes the session row and clears the cookie (`Max-Age=0`).

### 5. `me.get`: GET `/api/me`

- **Response:** `Me`.

### 6. `me.update`: PATCH `/api/me`

- **Body:** `UpdateMeBody`. **Response:** `Me`.
- **Rules:** changes only the caller's `users` row. It never changes an `exam_members.enrolment_no`.

### 7. `exams.join`: POST `/api/exams/join`

- **Body:** `JoinExamBody`. **Response:** `JoinExamResponse`.
- **Errors:** `404 NOT_FOUND` (no exam with this code, or its state is `draft`); `409 EXAM_CLOSED` (state `closed` or `released`); `409 ENROLMENT_TAKEN`; `403 ENROLMENT_NOT_LISTED`.
- **Rules:**
  1. Trim and uppercase `joinCode`, then find the exam by `join_code`.
  2. If the caller is already a member, return the exam's `examId` and change nothing.
  3. If the state is `closed` or `released`: `EXAM_CLOSED`.
  4. If the exam has a class list and `enrolmentNo` isn't on it: `ENROLMENT_NOT_LISTED`.
  5. If another member of the exam has `enrolmentNo`: `ENROLMENT_TAKEN`.
  6. Insert the `exam_members` row (role `student`). If `users.enrolment_no` is null, set it to `enrolmentNo` in the same batch.

### 8. `exams.classList`: PUT `/api/exams/{examId}/class-list`

- **Body:** `ClassListBody`. **Response:** `ClassListResponse` (the number of distinct enrolment numbers stored).
- **Rules:** replace the exam's whole class list in one batch. `[]` removes the list. Existing members stay members. Allowed in every state.

### 9. `members.update`: PATCH `/api/exams/{examId}/members/{userId}`

- **Body:** `UpdateMemberBody`. **Response:** `Member`.
- **Errors:** `404 NOT_FOUND` (`userId` isn't a student member of this exam); `409 ENROLMENT_TAKEN`.
- **Rules:** the professor may set a number that isn't on the class list. Allowed in every state.

### 35. `exams.finish`: POST `/api/exams/{examId}/finish`

- **Response:** `FinishExamResponse`.
- **Errors:** `400 BAD_REQUEST` (a practice exam); `409 EXAM_NOT_OPEN` (state `draft` or `scheduled`); `409 EXAM_CLOSED` (state `closed` or `released`).
- **Rules:** in this order:
  1. If the caller has already finished this exam, return their `finishedAt` and stop: no other check runs and nothing changes. A second click, or a resend after a lost answer, gets the same time.
  2. Check the practice flag and the state, with the errors above.
  3. Set the caller's `exam_members.finished_at` to `now` in a statement that also requires `finished_at IS NULL`, then return it. When it changes no row, another request finished the exam first: read the stored time and return that one.
  4. Finishing is final: no endpoint clears `finished_at`. From then on `submissions.create` refuses the caller (#20).
  5. Nothing else changes (S53): the exam stays open for the other students, what the caller submitted before counts as usual, and the hidden-test check and the grading still wait until the exam closes.

---

## platform (timursic2)

### 10. `exams.status`: GET `/api/exams/{examId}/status`

- **Query:** `StatusQuery`. **Response:** `ExamStatus`.
- **Rules:**
  1. Any member may call it. Read one `exams` row, the caller's membership and the notices (CAP-4).
  2. Visible notices: `exam_id = examId` and (`user_id = caller` or (`user_id IS NULL` and the caller is a student member)).
  3. Without `since`: `notices` is `[]`, and `latestNoticeId` is the highest notice id of the exam, whoever the notice is for (0 if none). It is only a cursor, and reading it reads one row (CAP-8). The browser starts polling from it.
  4. With `since`: visible notices with `id > since`, oldest first, at most `LIMITS.noticesPerPoll`. `latestNoticeId` is the highest notice id of the exam, as in rule 3.
  5. `serverTime` is the request's `now`. `version` is `current_version`.

---

## exams (bjaksic84)

### 11. `exams.create`: POST `/api/exams`

- **Body:** `CreateExamBody`. **Response:** `ExamSummary`.
- **Rules:**
  1. Generate `id` and a unique `joinCode` (`data-model.md`); retry up to 5 times on a collision.
  2. Insert the exam with `phase` `draft`, `draft` `{ "schemaVersion": 1, "tasks": [] }`, `settings` `DEFAULT_SETTINGS`, `current_version` 0, `created_by` the caller.
  3. In the same batch, add the caller as the professor member (`accounts.addMemberQuery`).

### 12. `exams.list`: GET `/api/exams`

- **Response:** `ExamListResponse`: every exam the caller is a member of, newest `opensAt` first.

### 13. `exams.get`: GET `/api/exams/{examId}`

- **Response:** `ExamDetail`, chosen by the caller's role in the exam.
- **Rules:**
  1. Professor: `ExamForProfessor`, including `draft` with hidden tests and expected outputs.
  2. Student: `ExamForStudent`. `view` is null in state `draft` or `scheduled`, otherwise the `student_view` of `current_version`. `autocomplete` comes from the settings. `finishedAt` is the caller's `exam_members.finished_at`, null until they finish the exam (#35).
  3. Building a student response MUST NOT read `draft` or `snapshot` (CAP-5, SEC-1).

### 14. `exams.saveDraft`: PUT `/api/exams/{examId}/draft`

- **Query:** `SaveDraftQuery`. **Body:** `ExamContent`. **Response:** `SaveDraftResponse`.
- **Errors:** `409 EXAM_CLOSED` in state `closed` or `released`; `409 CONFLICT` when `rev` isn't the stored `draft_rev` (except rule 3).
- **Rules:**
  1. Replaces `exams.draft`, adds 1 to `draft_rev` and stores `page` in `draft_page` (null without one). It never changes a version; publishing or a new version does.
  2. `rev` is the `draftRev` the caller's draft started from. The update itself requires it, so of two tabs that start from the same draft, the second to save gets `CONFLICT` instead of overwriting the first. Without `rev`, the draft replaces whatever is stored; the editor always sends `rev` and `page`.
  3. A page that closes sends its last draft with `closing`, maybe while another save of its own still runs. So a save with `closing` is also accepted when the stored `draft_rev` is `rev + 1` and `draft_page` is its own `page`: that save arrived first. Every other save with a `rev` needs the stored one, so when the last draft arrives first, the older one that follows gets `CONFLICT`. The update itself decides this too.
  4. The editor also saves before it publishes or makes a new version, even with nothing changed, so it never publishes a draft that the page doesn't show.

### 15. `exams.updateSettings`: PATCH `/api/exams/{examId}/settings`

- **Body:** `UpdateSettingsBody`. **Response:** `ExamSummary`.
- **Errors:** `409 EXAM_CLOSED` (see rules); `409 CONFLICT` (see rules); `400 BAD_REQUEST` (see rules).
- **Rules:**
  1. `title`: allowed in every state.
  2. `settings`: allowed in every state except `released` (`EXAM_CLOSED`).
  3. `opensAt`: allowed only in `draft` and `scheduled`, otherwise `CONFLICT`.
  4. `closesAt` (D26): allowed only in `draft`, `scheduled` and `open`, otherwise `EXAM_CLOSED`. A practice exam gets `BAD_REQUEST`. A time earlier than `now` is stored as `now`, so "close now" works even when the professor's clock is slightly behind.
  5. After the change, `closesAt` MUST be later than `opensAt`, otherwise `BAD_REQUEST`.
  6. Students see a new closing time at their next poll. No notice is sent.
  7. The update of `closesAt` also requires `closed_at IS NULL`: when the cron closes the exam between the read and the update, the answer is `EXAM_CLOSED`.

### 16. `exams.publish`: POST `/api/exams/{examId}/publish`

- **Response:** `VersionResponse` (`{ "version": 1 }`).
- **Errors:** `409 CONFLICT` when the state isn't `draft`; `400 BAD_REQUEST` when the draft has no task, or `closes_at` isn't later than `now`: the exam would be closed at once, and a closed exam never reopens.
- **Rules:** in one batch: insert `exam_versions` version 1 (`snapshot` = draft, `student_view` = `buildStudentView(draft)`, `note` = ""), set `phase` `published` and `current_version` 1.

### 17. `exams.newVersion`: POST `/api/exams/{examId}/versions`

- **Body:** `NewVersionBody`. **Response:** `VersionResponse`.
- **Errors:** `409 CONFLICT` in state `draft` (publish first) or when the draft equals the current version's snapshot; `409 EXAM_CLOSED` in `closed` or `released`; `400 BAD_REQUEST` when the draft has no task, or when a task of the current version changes its language (S55): answers already submitted would run as another language.
- **Rules:**
  1. Allowed in `scheduled` and `open`.
  2. In one batch: insert version `current_version + 1` from the draft with its student view and the note, update `current_version`, and in state `open` add a `task_changed` notice `{ version, note }` for all students (`platform.notifyQuery`).
  3. Tasks and criteria MAY be added, changed or removed. Grading uses only the final version, so a task missing from it has no counted submissions.

### 18. `exams.adjustTask`: PUT `/api/exams/{examId}/tasks/{taskId}/adjustment`

- **Body:** `TaskAdjustmentBody`. **Response:** `TaskAdjustment`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`; `404 NOT_FOUND` when `taskId` isn't in the final version.
- **Rules:** upsert the `task_adjustments` row. `removed: false` means the task counts normally. In state `released`, add a `grade_changed` notice `{ taskId }` for all students in the same batch (S27).

### 39. `exams.adjustCriterion`: PUT `/api/exams/{examId}/tasks/{taskId}/criteria/{criterionId}/adjustment`

- **Body:** `TaskAdjustmentBody`. **Response:** `CriterionAdjustment`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`; `404 NOT_FOUND` when `taskId` isn't in the final version, or `criterionId` isn't a criterion of that task there.
- **Rules (S50):** as #18, for one criterion: upsert the `criterion_adjustments` row. `removed: false` means the criterion counts normally. In state `released`, add a `grade_changed` notice `{ taskId }` for all students in the same batch. The task's own adjustment stays as it is, and a criterion counts only when both let it: points of a criterion removed without bonus don't count in a task kept as a bonus, and the other way round. A criterion or task counted again after the release adds its maximum at once, also where its score was never confirmed, which lowers those grades until it is; so confirm those scores first.

### 19. `exams.gradesCsv`: GET `/api/exams/{examId}/grades.csv`

- **Response:** `200`, `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="grades-{examId}.csv"`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`.
- **Rules (D18):**
  1. The file starts with the UTF-8 byte order mark. Separator `;`, line ending `\r\n`, decimal comma (`3,5`), no thousands separator. A value containing `;`, `"` or a line break is quoted with `"` and inner quotes doubled. A name or task title starting with `=`, `+`, `-`, `@`, a tab or a carriage return first gets a `'` in front, so a spreadsheet shows it as text instead of running it as a formula.
  2. Header, in the caller's locale. `sl`: `Vpisna številka;Ime;<task titles>;Skupaj;Največ;Odstotek;Ocena`. `en`: `Enrolment number;Name;<task titles>;Total;Max;Percent;Grade`. Task titles are in final-version order; a removed task's title ends with ` (removed)` in `en` or ` (odstranjena)` in `sl`. A task whose criteria were removed one by one keeps its title.
  3. One row per student member, sorted by enrolment number. Each task column holds the sum of the confirmed points of the student's counted submission for that task, without the criteria removed without bonus (empty when no confirmed points are left). Total, max, percent (2 decimals) and grade come from `grade()` with confirmed points only.
  4. The route handler reads confirmed scores through `review.getConfirmedScores` (route handlers may call any module, A-4).

---

## submissions (timursic2; #23, #36 and #37 bjaksic84)

### 20. `submissions.create`: POST `/api/exams/{examId}/tasks/{taskId}/submissions`

- **Body:** `SubmitBody`. **Response:** `Receipt`.
- **Errors:** `409 EXAM_NOT_OPEN` (state `draft` or `scheduled`); `409 EXAM_CLOSED` (state `released`, or the caller has finished the exam, #35); `400 BAD_REQUEST` (`version` is not between 1 and `current_version`); `404 NOT_FOUND` (`taskId` isn't in the current version); `422 LIMIT_EXCEEDED` (the student already has `LIMITS.submissionsPerTask` submissions for this task); `409 CONFLICT` (the caller's submission with this `retryKey` is for another exam or task).
- **Rules:** in this order:
  1. If the caller already has a submission with this `retryKey`, return its receipt when it is for this exam and task, and answer `409 CONFLICT` when it isn't. Either way, stop: no other check runs.
  2. Check the state, whether the caller has finished the exam, the version and the task, with the errors above.
  3. `sha256` = SHA-256 hex of the code's UTF-8 bytes (`sha256Hex` in core). `arrivedAt` = `now`. `late` = `!isOnTime(exam, now)`. `lateDecision` = `pending` when late, otherwise null.
  4. Insert the row, then return the receipt. The insert itself checks the count and that the caller's `exam_members.finished_at` is null (`INSERT ... SELECT ... WHERE`), so submissions sent at once can't pass the limit, and one that arrives while `exams.finish` runs can't slip in after it. When it inserts nothing, find out why, in this order: a row with this `retryKey` exists, so answer as rule 1 says; the caller has finished the exam, so answer `409 EXAM_CLOSED`; otherwise `422 LIMIT_EXCEEDED`.
  5. A practice exam is never late. In state `closed` the submission is stored as late (S18).
  6. The response contains only the receipt (S20) and MUST arrive within 2 seconds.

### 21. `submissions.mine`: GET `/api/exams/{examId}/my-submissions`

- **Response:** `MySubmissionsResponse`: the caller's receipts in this exam, newest first.

### 22. `submissions.list`: GET `/api/exams/{examId}/submissions`

- **Response:** `SubmissionListResponse`: every student member, sorted by enrolment number, with one entry per task of the current version.
- **Rules:** `countedSubmissionId` and `checked` follow the counted-submission rule (`data-model.md`). Before the exam closes, `countedSubmissionId` is the latest on-time submission. `finishedAt` is the student's `exam_members.finished_at` (#35), so the live list shows who has finished (S31). `checkedBy` names who stored the `hidden_results` rows of the counted submissions: `sandbox` for a row without `checked_by`, `browser` for one with it (S44).

### 23. `submissions.lateDecision`: POST `/api/submissions/{submissionId}/late-decision`

- **Body:** `LateDecisionBody`. **Response:** `Ok`.
- **Errors:** `409 CONFLICT` when the submission isn't late or its decision isn't `pending`.
- **Rules:** in one batch: set `late_decision`, `late_decided_by`, `late_decided_at`, and add a `late_decision` notice `{ submissionId, taskId, decision }` for the student. An accepted submission that is now counted appears in the next `recheck.next` batch, even after the release (ADR-002). When the decision is `accepted`, the batch also has `sandboxQueueQuery` with the condition that this request's update set `late_decision = 'accepted'` (`late_decided_at = now`), so the server sandbox checks it (S44), and a refused request queues nothing.

### 24. `recheck.next`: GET `/api/exams/{examId}/recheck`

- **Query:** `RecheckQuery`. **Response:** `RecheckBatch`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`.
- **Rules:**
  1. Items: counted submissions without a `hidden_results` row, oldest `arrived_at` first, at most `limit` (default `LIMITS.recheckBatchSize`).
  2. Each item: the final version, the task's `timeLimitMs`, its `language` when that isn't Python, and the task's hidden tests as `{ testId, input }` in task order. A task without hidden tests gives `tests: []`.
  3. MUST NOT include any expected output (SEC-2).
  4. `remaining` = unchecked counted submissions minus `items.length`.
  5. `sandbox` is true while the server sandbox checks this exam: some counted submission is unchecked, the exam has a `sandbox_queue` row, and `now` is before `sandbox_status.seen_until`. Then `items` is empty, `remaining` counts every unchecked counted submission, and `HiddenTestCheck` asks again after `LIMITS.pollIntervalMs` instead of running the tests (S44). Otherwise `sandbox` is false and the browser checks as before.

### 25. `recheck.submit`: POST `/api/exams/{examId}/recheck`

- **Body:** `RecheckSubmitBody`. **Response:** `RecheckSubmitResponse`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`; `400 BAD_REQUEST` when a result's `version` isn't the final version or its `outputs` don't have exactly the task's hidden test IDs in task order.
- **Rules:**
  1. Skip, without error, any result whose submission isn't counted any more or already has a `hidden_results` row. `stored` counts only the results that were stored.
  2. For each test: `passed = testPassed(output, expectedOutput)` (core). Each submission's result also gets the counts `passed` and `total`.
  3. In one batch for the whole request: insert each `hidden_results` row (`ON CONFLICT DO NOTHING`) and, for each, `platform.enqueueQuery(db, { type: 'grade.submission', payload: { submissionId }, dedupeKey: 'grade:' + submissionId, runAfter: now }, now)`.
  4. `gradingJobsQueued` = number of stored results.

### 36. `sandbox.next`: GET `/api/sandbox/recheck`

- **Query:** `SandboxNextQuery`. **Response:** `SandboxBatch`.
- **Rules:** the server sandbox (S44, SEC-14) asks for work. There is one sandbox, and it asks again only after it has sent the results of its last batch, or found it has none to send. When a student's program crashes, the sandbox returns its actual process exit code and preserves the bounded stdout and stderr produced before the crash, rather than returning the browser's synthetic crash result (`internal-interfaces.md` section 6, step 9). When the sandbox itself fails on a submission (a container doesn't start), it leaves that submission out of its results, so our fault never costs a student points. When no result is left, it sends nothing and asks again; after `LIMITS.sandboxTries` such batches the professor's browser checks the rest (rule 2). When the answer to `sandbox.submit` is lost, it sends the same results again, which is safe because stored results are skipped (#37). Network failures, timeouts, HTTP 408, 429 and 5xx responses are retried after `LIMITS.sandboxPollMs`. HTTP 400, 404 and 409 responses to `sandbox.submit` cause the sandbox to discard pending results, log the rejection and request the next batch. Other unsuccessful HTTP responses and invalid API payloads stop the sandbox service with an error. It cuts stdout and stderr to `LIMITS.storedOutputBytes`.
  1. Take the `sandbox_queue` row with the oldest `queued_at`, then the smallest `exam_id`. With none, set `sandbox_status.seen_until = now + LIMITS.sandboxSeenMs` (insert the row when it's missing) and answer `{ examId: null, items: [] }`: the sandbox asks again after `LIMITS.sandboxPollMs`.
  2. When the row's `open_batches` has reached `LIMITS.sandboxTries`, the sandbox got that exam's batch that often without sending results: delete the row while its `queued_at` is still the one read, and answer `{ examId, items: [] }`. The professor's browser then checks the exam (#24 rule 5), and the sandbox asks again at once.
  3. The exam's state is `closed` or `released`; otherwise the data is broken, so throw (G21).
  4. Items: as #24 rules 1 to 3, with `limit` `LIMITS.recheckBatchSize`, and only submissions in a language the query names (S55). The professor's browser checks the others once the exam is off the queue (rule 5). No item says whose code it is (SEC-14).
  5. With no item, delete the queue row while its `queued_at` is still the one read in step 1, so late work accepted meanwhile stays queued, set `seen_until` as in step 1, and answer `{ examId, items: [] }`: the sandbox asks again at once.
  6. With items, in one batch: add 1 to the row's `open_batches`, and set `sandbox_status.seen_until = now + LIMITS.sandboxSeenMs` plus, for each item, its `timeLimitMs` times its number of tests, so the browser doesn't start a batch the sandbox may still be running. Answer `{ examId, items }`.
  7. Reads only the queue's first row and that exam's rows (CAP-8).

### 37. `sandbox.submit`: POST `/api/sandbox/recheck`

- **Body:** `SandboxSubmitBody`. **Response:** `RecheckSubmitResponse`.
- **Errors:** `404 NOT_FOUND` when `examId` isn't an exam; as #25 otherwise.
- **Rules:** as #25 for the exam `examId`, with `hidden_results.checked_by` null, and in the same batch `open_batches = 0` on the exam's `sandbox_queue` row. A result the professor's browser stored first is skipped, as #25 rule 1 says.

---

## grading (bjaksic84; #26 butarca)

### 26. `grading.trial`: POST `/api/exams/{examId}/tasks/{taskId}/trial-grade`

- **Body:** `TrialGradeBody`. **Response:** `TrialGradeResponse`.
- **Errors:** `404 NOT_FOUND` (`taskId` isn't in the draft); `400 BAD_REQUEST` (the task has no "ai" criterion); `422 LIMIT_EXCEEDED` (Neurons used today have reached `LIMITS.aiDailyNeuronQuota`, or today's trials and drafts together have used `LIMITS.aiDailyNeuronQuota` minus `LIMITS.aiDailyGradingBudget`); `503 AI_UNAVAILABLE` (the provider failed, or the answer failed the checks twice).
- **Rules:**
  1. Allowed in every state. Uses the task from the **draft**, so it works before publishing.
  2. `GradingRequest` with `check: null`. Same checks and one retry as a grading job (`internal-interfaces.md` section 3, grading).
  3. Record each AI call in `ai_requests` with `kind` `trial` and `submission_id` null. Record them also when the browser leaves before the answer (`waitUntil`).
  4. Stores no score records.
  5. The response MUST arrive within `LIMITS.requestMs`, after which the app's `api()` gives up. So stop waiting for the AI, the retry included, `LIMITS.requestMs` minus 5 seconds after the request arrives, and answer `503 AI_UNAVAILABLE`. No call starts once that time is up.
  6. The suggestions come in the rubric's order, and `neuronsUsed` counts both calls when there was a retry. Trials and drafts that run at the same time read today's Neurons before any of them is recorded, so together they can go over either limit.

### 27. `grading.aiStatus`: GET `/api/exams/{examId}/ai-status`

- **Response:** `AiStatus`.
- **Rules:**
  1. `jobsQueued`, `jobsFailed`: `grade.submission` jobs whose submission belongs to this exam (a read-only join of `jobs` and `submissions`). A job that used up its attempts and is queued or running only to try its `onFailed` again counts as failed. `grade.repeat` jobs don't count: the suggestions come with round 1 (S46).
  2. `estimatedFinish`: null when `jobsQueued` is 0 or there is no `ai_requests` row of kind `grade` with status `ok` yet. Otherwise, with `avg` = mean `neurons` of the last 20 such rows (at least 1), `budget` = `LIMITS.aiDailyGradingBudget`, `left` = max(0, `budget` - `neuronsUsedToday`):
     - `today` = floor(`left` / `avg`). If `jobsQueued` ≤ `today`: `now` + ceil(`jobsQueued` / (`LIMITS.jobsPerCronRun` × `LIMITS.cronRunsPerMinute`)) minutes.
     - Otherwise `rest` = `jobsQueued` - `today`, `perDay` = max(1, floor(`budget` / `avg`)), `days` = ceil(`rest` / `perDay`): 00:05 UTC tomorrow + (`days` - 1) days + ceil((`rest` - (`days` - 1) × `perDay`) / (`LIMITS.jobsPerCronRun` × `LIMITS.cronRunsPerMinute`)) minutes.
     - A known limit: the estimate counts only our own Neurons. While the jobs wait an hour because of error 3036 or 4006, it is too early.

### 34. `grading.draft`: POST `/api/exams/{examId}/tasks/{taskId}/ai-draft`

- **Body:** `AiDraftBody`. **Response:** `AiDraftResponse`.
- **Errors:** `404 NOT_FOUND` (`taskId` isn't in the draft); `400 BAD_REQUEST` (the task's instructions are empty after trimming: there is nothing to draft from; or `part` is `tests` for an SQL task, whose tables don't fit in `LIMITS.draftTextChars`); `422 LIMIT_EXCEEDED` (Neurons used today have reached `LIMITS.aiDailyNeuronQuota`, or today's trials and drafts together have used `LIMITS.aiDailyNeuronQuota` minus `LIMITS.aiDailyGradingBudget`); `503 AI_UNAVAILABLE` (the provider failed, or the answer failed the checks twice).
- **Rules:**
  1. Allowed in every state. Uses the task's title and instructions from the **draft**, as #26 does, so the editor saves the draft first, and `hasHiddenTests`: whether the draft's task has a hidden test. Nothing else goes to the AI: no criterion, no test and no expected output (G7), in a strict `DraftRequest`.
  2. `part` `rubric` calls `draftRubric`, `tests` calls `draftTests`. Every answer goes through `checkDraftAnswer` (`internal-interfaces.md` section 3). When the check fails, call once more with its error as `previousError`; a second failure answers `503 AI_UNAVAILABLE`, so an answer that breaks the task's schema is never shown as a draft (S45). The prompt asks for, and the check takes, a small draft that fits the AI's `max_tokens` and the time limit: a rubric of `LIMITS.draftCriteria` criteria, with a `runs` criterion only when `hasHiddenTests` is true, because `Task` refuses one without a hidden test; or `LIMITS.draftPublicTests` public and `LIMITS.draftHiddenTests` hidden tests; each description, input and expected output at most `LIMITS.draftTextChars` characters.
  3. Record each AI call as #26 rule 3 does, with `kind` `draft` and `prompt_version` `DRAFT_PROMPT_VERSION`.
  4. Stores nothing else. The draft reaches the exam only when the professor changes and accepts it in the editor, which then saves the draft with `exams.saveDraft` (#14): what the professor accepts goes through that endpoint's checks like any edit. Accepting a rubric replaces the task's criteria, and accepting tests replaces its tests, so the task keeps within its limits.
  5. The response has the draft with new IDs from `crypto.randomUUID()`, `neuronsUsed` (both calls together when there was a retry) and `model`.
  6. The time limit of #26, rule 5: stop waiting for the AI, the retry included, `LIMITS.requestMs` minus 5 seconds after the request arrives, and answer `503 AI_UNAVAILABLE`.

---

## review (bjaksic84)

### 28. `review.queue`: GET `/api/exams/{examId}/review`

- **Query:** `ReviewQuery`. **Response:** `ReviewQueue`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`.
- **Rules:**
  1. Items are counted submissions only.
  2. `checked`: a `hidden_results` row exists. `ai`: `waiting` when the submission has no score records; `manual` when a record of an "ai" criterion has no suggestion; `done` otherwise.
  3. Filters: `not-checked` = not checked. `needs-review` = checked, has records, and some record isn't confirmed or has `newSuggestion`. `confirmed` = every criterion has a confirmed record and none has `newSuggestion`. `all` = everything. Removing a task or a criterion changes neither these filters nor the counts: the professor may put it back, and then its scores have to be confirmed.
  4. Order: enrolment number, then task position in the final version, then `submissionId` (Figma A4, #200). A student without an enrolment number comes first. `cursor` is base64url JSON of the last item's `{ t, e, s }`; anything else answers `400 BAD_REQUEST`. Page size `LIMITS.reviewPageSize`.
  5. `notChecked`, `needsReview`, `confirmed`, `graded` and `total` count the whole exam, whatever the filter: the counted submissions of the `not-checked`, `needs-review` and `confirmed` filters, those with every criterion confirmed (also with a `newSuggestion`), and all of them. The screen shows the filters' counts on the tabs, and `graded` of `total` in its header. `studentGraded` and `studentTotal` count `graded` and `total` for all of the item's student's work. Each read reads the whole exam, so the screen puts a saved score into the pages it has instead of reading them again (CAP-8).
  6. `disagrees`: `disagreeing` (`internal-interfaces.md` section 2) finds an "ai" criterion of the final version in the item's `grading_rounds`, and `rounds` counts them (S46). It reads only the rounds of the page's items. The screen shows how many of the `LIMITS.gradingRounds` gradings are in next to the warning, so a warning still to come doesn't look like rounds that agree.
  7. `identical` counts the other students' counted submissions of the same task with the same code, whatever the filter, and `identicalTo` names the first `LIMITS.identicalShown` of them in the order of rule 4 (S49). The same code means the same stored `sha256`, so a changed space or variable name already makes it different. Empty code, and the task's unchanged starter code from any version of the exam, are never flagged. The screen says that the code is the same, not that someone copied it. It is a hint for the professor: it changes no score, and no student sees it.

### 29. `review.submission`: GET `/api/submissions/{submissionId}/review`

- **Response:** `SubmissionReview`.
- **Errors:** `404 NOT_FOUND` when the submission's task isn't in the final version. The queue never lists such a submission, so only a typed URL reaches it.
- **Rules:** any submission of the exam may be opened, counted or not. `task` comes from the final version. It reads only this submission's rows, never the whole exam's: the review screen's "Next" steps through the queue page it came from (`review.queue`). A `history` row without an actor is `Tests` for the "runs" criterion and `AI` for the others. `rounds` are the submission's `grading_rounds`, and `disagreeing` is `disagreeing` over them for the task's "ai" criteria (S46). The screen shows how many of the `LIMITS.gradingRounds` gradings are in next to the warning.

### 30. `review.confirm`: POST `/api/score-records/{scoreRecordId}/confirm`

- **Body:** `ConfirmBody`. **Response:** `ScoreRecord`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`, or when the record changed while it was being confirmed (rule 5); `400 BAD_REQUEST` when `points` is absent and the record has no suggestion, or `points` exceeds the criterion's `maxPoints`.
- **Rules:**
  1. New points: `points`, or the suggested points when absent. A given `comment` replaces the stored one; an absent `comment` keeps it.
  2. In one batch: update the record (`state` `confirmed`, `points`, `comment`, `confirmed_by`, `confirmed_at`, `new_suggestion` 0, and `released_at` = `now` when the exam is released), and add a `score_history` row with the comment as `note`.
  3. If nothing changes (same state, points and comment, no `newSuggestion`), write nothing and return the record.
  4. In state `released`, when the points changed or the record wasn't released before, add a `grade_changed` notice `{ taskId }` for that student in the same batch.
  5. When a suggestion or another confirm changed the record between the endpoint's read and its write, write nothing and answer `409 CONFLICT`: otherwise the write would undo the other one, or confirm a suggestion the professor never saw. A release meanwhile isn't such a change; the record is then released.

### 31. `review.confirmAll`: POST `/api/submissions/{submissionId}/confirm-all`

- **Response:** `ConfirmAllResponse`.
- **Errors:** `409 CONFLICT` unless the state is `closed` or `released`, or when one of the records changed meanwhile (#30 rule 5).
- **Rules:** confirm, at the suggested points, every record of the submission with `state` `suggested` and a suggestion. Leave records without a suggestion and records already confirmed unchanged. Write everything in one batch with the history rows, and in state `released` add one `grade_changed` notice when at least one record was confirmed.

### 32. `review.release`: POST `/api/exams/{examId}/release`

- **Response:** `ReleaseResponse`.
- **Errors:** `409 RELEASE_NOT_READY` when the exam is a practice exam, the state is neither `closed` nor `released`, or the exam isn't ready. `details`: `{ notChecked: number, notConfirmed: number }`, both 0 for a practice exam, and the counts so far for an exam that isn't closed yet.
- **Rules:**
  1. State `released`: return the stored `releasedAt` and change nothing.
  2. Ready means: every counted submission of every task, except tasks removed without bonus, has a check result and a confirmed record for every criterion of its task, except criteria removed without bonus (S50). A task whose criteria are all removed without bonus counts as removed without bonus. Of those counted submissions, `notChecked` counts the ones without a check result, and `notConfirmed` the ones missing a confirmed record for at least one criterion. An unchecked submission has no confirmed records yet, so it counts in both.
  3. In one batch: `exams.releaseQuery` (sets `phase` `released` and `released_at`, and rolls the whole batch back when a task or criterion removed without bonus was counted again since rule 2 was checked; then rule 2 is checked again, once); a `score_history` row for every confirmed record of the exam's submissions, with points and state unchanged, the caller as the actor and `note` null (ADR3-1), inserted with one `INSERT ... SELECT` before the next statement so it picks the same records; set `released_at` = `now` on those records; and add a `results_released` notice for all students.

### 33. `review.myResults`: GET `/api/exams/{examId}/my-results`

- **Response:** `MyResults`.
- **Rules:**
  1. State not `released`: `{ released: false, grading, tasks: [], total: 0, max: 0, percent: 0, grade: null }`. In state `closed`, `grading` has one entry for each counted submission of the caller, in the final version's task order; in every other state it is `[]` (S47). `graded` is true when the submission has a confirmed record for every criterion of its task. A suggestion alone doesn't make it graded, because the professor may change it (ADR-003), and neither does removing the task. A criterion removed on its own without bonus (S50) needs no score, and a task with no criteria left isn't graded. A newer suggestion for a confirmed score doesn't take it back, as in #28 rule 5. The titles and criteria come from `student_view`, not from `snapshot` (CAP-5).
  2. Otherwise one entry per task of the final version, using the caller's counted submission. `code` is that submission's code, the caller's own, and null with `check` when the caller didn't submit the task. A criterion's `points`, `reason` and `comment` are shown only when its record has `released_at`; otherwise they are null. `removed` and `keepAsBonus` of a criterion are its own, not its task's (S50).
  3. `total`, `max`, `percent`, `grade` come from `grade()` with released confirmed points only.
  4. Never return a suggestion, quotes, a hidden input, an expected output or test output (SEC-1). The caller's own `code` is not a quote.

### 38. `review.statistics`: GET `/api/exams/{examId}/statistics`

- **Response:** `ExamStatistics`.
- **Errors:** `409 CONFLICT` when the state isn't `closed` or `released`.
- **Rules:**
  1. Submissions of tasks removed without bonus don't count. A task whose criteria are all removed without bonus counts as removed without bonus (#32 rule 2). A student counts as submitted with at least one counted submission, and as graded when each of them has a confirmed record for every criterion of its task that isn't removed without bonus. The averages, the median, `passed` and `grades` are those of the graded students, from `grade()`.
  2. `ai` counts the confirmed records with `source` `ai` and a suggestion: kept (`count`), raised and lowered. A record with `newSuggestion` doesn't count: its suggestion is no longer the one the professor decided on.
  3. `tasks` lists the final version's tasks that aren't removed without bonus, and `ai` leaves the same ones out. `averagePercent` is over the graded students, with 0 for one who didn't submit the task, and both the points and their maximum leave out criteria removed without bonus, as does `ai` (S50); `tests` counts the hidden tests of the counted submissions.
  4. No student's name, number, code or score on its own.

---

## Test-only endpoints (timursic2)

The Worker registers these only when `APP_ENV` is `test`; otherwise every path under `/api/test/` gives `404 NOT_FOUND`. They are not among the 39 but in a separate registry, `testEndpoints`, with `access: 'public'` and `scope: 'none'`, and they skip the Origin and session checks.

### T1. `test.clock`: POST `/api/test/clock`

- **Body:** `TestClockBody`. **Response:** `TestClockResponse`.
- **Rules:** sets the fake clock that every request and the cron read. `null` returns to the real clock.

### T2. `test.runJobs`: POST `/api/test/run-jobs`

- **Response:** `TestRunJobsResponse`.
- **Rules:** runs `exams.closeDueExams`, then claims and runs due jobs again and again until none is due (at most `LIMITS.jobsPerTestRun` jobs), using the fake clock.
