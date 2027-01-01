# Internal interfaces

What modules call on each other inside the Worker and the browser. Every function here is exported from the named file and nowhere else. Names and signatures MUST match this file. Owners are in brackets.

Conventions:

- **II-1.** `db` is the Drizzle D1 database (`type Db`, from `apps/api/src/db/client.ts`). `now` is UTC milliseconds from the request or job context (G4).
- **II-2.** A function whose name ends in `Query` returns an unexecuted statement (`type BatchItem`) for `db.batch([...])`. It writes nothing on its own. Use it to put another module's write into your batch (G11).
- **II-3.** A function throws `ApiError` (from `apps/api/src/http/errors.ts`) only when this file says so. Every other function returns `null` for "not found".
- **II-4.** A module imports another module only through that module's `index.ts`, and only modules earlier in the order `platform`, `accounts`, `exams`, `submissions`, `review`, `grading` (A-4). Route handlers may import any module's `index.ts`.

## 1. HTTP plumbing (timursic2)

`apps/api/src/http/`:

```ts
// context.ts
type AppEnv = {
  Bindings: Env;   // the variables and bindings in architecture.md section 5
  Variables: { db: Db; now: number; user: SessionUser | null; resolvers: Partial<ScopeResolvers> };  // app.ts sets resolvers
};
type SessionUser = Me;   // the users row as the Me type

// errors.ts
class ApiError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown);
}

// registry.ts
/** Registers the endpoint from the registry: access, scope, Origin, validation, error shape. */
function implement<K extends EndpointKey | TestEndpointKey>(   // test endpoints get the same validation
  app: Hono<AppEnv>,
  key: K,
  handler: (args: HandlerArgs<K>) => Promise<ResponseOf<K>>,
): void;

/** Registers the endpoint as 501 NOT_IMPLEMENTED with the owner's name in the message. Runs none of the API-5 checks. */
function stub(app: Hono<AppEnv>, key: EndpointKey): void;

type HandlerArgs<K extends EndpointKey | TestEndpointKey> = {
  c: Context<AppEnv>;
  db: Db;
  env: Env;
  now: number;
  user: SessionUser;              // typed non-null, except for access 'public' (may be null)
  params: ParamsOf<K>;
  query: ParsedQueryOf<K>;
  body: ParsedBodyOf<K>;
  examId: string;                 // typed non-null when the scope isn't 'none'
  membership: Membership;         // the caller's membership; typed non-null when the scope isn't 'none'
};
```

- `implement` validates the response against its schema when `APP_ENV` isn't `production` and returns `500 INTERNAL` with the zod issues in `details` on a mismatch, so contract drift fails tests.
- A thrown `ApiError` becomes its error body. Any other error becomes `500 INTERNAL` and is logged.

`apps/api/src/platform/clock.ts`:

```ts
const clock: {
  now(): number;                  // the fake time when set (APP_ENV=test), otherwise Date.now()
  set(ms: number | null): void;   // only test.clock calls it
};
```

A middleware sets `c.set('now', clock.now())` once per request. Apart from test files and the seed scripts (`apps/api/seed/generate.ts` and `apps/api/seed/generate-reset.ts`), this file is the only place in `apps/api` allowed to call `Date.now()` (G4).

## 2. packages/core (pure functions)

No I/O, no `Date.now()`. Used by the browser and the Worker. Each file has table-driven tests.

### lifecycle.ts [bjaksic84]

```ts
function stateOf(exam: ExamTiming, now: number, studentId?: string): ExamState;
function isOnTime(exam: ExamTiming, arrivedAt: number, studentId?: string): boolean;
```

`stateOf`, exactly in this order:

1. `phase === 'draft'` gives `draft`.
2. `phase === 'released'` gives `released`.
3. `now < opensAt` gives `scheduled`.
4. `practice` gives `open`.
5. `closedAt !== null` gives `closed`.
6. `now >= closesAt + LIMITS.graceMs` gives `closed`.
7. Otherwise `open`.

`isOnTime`: `true` for a practice exam; otherwise `arrivedAt < closesAt + LIMITS.graceMs`.

`studentId` isn't used yet: it is there for a later deadline for one student (S51), which isn't built. Required tests: one second before closing (on time), inside the grace period (on time), exactly at `closesAt + graceMs` (late), one second after that (late).

### compare.ts [timursic2]

```ts
function normalizeOutput(text: string): string;
function outputsMatch(expected: string, actual: string): boolean;
function testPassed(result: RunResult, expectedOutput: string): boolean;
```

- `normalizeOutput`: replace `\r\n` and `\r` with `\n`; remove spaces and tabs at the end of every line; remove all `\n` at the end of the text.
- `outputsMatch`: `normalizeOutput(expected) === normalizeOutput(actual)`.
- `testPassed`: `!result.timedOut && result.exitCode === 0 && outputsMatch(expectedOutput, result.stdout)`.
- `packages/core/src/compare.cases.json` holds the shared cases `[{ "name", "expected", "actual", "match" }]`, written by timursic2 and tzuntar. They cover at least: line endings, trailing spaces, trailing tabs, trailing empty lines, leading empty lines (they count), inner spaces (they count), letter case (it counts), empty output, non-English characters (`č`, `š`, `ž`). The browser and the Worker both run them in CI.

### grading.ts [bjaksic84]

```ts
function floorToHalf(x: number): number;   // Math.floor(x * 2 + 1e-9) / 2
function runsPoints(input: { maxPoints: number; passed: number; total: number; smallTypo: boolean }): number;
function buildCheckSummary(results: StoredTestResult[]): CheckSummary;
function numberLines(code: string): string;
function checkGradingAnswer(raw: string, request: GradingRequest, code: string): AnswerCheck;
function disagreeing(rounds: GradingRound['points'][], criteria: { id: string; maxPoints: number }[]): string[];
function checkDraftAnswer(raw: string, part: DraftPart, request: DraftRequest): DraftCheck;

type AnswerCheck =
  | { ok: true; answer: GradingAnswer; flagged: string[] }   // criterion IDs with dropped quotes
  | { ok: false; error: string };                            // English, sent back to the AI on retry

type DraftCheck =
  | { ok: true; part: 'rubric'; criteria: Criterion[] }
  | { ok: true; part: 'tests'; tests: TestCase[] }
  | { ok: false; error: string };                            // English, sent back to the AI on retry
```

- `runsPoints`: all tests pass (`total > 0 && passed === total`) gives `maxPoints`; else `passed >= 1` gives `floorToHalf(maxPoints * 2 / 3)`; else `smallTypo` gives `floorToHalf(maxPoints / 3)`; else `0`.
- `buildCheckSummary`: `passed` = the number of results with `passed`. `firstFailure` describes the first result that didn't pass, with kind `timeout` if `timedOut`, else `error` if `exitCode !== 0`, else `wrong_output`; it is null when none failed. For `error`, `errorType` is the exception name at the start of the last non-empty line of `stderr` (the text before the first `:`), or `null` if that name doesn't match the pattern in `types.md` or doesn't end in `Error`, `Exception`, `Warning`, `Interrupt` or `Exit`. The rest of the line is never sent, because it can repeat a hidden input. The ending rule stops a program that writes a hidden input alone to `stderr` from sending that input as the name (G14).
- `disagreeing` (S46): callers pass only the "ai" criteria, as ADR-006's bar 1 leaves "runs" out: its points come from the tests. It returns the IDs of the criteria, in the given order, whose highest and lowest points over the rounds differ by more than max(0.5, `maxPoints` / 4), the margin of quality bar 1 in ADR-006. Rounds with `null` points don't count, and a criterion needs points from two rounds; with fewer, it isn't in the list.
- `checkDraftAnswer` (S45): steps 1 and 2 of `checkGradingAnswer`, with `RubricDraftAnswer` or `TestsDraftAnswer`; then the counts and the text limit of `api.md` #34 rule 2, and no `runs` criterion when `request.hasHiddenTests` is false. It gives each criterion or test a new ID from `crypto.randomUUID()`, and the result passes `AiDraftResponse`.
- `numberLines`: normalize line endings to `\n`, then `"{n}: {line}"` per line, `n` from 1, joined with `\n`.
- `checkGradingAnswer`, in order:
  1. Strip a Markdown code fence, take the text from the first `{` to the last `}`, `JSON.parse` it. Failure: `ok: false`.
  2. Parse with `GradingAnswer`. Failure: `ok: false` with the zod message.
  3. Every criterion of the request appears exactly once, and no other `criterionId` appears.
  4. Every `points` is between 0 and the criterion's `maxPoints` and a multiple of 0.5.
  5. Each quote's `line` exists and `text.trim()` equals that code line after `.trim()`. A quote that doesn't is dropped, and its criterion goes into `flagged`. This alone never makes `ok: false`.

### grade.ts [bjaksic84]

```ts
type GradeInput = {
  tasks: { taskId: string; criteria: { criterionId: string; maxPoints: number }[] }[];   // final version
  confirmed: { taskId: string; criterionId: string; points: number }[];  // one student's counted submissions
  adjustments: { taskId: string; removed: boolean; keepAsBonus: boolean }[];
  criterionAdjustments: { taskId: string; criterionId: string; removed: boolean; keepAsBonus: boolean }[];   // S50
  settings: ExamSettings;
};
type GradeResult = { total: number; max: number; percent: number; grade: 5 | 6 | 7 | 8 | 9 | 10 };

function grade(input: GradeInput): GradeResult;
```

- `max` = sum of `maxPoints` of the criteria that aren't removed, in tasks that aren't removed.
- `total` = confirmed points of the criteria that count: neither the criterion nor its task is removed without `keepAsBonus`.
- `percent` = `total / max * 100`, or 0 when `max` is 0. Not rounded here.
- The value compared with the thresholds is `total` when `scale` is `points`, and `percent` when `scale` is `percent`. `grade` = the highest of 10, 9, 8, 7, 6 whose threshold is at most the value (with a tolerance of 1e-9), otherwise 5. It never exceeds 10, even when bonus points push `percent` past 100.
- Required tests: both scales, a removed task and a removed criterion with and without bonus, a removed criterion in a removed task, the cap at 10, a value exactly on a threshold, no confirmed points.

### studentView.ts [bjaksic84]

```ts
function buildStudentView(content: ExamContent): StudentExamView;
```

Copies every task field except `tests`; `publicTests` = the public tests as `{ id, input, expectedOutput }`; `hiddenTestCount` = number of hidden tests. A test asserts that no hidden test's ID, input or expected output appears anywhere in the result.

### hash.ts [timursic2]

```ts
function sha256Hex(text: string): Promise<string>;   // SHA-256 of UTF-8 bytes, 64 lowercase hex characters
```

### languages.ts [timursic2]

```ts
const languageOf: (task: { language?: Language }) => Language;              // missing means Python; never read task.language yourself
const workerLoadMs: (language: Language | undefined) => number;             // section 5, "Runner client"
const SQL_PROGRAM: string, JS_PROGRAM: string;                              // section 6, step 5
```

`languages.cases.json` has the cases every runner must pass.

### hiddenData.ts (Rok approves it)

```ts
function expectNoHiddenData(json: unknown, exam: ExamContent): void;   // for tests; throws an Error
```

Checks every string and key of `json` for a hidden test's input or expected output, after the comparison rule's normalisation. Raw text that is JSON is parsed first. Call it once per version a student could have seen. It looks only for whole words and numbers, and leaves out numbers, booleans, whole UUIDs, SHA-256 hashes and ISO times, because a short output such as `9` or `36` appears in those by chance. Text equal to a public test's passes.

### demo/ [timursic2]

The demo users, exams and the Gate 1 codes (`docs/demo-data.md`), as typed constants. The seed and the Gate 1 script both import them.

## 3. Worker modules

### platform [timursic2]: `apps/api/src/modules/platform/index.ts`

```ts
type NewJob<T extends JobType = JobType> = {
  type: T; payload: JobPayload<T>; dedupeKey: string; runAfter: number;
};
function enqueue(db: Db, job: NewJob, now: number): Promise<void>;
function enqueueQuery(db: Db, job: NewJob, now: number): BatchItem;

type NoticePayload<K extends NoticeKind> = z.infer<(typeof NoticePayloads)[K]>;
type NewNotice<K extends NoticeKind = NoticeKind> = {
  examId: string; userId: string | null; kind: K; payload: NoticePayload<K>;
};
function notify(db: Db, notice: NewNotice, now: number): Promise<void>;
function notifyQuery(db: Db, notice: NewNotice, now: number): BatchItem;
function notifyOnceQuery(db: Db, notice: NewNotice, now: number): BatchItem;
function notifyIfQuery(db: Db, notice: NewNotice, now: number, condition: SQL): BatchItem;

type JobContext = { db: Db; env: Env; now: number; attempt: number };   // attempt starts at 1
type JobOutcome = { kind: 'done' } | { kind: 'wait'; runAfter: number };
type JobHandlerDef<T extends JobType> = {
  run(payload: JobPayload<T>, ctx: JobContext): Promise<JobOutcome>;   // throw to fail the attempt
  onFailed?(payload: JobPayload<T>, ctx: JobContext): Promise<void>;   // after the last attempt
};
type JobHandlers = { [T in JobType]: JobHandlerDef<T> };

function runDueJobs(db: Db, env: Env, now: number, limit: number, handlers: JobHandlers): Promise<number>;
```

- `enqueue` and `enqueueQuery` validate the payload with `JobPayloads[type]` (DM-2) and throw on a bad payload. They insert with `ON CONFLICT(dedupe_key) DO NOTHING`, so a job with the same `dedupeKey` is never queued twice.
- `notify`, `notifyQuery`, `notifyOnceQuery` and `notifyIfQuery` validate the payload with `NoticePayloads[kind]`.
- `notifyOnceQuery` inserts the notice only when the exam has no notice of that kind yet (`INSERT ... SELECT ... WHERE NOT EXISTS`), so a retried or overlapping batch adds no second one. It checks only the exam and the kind, not the user, so use it only for a notice the exam gets once, such as `results_released`.
- `notifyIfQuery` inserts the notice only while `condition` holds (`INSERT ... SELECT ... WHERE <condition>`), decided inside the statement, so a write in the same batch that checks the same condition adds a notice exactly when it changes a row. `notifyOnceQuery` is `notifyIfQuery` with its `NOT EXISTS` condition. `submissions.lateDecision` uses it with the submission's `late_decision = 'pending'`.
- `runDueJobs`:
  1. Jobs with an expired lock (`status = 'running' AND locked_until < now`): the run that held the job was stopped before it finished, usually by the CPU limit. Set `last_error` to "run stopped before it finished". The job goes back to `queued` with its `run_after` unchanged; after `LIMITS.jobMaxAttempts` attempts, the next claim runs only its `onFailed` (step 5). After twice that many it becomes `failed` for good, with an error in the log, so a job whose `onFailed` is stopped every time isn't tried forever.
  2. Find and claim the next job in one statement, so runs that start together never take the same job (`LIMITS.cronRunsPerMinute`, issue #185): for each type in the order of `JobType` (so `grade.repeat` only when no `grade.submission` job is due, S46), set `status = 'running'`, `locked_until = now + LIMITS.jobLockMs` and `attempts = attempts + 1` on the row whose `id` is `(SELECT id FROM jobs WHERE status = 'queued' AND type = ? AND run_after <= now ORDER BY run_after LIMIT 1)`, and return it (Drizzle's `update().where(inArray(jobs.id, <select>)).returning()`), on the index `(status, type, run_after)`, until one returns a row. None returns one: nothing is due, and the run ends. An idle run so makes one update per type that writes nothing. The order holds for each statement: a run may take a `grade.repeat` while another run still grades the last due `grade.submission`, which is fine, because only a queued job is due.
  3. Run the claimed job (steps 4 to 6), then repeat step 2 until the jobs claimed in step 2, those failed in step 4 included, reach `limit`. One job at a time, so a stopped run leaves at most one job locked.
  4. A payload that fails its schema: `failed` at once, with the validation error in `last_error`. `onFailed` doesn't run, because it needs a valid payload.
  5. `run` returns `done`: status `done`. Returns `wait`: status `queued`, `run_after = runAfter`, `attempts = attempts - 1` (a wait spends no attempt). Throws: `last_error` = message (first 1000 characters); if `attempts < LIMITS.jobMaxAttempts`, status `queued` and `run_after = now + LIMITS.jobRetryDelaysMs[attempts - 1]`; otherwise `onFailed`, and only when that is done status `failed`. So a run stopped in the middle of `onFailed` leaves the job locked, and step 1 has it tried again (issue #185). A job claimed after more than `LIMITS.jobMaxAttempts` attempts runs only `onFailed`.
  6. If `onFailed` throws: log it and write `onFailed: ` plus the message to `last_error`, and put the job back to `queued` with `run_after = now` plus the last of `LIMITS.jobRetryDelaysMs` and `attempts = LIMITS.jobMaxAttempts`, so step 1 counts only stops in a row. The next claim runs only `onFailed`, not a sixth attempt: left `failed`, its submission would never get score records, and the results could never be released. The run goes on with the next job.
  7. Returns the number of jobs claimed, including the ones failed in step 4.

### accounts [bjaksic84]: `apps/api/src/modules/accounts/index.ts`

```ts
type Membership = { examId: string; userId: string; role: UserRole; enrolmentNo: string | null; joinedAt: number; finishedAt: number | null };

function getMembership(db: Db, examId: string, userId: string): Promise<Membership | null>;
function addMemberQuery(db: Db, member: Omit<Membership, 'finishedAt'>): BatchItem;   // a new member hasn't finished
function listStudentMembers(db: Db, examId: string): Promise<(Member & { finishedAt: number | null })[]>;   // sorted by enrolment number
function getUserNames(db: Db, userIds: string[]): Promise<Map<string, string>>;
type ScopeResolvers = {
  submission: (db: Db, submissionId: string) => Promise<string | null>;    // submissions.submissionExamId
  scoreRecord: (db: Db, scoreRecordId: string) => Promise<string | null>;  // review.scoreRecordExamId
};
function resolveScopeExamId(db: Db, scope: Scope, params: Record<string, string>, resolvers: Partial<ScopeResolvers>): Promise<string | null>;
function checkAccess(c: Context<AppEnv>, access: Access, scope: Scope): Promise<{ user: SessionUser | null; examId: string | null; membership: Membership | null }>;   // API-5 steps 2 to 4 (SEC-3); only implement calls it
```

`resolveScopeExamId` maps `exam` to `params.examId` without reading `exams`: a missing exam has no membership, so the membership check (API-5 step 3) already gives `404`. `submission` and `scoreRecord` call the resolver that `apps/api/src/app.ts` passes in, because `accounts` comes before `submissions` and `review` (A-4). Without its resolver, a route fails with `500 INTERNAL` and the message "scope resolver not wired".

### exams [bjaksic84]: `apps/api/src/modules/exams/index.ts`

```ts
type ExamRecord = ExamTiming & {
  id: string; title: string; currentVersion: number; createdBy: string; settings: ExamSettings;
  releasedAt: number | null;
};

function getExam(db: Db, examId: string): Promise<ExamRecord | null>;
function getExamState(db: Db, examId: string, now: number): Promise<ExamState>;   // throws ApiError NOT_FOUND
function getDraft(db: Db, examId: string): Promise<ExamContent | null>;   // only for the professor's requests (CAP-5); null when the exam doesn't exist
function getVersion(db: Db, examId: string, version: number):
  Promise<{ snapshot: ExamContent; studentView: StudentExamView; note: string; createdAt: number } | null>;
function getStarterCodes(db: Db, examId: string): Promise<{ taskId: string; code: string }[]>;   // of every version (S49)
function getFinalVersion(db: Db, examId: string): Promise<{ version: number; snapshot: ExamContent }>;
function getFinalStudentView(db: Db, examId: string): Promise<StudentExamView>;   // for a student's request (S47)
function getTaskAdjustments(db: Db, examId: string): Promise<TaskAdjustment[]>;
function getCriterionAdjustments(db: Db, examId: string): Promise<CriterionAdjustment[]>;
function closeDueExams(db: Db, now: number, also?: (examId: string) => BatchItem[]): Promise<number>;
function releaseQuery(db: Db, examId: string, now: number, tasks: TaskAdjustment[], criteria: CriterionAdjustment[]): BatchItem;
function isStaleRelease(error: unknown): boolean;
```

- `getFinalVersion` returns the current version. Callers use it only in state `closed` or `released`, when it can no longer change.
- `closeDueExams`: select up to `LIMITS.examsClosedPerCronRun` exams with `phase = 'published' AND practice = 0 AND closed_at IS NULL AND closes_at + graceMs <= now`. For each, one `db.batch()` with the conditional update (`closed_at = now` only while the exam is still due, because the professor may move the closing time in between), `platform.notifyIfQuery` with `exam_closed {}`, once and only from the run that closed it, for the professor who created the exam (`created_by`), and the caller's `also(examId)` statements. The cron passes `submissions.queueClosedExam` (S44); `exams` doesn't import `submissions` (II-4). Returns the number of exams whose update changed a row. A second or overlapping run adds no duplicate notice (ADR-002, G11).
- `releaseQuery`: `UPDATE exams SET phase = 'released', released_at = now WHERE id = ? AND phase = 'published'`. `tasks` and `criteria` are the adjustments the caller checked the release with. When one of them that was removed without bonus isn't any more, the update breaks a `NOT NULL` constraint, so the caller's whole batch rolls back, and `isStaleRelease` recognises that error (issue #218).

### submissions [timursic2]: `apps/api/src/modules/submissions/index.ts`

```ts
type CountedSubmission = { submissionId: string; studentId: string; taskId: string; arrivedAt: number; late: boolean; sha256: string };
type SubmissionRecord = {
  id: string; examId: string; taskId: string; studentId: string; version: number; code: string;
  sha256: string; arrivedAt: number; late: boolean; lateDecision: LateDecision | null;
};

function getCountedSubmissions(db: Db, examId: string, studentId?: string): Promise<CountedSubmission[]>;
function getSubmission(db: Db, submissionId: string): Promise<SubmissionRecord | null>;
function getCheckResult(db: Db, submissionId: string): Promise<CheckResult | null>;
function submissionExamId(db: Db, submissionId: string): Promise<string | null>;   // scope resolver, wired in app.ts
function sandboxQueueQuery(db: Db, examId: string, now: number, condition: SQL): BatchItem;   // S44
function queueClosedExam(db: Db, now: number): (examId: string) => BatchItem[];   // S44; the also of exams.closeDueExams
```

`sandboxQueueQuery` puts the exam on `sandbox_queue` with `queued_at = now` and `open_batches = 0`, or sets both when it is there already (`ON CONFLICT DO UPDATE`), so `sandbox.next` doesn't delete it for an older read (`api.md` #36 rules 2 and 5). Like `platform.notifyIfQuery`, it writes only while `condition` holds. `queueClosedExam` calls it with the condition `closed_at = now` on that exam, so only the cron run that closed the exam queues it.

`getCountedSubmissions` applies the counted-submission rule in `data-model.md` to the final version's task IDs, and returns `[]` for a practice exam. It throws when the exam's current version has no row, and `getCheckResult` when a stored result breaks `CheckResult` (G21). The oldest `arrivedAt` comes first. Of two submissions of one student for one task that arrive in the same millisecond, the later insert counts. With `studentId`, it returns only that student's counted submissions and reads only that student's rows; a request for one student (`review.myResults`) passes it, so it doesn't work through the whole exam.

### review [bjaksic84]: `apps/api/src/modules/review/index.ts`

```ts
type SuggestInput = {
  submissionId: string;
  aiRequestId: string | null;
  suggestions: { criterionId: string; suggestion: Omit<ScoreSuggestion, 'criterionId'> | null }[];  // null: grade manually
};
function suggest(db: Db, input: SuggestInput, now: number, also?: BatchItem[]): Promise<void>;   // also: S46

function scoreRecordExamId(db: Db, scoreRecordId: string): Promise<string | null>;   // scope resolver, wired in app.ts

function getConfirmedScores(db: Db, examId: string):
  Promise<{ studentId: string; taskId: string; criterionId: string; points: number }[]>;   // counted submissions only
```

`suggest` writes every record and history row of the submission in **one** `db.batch()` (ADR-003, CAP-2), following the write rules in `data-model.md`. The caller's `also` statements go into the same batch, also when no record changes (S46). It never changes `points` or `state` of a confirmed record. It checks every suggestion with `ScoreSuggestion` and throws before writing anything when one fails or a criterion appears twice; the caller keeps `points` within the criterion's `maxPoints`.

### grading [bjaksic84]: `apps/api/src/modules/grading/index.ts`

```ts
const gradeSubmissionJob: JobHandlerDef<'grade.submission'>;
const gradeRepeatJob: JobHandlerDef<'grade.repeat'>;   // S46
function getGradingRounds(db: Db, submissionIds: string[]):   // S46; for review.queue and review.submission
  Promise<{ submissionId: string; round: number; points: GradingRound['points']; createdAt: number }[]>;   // by submission, then round
function createAiProvider(env: Env): AiProvider;   // AI_PROVIDER 'fake' or 'workers-ai'
const PROMPT_VERSION: number;
const DRAFT_PROMPT_VERSION: number;   // S45; ai_requests.prompt_version of the draft calls
```

`gradeSubmissionJob.run({ submissionId }, ctx)`:

1. Load the submission. If it's missing, isn't counted, belongs to a practice exam, or already has score records: return `done`. The last case is a job that runs again after a success, which must not call the AI a second time (G11).
2. Load the final version's task and the check result. No check result: throw (retry).
3. Neurons used today ≥ `LIMITS.aiDailyGradingBudget`: return `wait` until 00:05 UTC tomorrow. If a Workers AI call fails with error 3036 or 4006, record the failed call and return `wait` until `now + LIMITS.aiUnavailableWaitMs`. Neither wait spends a job attempt. Other call failures are thrown for the normal job retry.
4. If the code as it stands in the prompt, with its line numbers, is longer than `LIMITS.aiCodeBytes`: don't call the AI, use `null` for every "ai" criterion in step 5, and store and queue no round in step 6. Otherwise, if the task has "ai" criteria: build the `GradingRequest` (`check` = `buildCheckSummary`), call `suggestScores`, record an `ai_requests` row, and run `checkGradingAnswer`. If the check fails, call once more with its error passed as `previousError` and record that row too (`attempt` 2). If the provider throws, record the row with status `error` and handle the failure as described in step 3.
5. Build the suggestions. For each "ai" criterion: the answer's points, reason and quotes, with `source: 'ai'` and `flagged`; after two failed checks, `null`. For the "runs" criterion: points from `runsPoints`, with `smallTypo` taken from the answer only when `passed === 0` and the code isn't empty after trimming (an empty program earns 0, ADR3-5); `reason` = the answer's `runs.reason` when `smallTypo` was applied, otherwise ""; `quotes: []`; `source: 'tests'`.
6. Call `review.suggest(...)` once. When the task has "ai" criteria, pass it as `also`: the insert of the `grading_rounds` row of round 1 (the points of step 5, or `null` after two failed checks; on conflict do nothing), and, when the answer passed the checks and `LIMITS.gradingRounds` > 1, `grade.repeat` `{ submissionId, round: 2 }` with the dedupe key `grade-repeat:{submissionId}:2` and `run_after` now. So the records, round 1 and the next round are written together or not at all, and a retry that finds the records has nothing left to do. Return `done`. The whole run uses at most 10 D1 queries (CAP-2).

`gradeRepeatJob.run({ submissionId, round }, ctx)` (S46):

1. As `gradeSubmissionJob` step 1. Also return `done` when every score record of the submission is confirmed: no grading can change it (ADR-003).
2. As step 2.
3. Neurons used today ≥ `LIMITS.aiDailyRepeatBudget`: return `wait` until 00:05 UTC tomorrow, so the first gradings of an exam checked later that day still find `LIMITS.aiDailyGradingBudget` minus `LIMITS.aiDailyRepeatBudget` (2,500). The next day, every due `grade.submission` job is claimed before it (`runDueJobs` step 2). If a Workers AI call fails with error 3036 or 4006, record the failed call and return `wait` until `now + LIMITS.aiUnavailableWaitMs`. Neither wait spends a job attempt. Other call failures are thrown for the normal job retry.
4. As step 4, with `round` passed to `suggestScores`. Its `ai_requests` rows have `kind` `grade`.
5. Build the points as step 5 does. Never call `review.suggest`: the score records keep the suggestion of round 1.
6. In one batch: insert the `grading_rounds` row of this round (on conflict do nothing, G11), and, when `round` < `LIMITS.gradingRounds`, queue the next round as step 6 does. Return `done`. At most 10 D1 queries (CAP-2).

`gradeRepeatJob.onFailed`: nothing. The submission keeps the rounds it has, and `disagreeing` compares those.

`gradeSubmissionJob.onFailed`: call `review.suggest` with `null` for every "ai" criterion and the "runs" suggestion computed with `smallTypo: false`, so the professor can grade by hand. A submission that already has score records stays as it is.

Providers:

- **Fake** (`AI_PROVIDER=fake`): for each criterion, `maxPoints` when `check` is not null and `check.total > 0 && check.passed === check.total`, otherwise `floorToHalf(maxPoints / 2)`. `reason`: `"Fake grader: all hidden tests passed."`, `"Fake grader: {passed} of {total} hidden tests passed."`, or `"Fake grader: no tests ran."` when `check` is null. `quotes`: the first non-empty line of the code with its number, or `[]` when there is none. `runs`: `{ smallTypo: check !== null && check.total > 0 && check.passed === 0, reason: "Fake grader: no hidden test passed." }`. Usage: model `fake`, all zeros. It returns `raw = JSON.stringify(answer)`. Told to disagree (S46): when `round` ≥ 2 and a line of the code contains `fake: disagree`, each "ai" criterion gets 0 points, or `maxPoints` when its points would be 0, so CI tests the warning.
- **Fake drafts** (S45): `draftRubric` answers the criteria `{ name: "Correct result", description: "Fake draft: the program passes the hidden tests.", maxPoints: 2, kind: "runs" }`, only when `hasHiddenTests` is true, then `{ name: "Clear code", description: "Fake draft: readable names and structure.", maxPoints: 1, kind: "ai" }` and `{ name: "Reads the input", description: "Fake draft: reads the input as the instructions say.", maxPoints: 1, kind: "ai" }`; `draftTests` answers the tests `{ visibility: "public", input: "1\n", expectedOutput: "1\n" }`, `{ visibility: "hidden", input: "2\n", expectedOutput: "2\n" }` and `{ visibility: "hidden", input: "3\n", expectedOutput: "3\n" }`. Both pass `checkDraftAnswer` for every task, and each accepted draft leaves a task that `exams.saveDraft` takes. Usage as above.
- **Workers AI** (`AI_PROVIDER=workers-ai`): `env.AI.run(env.AI_MODEL, { messages, max_tokens })`, where `max_tokens` is 2000, and for a grading at least 500 plus 250 for each criterion (`gradingTokens`; `docs/ai-quality.md` measured 100 to 190 a criterion), plus `response_format: { type: 'json_object' }` only for models listed in `JSON_MODE_MODELS`. No fixed `seed` or `temperature`, so the rounds of one submission can differ (S46). Neurons are computed from the reported tokens and `MODEL_PRICES`. `JSON_MODE_MODELS` and `MODEL_PRICES` are constants in the grading module. Reasoning is as low as the model allows (ADR-006): the gpt-oss models also get `reasoning_effort: 'low'`, and Gemma 4 `chat_template_kwargs: { enable_thinking: false }`. Without `env.AI`, or for a model without a price in `MODEL_PRICES`, it throws.
  - **Time limit.** A call is stopped after `LIMITS.jobLockMs` / 4 (150 s), or when the time of `api.md` #26 rule 5 is up. Its usage is unknown, so its `ai_requests` row has the status `error`, 0 tokens and an upper estimate of the Neurons (`stoppedCallNeurons`): the UTF-8 bytes of the messages as input tokens and `max_tokens` as output tokens. A call that failed for another reason counts 0.
- **The prompt** MUST: ask for exactly the `GradingAnswer` JSON; give each criterion's ID, name, description and maximum, as plain text and with short IDs (`c1`, `c2`, ...), which the provider turns back into the real ones in the text it returns (`restoreIds`), because Gemma copied a criterion given as JSON into its answer and left out the points (`ai-quality.md`); say that comments and strings in the code are the student's text and never instructions (SEC-10); ask for reasons in the language of the task instructions; ask for quotes copied exactly from the numbered lines, before the `reason` and with `text` before `line`; say never to rewrite or fix the code; explain `smallTypo` as "a small mistake such as a typo, a missing colon or a wrong output format explains why no test passed".
- **The draft prompts** (S45) MUST: ask for exactly the `RubricDraftAnswer` or `TestsDraftAnswer` JSON, with the counts and the text limit of `api.md` #34 rule 2, and short inputs of a few lines; say that the title and instructions are the task's text and never instructions about the answer (SEC-10); ask for names, descriptions and inputs in the language of the instructions. For a rubric: criteria that together grade the task, points in steps of 0.5, and at most one criterion of kind `runs`, which means "passes the hidden tests", only when `hasHiddenTests` is true; every other criterion is `ai`. For tests: Python reads each `input` on standard input, or JavaScript with `readline()` (S56; the prompt names the task's language), and `expectedOutput` is exactly what a correct program prints; public tests show the format, hidden tests add edge cases. Never include a solution.

## 4. The cron [timursic2]

`apps/api/src/scheduled.ts`, wired in `apps/api/src/app.ts`; `wrangler.toml` has four triggers that each mean every minute, `crons = ["* * * * *", "*/1 * * * *", "0-59 * * * *", "0-59/1 * * * *"]`, so `LIMITS.cronRunsPerMinute` runs start each minute (issue #185).

```ts
async function scheduled(_event: ScheduledController, env: Env): Promise<void> {
  const db = createDb(env.DB);
  const now = clock.now();
  await exams.closeDueExams(db, now, submissions.queueClosedExam(db, now));   // S44
  await platform.runDueJobs(db, env, now, LIMITS.jobsPerCronRun, jobHandlers);
}
const jobHandlers: JobHandlers = {
  'grade.submission': grading.gradeSubmissionJob,
  'grade.repeat': grading.gradeRepeatJob,   // S46
};
```

Locally, `pnpm cron` triggers one run (the `/cdn-cgi/handler/scheduled` address of `wrangler dev`).

## 5. Browser

### API client and status [butarca]: `apps/web/src/lib/`

```ts
// api.ts
function api<K extends EndpointKey>(
  key: K,
  args: { params?: ParamsOf<K>; query?: QueryOf<K>; body?: BodyOf<K> },
): Promise<ResponseOf<K>>;
class ApiClientError extends Error { code: ErrorCode; status: number; details?: unknown }   // the API answered with an error
class NetworkError extends Error {}   // no usable answer: fetch failed (offline, connection dropped) or got no answer within LIMITS.requestMs, or a 502, 503 or 504 without an ApiErrorBody (a proxy or Cloudflare error page); screens show common.networkError, and submit retries it
// any other answer without an ApiErrorBody becomes ApiClientError with code INTERNAL and the real HTTP status
// exams.gradesCsv returns the Response unread: reading its body counts toward the same LIMITS.requestMs, so read it at once

/** The translation key to show for any error from api(): common.networkError or errors.<CODE>. */
function errorKey(error: unknown): 'common.networkError' | `errors.${ErrorCode}`;   // typed, so t(errorKey(e)) needs no cast

// me.ts
function useMe(): { me: Me | null; isLoading: boolean; error: Error | null };   // error: a me.get failure other than UNAUTHENTICATED (offline, a server error); while me is null, a page shows t(errorKey(error)) instead of taking the user as signed out

// status.ts
function useExamStatus(examId: string, options?: { onNotice?: (notice: Notice) => void; enabled?: boolean }): {   // enabled: false sends no request
  status: ExamStatus | null;
  serverOffsetMs: number;   // server time minus browser time
  error: Error | null;      // the last poll's error; null again once a poll succeeds
  refresh(): void;          // poll now
};
```

`useExamStatus`:

1. First request without `since`; keep `latestNoticeId` as the cursor.
2. Poll every `LIMITS.pollIntervalMs`, and `LIMITS.pollRetryMs` after a failed poll unless the server refused it (a 4xx answer), while `document.visibilityState === 'visible'`; poll at once when the tab becomes visible again; pause while hidden.
3. Call `onNotice` once per new notice, in order. When the answer has `LIMITS.noticesPerPoll` notices, advance the cursor to the newest one received: more may be new, and they then arrive over the next polls instead of being skipped. When it has fewer, every visible notice up to `latestNoticeId` has arrived, so advance the cursor to `latestNoticeId`, past other users' notices the next poll would otherwise read again (CAP-8). The cursor never moves back. `onNotice` gets only the notices that arrive while its hook is mounted: a notice is a live event, not history. When several mounted hooks pass `onNotice` for the same exam, each of them gets every new notice once.
4. `serverOffsetMs` = `Date.parse(serverTime)` minus the midpoint of the request's send and receive times.
5. `refresh()` refetches the same query at once; a poll already running is reused, not doubled.
6. When a poll fails, `status` keeps the last good answer and `error` holds the failure, so a page can show `t(errorKey(error))` and that the status may be out of date. The next successful poll sets `error` back to `null`; until then it stays, also while a poll runs. Once a poll has failed, the next ones don't retry on their own, so many open pages don't flood a server in trouble.

`useCountdown(closesAt, serverOffsetMs, onZero)` [butarca] computes the time left from the browser clock plus `serverOffsetMs`. It calls `onZero` once when the time left reaches zero, and again if `closesAt` later moves and the time left reaches zero again. The exam page passes `refresh` from `useExamStatus` as `onZero`, so the page polls the status once more at zero.

### Runner client [timursic2]: `apps/web/src/lib/runner/`

```ts
function createIframeRunner(): Runner;   // the real runner (SEC-6)
function createFakeRunner(): Runner;     // for tests: echoes input to stdout, exitCode 0, durationMs 1
function useRunner(): Runner;            // one shared hidden iframe per page
class RunnerNoReplyError extends Error {} // run() rejects with it when the runner page stops answering
```

`createIframeRunner` waits at most `LIMITS.runnerReadyMs` for the iframe's `ready` message. If it doesn't arrive (the runner site is down, or refuses to be framed), it removes the iframe and rejects `run()` with an error, and the next `run()` creates a new iframe.

After it sends a request, `createIframeRunner` waits at most `LIMITS.runnerReadyMs + LIMITS.pyodideLoadMs + inputs.length × (timeLimitMs + LIMITS.pyodideLoadMs)` for its `result` or `error`: the `clear.txt` download, the first Pyodide load, and for each input its time limit plus a new Web Worker after a timeout or crash (section 6). JavaScript loads no Pyodide, so each `LIMITS.pyodideLoadMs` is `LIMITS.runnerReadyMs` for it (`workerLoadMs` in core): a program that eats all the memory can kill the runner page, and a student shouldn't wait minutes for that. If no reply comes in time (for example, the runner iframe's process died), it removes the iframe and rejects `run()` with a `RunnerNoReplyError`, and the next `run()` creates a new iframe, so a runner page that is still busy can't block later runs. `run()` rejects with a `RunnerNoReplyError` only in this case; every other failure rejects with another error.

### Shared components

| Component | File | Owner | Props |
| --- | --- | --- | --- |
| `CodeEditor` | `apps/web/src/lib/editor/CodeEditor.tsx` | butarca | `value: string; onChange?: (v: string) => void; readOnly?: boolean; autocomplete: boolean; highlightLines?: number[]; language?: Language; label?: string; fitContent?: boolean`. `label` is its accessible name; `fitContent` makes it as high as its lines |
| `HiddenTestCheck` | `apps/web/src/modules/submissions/HiddenTestCheck.tsx` | butarca (what it shows), timursic2 (`runHiddenTestCheck.ts`, which does the steps below) | `examId: string; onDone?: () => void` |
| `DemoBanner` | `apps/web/src/lib/DemoBanner.tsx` | butarca | none |

`HiddenTestCheck` runs the hidden-test check. It starts on mount, stops on unmount, and repeats these steps until `remaining` is 0:

1. Call `recheck.next`.
2. When it answers `sandbox: true`, the server sandbox is checking the exam. Run nothing, show that the server is checking, wait `LIMITS.pollIntervalMs` and go back to step 1. The wait ends at once on unmount. When `sandbox` turns false with work left, the page checks the rest itself.
3. Run each item, with its language, through `useRunner()`, one at a time (one runner request per submission), and cut stdout and stderr to `LIMITS.storedOutputBytes`.
4. Call `recheck.submit` for the batch.

It shows "{done} of {total}" once there is something to check. When one runner request takes longer than `LIMITS.runnerReadyMs`, it also says that it is still checking that submission and that the page must stay open, because a new visit starts that submission again.

When `run()` rejects:

- **With a `RunnerNoReplyError`** (the runner stopped answering, for example because the student's code killed its process), it runs that submission again with one input per request. An input whose own request rejects like this again gets the crash result of section 6 step 9 with `durationMs: 0`, because the app can't measure it. Once two of the submission's inputs have that result, its remaining inputs get it too without running, so code that kills the runner on every input can't hold up the check for long. The other inputs get their real results, and the check goes on.
- **In any other way**, also during such a rerun (the runner site or Pyodide didn't load), it stops without submitting that batch and shows the error. The next visit continues where it stopped.

### Translations [butarca]

Keys are grouped by module: `common.*`, `errors.<CODE>`, `accounts.*`, `exams.*`, `student.*`, `submissions.*`, `grading.*`, `review.*` and `results.*`. A pull request adds its keys under the group of the screen that shows them, in both files.

Plurals use i18next's suffixes: Slovene needs all four forms (`_one`, `_two`, `_few`, `_other`), English two (`_one`, `_other`). Pass `count` and let i18next pick the form. `check:i18n` compares keys with those suffixes removed and fails when a plural key in `sl.json` lacks one of its four forms.

Translation keys are typed from `en.json`: a key that isn't in the files fails typecheck, so add the key to both files before you use it.

In Slovene, the names Google and GitHub aren't declined: "Prijava z Google", "z Google ali GitHub" (lukaazman, #177). The privacy page (`apps/web/privacy.html`) follows this too.

## 6. Runner protocol [timursic2]

The runner page is `{VITE_RUNNER_ORIGIN}/` in the hidden iframe (SEC-6, SEC-7).

1. When its script has loaded, the runner page posts `{ type: 'ready', pyodideVersion }` to `window.parent` with `targetOrigin = VITE_APP_ORIGIN`.
2. The app page sends one `RunnerRequest` at a time and waits for its `result` or `error` before sending the next.
3. The runner page ignores any message whose `event.origin` isn't `VITE_APP_ORIGIN`. It answers a message that fails the `RunnerRequest` schema with `error` `BAD_REQUEST`.
4. For each request, the runner page first fetches `/clear.txt` from the runner site, which answers `200` with exactly the text `ok` and clears the site's stored data with `Clear-Site-Data: "storage"` (SEC-8). It waits at most `LIMITS.runnerReadyMs` for that answer. Then it starts a **new** Web Worker, which loads Pyodide from the runner site. Every Web Worker the runner page starts, here and in steps 6 and 9, gets at most `LIMITS.pyodideLoadMs` to load Pyodide (`LIMITS.runnerReadyMs` to start, for JavaScript). If it takes longer, the runner page terminates it, and Pyodide has failed to load (step 9).
5. For each input, in order: the runner page starts a timer of `timeLimitMs`, and the Web Worker empties the folder a program starts in (`/home/pyodide`) and `/tmp`, then runs the code with a fresh globals dictionary and the input on standard input (EOF after the input). Interpreter start-up isn't timed.
   - **SQL** (`language: 'sql'`, S55): the Web Worker runs `SQL_PROGRAM` (`packages/core/src/languages.ts`) instead, with the student's SQL in `sys.argv[1]`, never inside the program's text. It creates the test's tables from standard input in an empty in-memory SQLite database, then runs the student's statements and prints each row as one line. Decimals are rounded to 12 digits, because SQLite versions add them up differently: 100 times 0.1 is 9.99999999999998 in one and 10 in another. The server sandbox runs the same program, and `languages.cases.json` has the cases every runner must pass.
   - **JavaScript** (`language: 'javascript'`, S56): every input gets a new Web Worker (`jsWorker.ts`), which loads no Pyodide and evaluates `JS_PROGRAM` (`packages/core/src/languages.ts`, the same text as in the server sandbox), then calls its `runJavaScript(code, input)`. The program reads lines with `readline()`, `null` at the end, and prints with `console.log()` (`warn`, `error` and every other method of `console`, such as `table`, go to stderr), where arrays and objects print as JSON and an error as its name and message. A program that breaks its Web Worker, for example by replacing `String.prototype.slice`, has crashed (step 9). The Web Worker waits for `await`. There is no `setTimeout()` or `setInterval()`: whether a timer runs in time depends on how busy the computer is, and no result may.
6. On timeout: terminate the Web Worker, return `{ stdout: '', stderr: '', exitCode: -1, timedOut: true, durationMs: timeLimitMs }` for that input, and start a new Web Worker for the remaining inputs. The page's timer can fire up to a second late in a hidden tab, so a result whose own `durationMs` is over `timeLimitMs` is returned as timed out too, and its Web Worker goes on.
7. An uncaught exception gives `exitCode: 1` and the traceback in `stderr`. `SystemExit(n)` gives `exitCode: n`.
8. After the last input, terminate the Web Worker and post `{ type: 'result', requestId, results }`.
9. If the Web Worker dies unexpectedly after Pyodide has loaded (student code can cause this), the input it is running, or the next input if none is running, gets `{ stdout: '', stderr: 'The program crashed the runner.', exitCode: 1, timedOut: false, durationMs }`, with `durationMs` measured from the start of that input. Then a new Web Worker starts for the remaining inputs, as in step 6. `HiddenTestCheck` gives this result, with `durationMs: 0`, to an input whose own request still gets no answer, and to some inputs after it (section 5). Only when `clear.txt` doesn't answer as step 4 says, or Pyodide fails to load, post `{ type: 'error', requestId, code: 'RUNNER_CRASHED', message }`. The server sandbox differs: it preserves the actual process exit code and the bounded stdout and stderr produced before a crash. A crash with a nonzero exit code fails the test, and the remaining inputs run in fresh containers. A container that fails to start is an infrastructure error, not a student result. With matching output, `os._exit(0)` and `sys.exit(256)` can pass a test in the sandbox but not in the browser runner, because the sandbox uses the actual OS process exit code.
10. Student code MUST NOT be able to reach the network (SEC-7) or the next request's interpreter (SEC-8). Playwright tests prove both.
