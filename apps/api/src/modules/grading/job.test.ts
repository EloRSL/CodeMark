import {
  GradingRequest,
  LIMITS,
  type ExamContent,
  type LateDecision,
  type StoredTestResult,
} from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createDb } from '../../db/client';
import {
  examVersions,
  exams,
  hiddenResults,
  jobs,
  scoreHistory,
  scoreRecords,
  submissions,
  users,
} from '../../db/schema';
import { createAiProvider, gradeRepeatJob, gradeSubmissionJob, PROMPT_VERSION } from './index';
import { aiRequests, gradingRounds } from './schema';
import { stoppedCallNeurons } from './workersAi';

const db = createDb(env.DB);
const T = Date.parse('2026-12-01T10:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// docs/demo-data.md, "Sum of digits"
const EXAM = id(103);
const TASK = id(201);
const READS = id(301);
const LOOP = id(302);
const NEGATIVE = id(303);
const RUNS = id(304);
const HIDDEN = [
  { id: id(403), input: '9999\n', expectedOutput: '36\n' },
  { id: id(404), input: '-45\n', expectedOutput: '9\n' },
  { id: id(405), input: '100000\n', expectedOutput: '1\n' },
];
const CRITERIA = [READS, LOOP, NEGATIVE, RUNS];

const ana = 'n = int(input())\nprint(sum(int(d) for d in str(abs(n))))\n';
const bor = 'n = int(input())\ntotal = 0\nfor d in str(n):\n    total += int(d)\nprint(total)\n';
const cvetka =
  'n = int(input())\ntotal = 0\nfor d in str(abs(n))\n    total += int(d)\nprint(total)\n';

const task = (criteria = ['ai', 'ai', 'ai', 'runs'] as const) => ({
  id: TASK,
  title: 'Sum of digits',
  instructions:
    'Read an integer n from standard input and print the sum of its digits. For a negative number, use its absolute value.',
  tips: '`abs()` and `str()` can help.',
  starterCode: 'n = int(input())\n',
  timeLimitMs: 2000,
  criteria: [
    { id: READS, name: 'Reads the input correctly', description: '', maxPoints: 1 },
    { id: LOOP, name: 'Uses a loop over the digits', description: '', maxPoints: 2 },
    { id: NEGATIVE, name: 'Handles negative numbers', description: '', maxPoints: 1 },
    { id: RUNS, name: 'Runs', description: '', maxPoints: 3 },
  ]
    .slice(0, criteria.length)
    .map((c, i) => ({ ...c, kind: criteria[i]! })),
  tests: [
    { id: id(401), visibility: 'public' as const, input: '123\n', expectedOutput: '6\n' },
    ...HIDDEN.map((t) => ({ ...t, visibility: 'hidden' as const })),
  ],
});

async function seedExam(
  options: { practice?: boolean; snapshot?: ExamContent; studentTaskIds?: string[] } = {},
) {
  const snapshot = options.snapshot ?? { schemaVersion: 1, tasks: [task()] };
  await db.insert(exams).values({
    id: EXAM,
    title: 'Closed exam',
    joinCode: 'CLOSED-2026',
    opensAt: T - 3 * 3_600_000,
    closesAt: options.practice ? null : T - 3_600_000,
    phase: 'published',
    practice: options.practice ?? false,
    settings: {
      scale: 'percent',
      thresholds: { '6': 50, '7': 60, '8': 70, '9': 80, '10': 90 },
      autocomplete: false,
    },
    draft: snapshot,
    currentVersion: 1,
    closedAt: options.practice ? null : T - 3_600_000 + 60_000,
    createdBy: id(1),
    createdAt: T - 4 * 3_600_000,
    updatedAt: T - 4 * 3_600_000,
  });
  await db.insert(examVersions).values({
    examId: EXAM,
    version: 1,
    snapshot,
    // getCountedSubmissions reads the task IDs from the student view
    studentView: {
      schemaVersion: 1,
      tasks: (options.studentTaskIds ?? snapshot.tasks.map((t) => t.id)).map((id) => ({ id })),
    } as never,
    note: '',
    createdAt: T - 4 * 3_600_000,
  });
}

let student = '';
async function addSubmission(
  n: number,
  code: string,
  options: { arrivedAt?: number; late?: boolean; lateDecision?: LateDecision | null } = {},
) {
  await db.insert(submissions).values({
    id: id(n),
    examId: EXAM,
    taskId: TASK,
    studentId: student,
    version: 1,
    code,
    sha256: '0'.repeat(64),
    arrivedAt: options.arrivedAt ?? T - 2 * 3_600_000,
    late: options.late ?? false,
    lateDecision: options.lateDecision ?? null,
    retryKey: id(n + 1000),
  });
  return id(n);
}

/** passed[i] for hidden test i; a failing test fails with a ValueError. */
async function addCheck(submissionId: string, passed: boolean[]) {
  const results: StoredTestResult[] = passed.map((p, i) => ({
    testId: HIDDEN[i]!.id,
    passed: p,
    timedOut: false,
    exitCode: p ? 0 : 1,
    stdout: p ? HIDDEN[i]!.expectedOutput : '',
    stderr: p ? '' : 'ValueError: invalid literal',
    durationMs: 5,
  }));
  await db.insert(hiddenResults).values({
    submissionId,
    version: 1,
    results,
    passed: passed.filter(Boolean).length,
    total: passed.length,
    checkedBy: id(1),
    createdAt: T - 600_000,
  });
}

const ctx = (now = T) => ({ db, env, now, attempt: 1 });
const run = (submissionId: string, now = T) => gradeSubmissionJob.run({ submissionId }, ctx(now));
const recordsOf = (submissionId: string) =>
  db
    .select()
    .from(scoreRecords)
    .where(eq(scoreRecords.submissionId, submissionId))
    .orderBy(asc(scoreRecords.criterionId));
const aiRows = () => db.select().from(aiRequests).orderBy(asc(aiRequests.attempt));
const usage = { model: 'fake', inputTokens: 0, outputTokens: 0, neurons: 0 };

beforeEach(async () => {
  for (const table of [
    exams,
    examVersions,
    submissions,
    hiddenResults,
    aiRequests,
    gradingRounds,
    jobs,
  ]) {
    await db.delete(table);
  }
  await db.delete(scoreRecords);
  await db.delete(scoreHistory);
  student = (await db.select().from(users).where(eq(users.role, 'student')).get())!.id;
});
afterEach(() => vi.restoreAllMocks());

describe('gradeSubmissionJob', () => {
  it.each([
    ['Ana', ana, [true, true, true], [1, 2, 1, 3], ''],
    ['Bor', bor, [true, false, true], [0.5, 1, 0.5, 2], ''],
    [
      'Cvetka',
      cvetka,
      [false, false, false],
      [0.5, 1, 0.5, 1],
      'Fake grader: no hidden test passed.',
    ],
  ])(
    'suggests the Gate 1 scores for %s with the AI fake',
    async (_name, code, passed, points, runsReason) => {
      await seedExam();
      const submissionId = await addSubmission(1, code);
      await addCheck(submissionId, passed);

      expect(await run(submissionId)).toEqual({ kind: 'done' });

      const records = await recordsOf(submissionId);
      expect(records.map((r) => r.criterionId)).toEqual(CRITERIA);
      expect(records.map((r) => r.suggestedPoints)).toEqual(points);
      expect(records.every((r) => r.state === 'suggested' && r.flagged === false)).toBe(true);
      const [row] = await aiRows();
      expect(records.slice(0, 3).map((r) => [r.source, r.quotes, r.aiRequestId])).toEqual(
        Array(3).fill(['ai', [{ line: 1, text: 'n = int(input())' }], row!.id]),
      );
      expect(records[3]).toMatchObject({ source: 'tests', quotes: [], reason: runsReason });
      expect(await aiRows()).toEqual([
        expect.objectContaining({
          examId: EXAM,
          submissionId,
          kind: 'grade',
          model: 'fake',
          promptVersion: PROMPT_VERSION,
          attempt: 1,
          neurons: 0,
          status: 'ok',
          error: null,
          createdAt: T,
        }),
      ]);
    },
  );

  it('adds no records and makes no AI call when it runs twice', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    await run(submissionId);
    const records = await recordsOf(submissionId);
    const history = await db.select().from(scoreHistory);

    expect(await run(submissionId, T + 60_000)).toEqual({ kind: 'done' });

    expect(await recordsOf(submissionId)).toEqual(records);
    expect(await db.select().from(scoreHistory)).toEqual(history);
    expect(await aiRows()).toHaveLength(1);
  });

  it.each([
    ['a newer on-time submission exists', { arrivedAt: T - 1_000 }],
    ['it is late and waits for a decision', { late: true }],
    ['it is late and rejected', { late: true, lateDecision: 'rejected' as const }],
  ])('skips a submission that is not counted: %s', async (_case, options) => {
    await seedExam();
    const older = await addSubmission(1, ana);
    const newer = await addSubmission(2, bor, options);
    await addCheck(older, [true, true, true]);
    await addCheck(newer, [true, false, true]);
    const skipped = 'arrivedAt' in options ? older : newer;

    expect(await run(skipped)).toEqual({ kind: 'done' });

    expect(await recordsOf(skipped)).toEqual([]);
    expect(await aiRows()).toEqual([]);
  });

  it('grades the later insert of two submissions from the same millisecond', async () => {
    await seedExam();
    const first = await addSubmission(1, ana, { arrivedAt: T - 1_000 });
    const second = await addSubmission(2, bor, { arrivedAt: T - 1_000 });
    await addCheck(first, [true, true, true]);
    await addCheck(second, [true, false, true]);

    await run(first);
    await run(second);

    expect(await recordsOf(first)).toEqual([]);
    expect((await recordsOf(second)).map((r) => r.suggestedPoints)).toEqual([0.5, 1, 0.5, 2]);
  });

  it('leaves the records alone when onFailed runs after a success', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    await run(submissionId);
    const records = await recordsOf(submissionId);

    await gradeSubmissionJob.onFailed!({ submissionId }, { ...ctx(), attempt: 5 });

    expect(await recordsOf(submissionId)).toEqual(records);
  });

  it('grades an accepted late submission instead of the on-time one', async () => {
    await seedExam();
    await addSubmission(1, ana);
    const late = await addSubmission(2, bor, {
      arrivedAt: T - 1_000,
      late: true,
      lateDecision: 'accepted',
    });
    await addCheck(late, [true, false, true]);

    await run(late);

    expect((await recordsOf(late)).map((r) => r.suggestedPoints)).toEqual([0.5, 1, 0.5, 2]);
  });

  it('skips a missing submission and a practice exam submission', async () => {
    expect(await run(id(9))).toEqual({ kind: 'done' });

    await seedExam({ practice: true });
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    expect(await run(submissionId)).toEqual({ kind: 'done' });

    expect(await db.select().from(scoreRecords)).toEqual([]);
    expect(await aiRows()).toEqual([]);
  });

  it('throws when the submission has no check result, so the job retries', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);

    await expect(run(submissionId)).rejects.toThrow(/check result/);
    expect(await aiRows()).toEqual([]);
  });

  it('waits until 00:05 UTC tomorrow when the grading budget is used today', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    const spent = (neurons: number, createdAt: number, n: number) => ({
      id: id(900 + n),
      examId: EXAM,
      submissionId: null,
      kind: 'trial' as const,
      model: 'fake',
      promptVersion: PROMPT_VERSION,
      attempt: 1,
      inputTokens: 0,
      outputTokens: 0,
      neurons,
      status: 'ok' as const,
      error: null,
      latencyMs: 1,
      createdAt,
    });
    const midnight = Date.parse('2026-12-01T00:00:00Z');
    await db.insert(aiRequests).values([spent(5_000, midnight - 1, 1), spent(8_999, midnight, 2)]);

    expect(await run(submissionId)).toEqual({ kind: 'done' });

    await db.delete(scoreRecords);
    await db.insert(aiRequests).values(spent(1, T, 3));
    expect(await run(submissionId)).toEqual({
      kind: 'wait',
      runAfter: Date.parse('2026-12-02T00:05:00Z'),
    });
    expect(await recordsOf(submissionId)).toEqual([]);
  });

  it('retries once with the error attached after a bad answer', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    const provider = createAiProvider(env);
    const fake = provider.suggestScores.bind(provider);
    let t = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const call = vi
      .spyOn(provider, 'suggestScores')
      .mockImplementation(async (...args) => {
        t += 300;
        return fake(...args);
      })
      .mockImplementationOnce(async () => {
        t += 250;
        return { raw: 'I think it is fine.', usage };
      });

    await run(submissionId);

    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1]![1]).toBe('The answer is not valid JSON.');
    const rows = await aiRows();
    expect(rows.map((r) => [r.attempt, r.status, r.error, r.latencyMs])).toEqual([
      [1, 'invalid', 'The answer is not valid JSON.', 250],
      [2, 'ok', null, 300],
    ]);
    const records = await recordsOf(submissionId);
    expect(records.map((r) => r.suggestedPoints)).toEqual([1, 2, 1, 3]);
    expect(records[0]!.aiRequestId).toBe(rows[1]!.id);
  });

  it('leaves the "ai" criteria for manual grading after two bad answers', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    vi.spyOn(createAiProvider(env), 'suggestScores').mockResolvedValue({ raw: '{}', usage });

    expect(await run(submissionId)).toEqual({ kind: 'done' });

    const records = await recordsOf(submissionId);
    expect(records.map((r) => [r.suggestedPoints, r.source])).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [2, 'tests'],
    ]);
    const rows = await aiRows();
    expect(rows.map((r) => [r.attempt, r.status])).toEqual([
      [1, 'invalid'],
      [2, 'invalid'],
    ]);
    // every record points to the last call the AI answered, also after two bad answers
    expect(records.map((r) => r.aiRequestId)).toEqual(Array(4).fill(rows[1]!.id));
  });

  it.each([
    ['fake', 'fake'],
    ['workers-ai', env.AI_MODEL],
  ])('records the failed call of %s and throws when the AI fails', async (name, model) => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    const provider = createAiProvider(env);
    Object.assign(provider, { name });
    onTestFinished(() => void Object.assign(provider, { name: 'fake' }));
    let t = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    vi.spyOn(provider, 'suggestScores').mockImplementation(async () => {
      t += 250;
      throw new Error('AI is down');
    });

    await expect(run(submissionId)).rejects.toThrow('AI is down');

    expect(
      (await aiRows()).map((r) => [
        r.attempt,
        r.status,
        r.error,
        r.model,
        r.latencyMs,
        r.inputTokens,
        r.outputTokens,
        r.neurons,
      ]),
    ).toEqual([[1, 'error', 'AI is down', model, 250, 0, 0, 0]]);
    expect(await recordsOf(submissionId)).toEqual([]);
  });
  it('throws other Workers AI errors for the normal job retry', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);

    const message = '3040: Capacity temporarily exceeded';
    const error = new Error(message);
    const aiRun = vi.fn().mockRejectedValue(error);
    const workersAi = {
      ...env,
      AI_PROVIDER: 'workers-ai',
      AI: { run: aiRun } as unknown as Env['AI'],
    };

    await expect(
      gradeSubmissionJob.run({ submissionId }, { ...ctx(T), env: workersAi }),
    ).rejects.toBe(error);

    expect(aiRun).toHaveBeenCalledTimes(1);
    expect(await recordsOf(submissionId)).toEqual([]);
    expect(await aiRows()).toEqual([
      expect.objectContaining({
        submissionId,
        kind: 'grade',
        attempt: 1,
        status: 'error',
        error: message,
        neurons: 0,
      }),
    ]);
  });
  it.each([
    '3036: Workers AI temporarily unavailable',
    '4006: Workers AI temporarily unavailable',
    'AiError: 3036: Workers AI temporarily unavailable',
    'AiError: 4006: Workers AI temporarily unavailable',
  ])('waits one hour after Workers AI error %s', async (message) => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    const aiRun = vi.fn().mockRejectedValue(new Error(message));
    const workersAi = {
      ...env,
      AI_PROVIDER: 'workers-ai',
      AI: { run: aiRun } as unknown as Env['AI'],
    };

    expect(await gradeSubmissionJob.run({ submissionId }, { ...ctx(T), env: workersAi })).toEqual({
      kind: 'wait',
      runAfter: T + 3_600_000,
    });

    expect(aiRun).toHaveBeenCalledTimes(1);
    expect(await recordsOf(submissionId)).toEqual([]);
    expect(await aiRows()).toEqual([
      expect.objectContaining({
        submissionId,
        kind: 'grade',
        attempt: 1,
        status: 'error',
        error: message,
        neurons: 0,
      }),
    ]);
  });
  it.each([
    ['an empty program', '  \n', [false, false, false], 0],
    ['code that passes a test', bor, [true, false, true], 2],
  ])('ignores smallTypo from the AI for %s', async (_case, code, passed, points) => {
    await seedExam();
    const submissionId = await addSubmission(1, code);
    await addCheck(submissionId, passed);
    const provider = createAiProvider(env);
    const fake = provider.suggestScores.bind(provider);
    vi.spyOn(provider, 'suggestScores').mockImplementation(async (request) => {
      const reply = await fake(request);
      const answer = JSON.parse(reply.raw);
      return {
        ...reply,
        raw: JSON.stringify({ ...answer, runs: { ...answer.runs, smallTypo: true } }),
      };
    });

    await run(submissionId);

    expect((await recordsOf(submissionId))[3]).toMatchObject({
      suggestedPoints: points,
      reason: '',
    });
  });

  it('grades a task without "ai" criteria without calling the AI', async () => {
    await seedExam({
      snapshot: {
        schemaVersion: 1,
        tasks: [{ ...task(), criteria: [{ ...task().criteria[3]! }] }],
      },
    });
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);

    await run(submissionId);

    const records = await recordsOf(submissionId);
    expect(records.map((r) => [r.criterionId, r.suggestedPoints])).toEqual([[RUNS, 2]]);
    expect(await aiRows()).toEqual([]);
    // the rerun reads "already graded" from the aggregate over zero ai_requests rows
    expect(await run(submissionId, T + 60_000)).toEqual({ kind: 'done' });
    expect(await recordsOf(submissionId)).toEqual(records);
  });

  // 1 KB of empty lines takes 7 KB with its line numbers, so the text for the AI counts, not the code;
  // in bytes, because no token is shorter than one
  it.each([
    ['one character too long', 'x'.repeat(LIMITS.aiCodeBytes - 2), 0],
    ['letters of three bytes', '語'.repeat(LIMITS.aiCodeBytes / 2), 0],
    ['a few KB of empty lines', '\n'.repeat(4000), 0],
    // 20,000 bytes with the line number, 29,998 once the prompt has put its spaces in
    ['marks the prompt makes longer', `x${'<|'.repeat(LIMITS.aiCodeBytes / 2 - 2)}`, 0],
    ['as long as it may be', 'x'.repeat(LIMITS.aiCodeBytes - 3), 1],
  ])('asks the AI only about code that is short enough: %s', async (_case, code, calls) => {
    await seedExam();
    const submissionId = await addSubmission(1, code);
    await addCheck(submissionId, [true, false, true]);

    expect(await run(submissionId)).toEqual({ kind: 'done' });

    expect(await aiRows()).toHaveLength(calls);
    const records = await recordsOf(submissionId);
    expect(records.map((r) => r.suggestedPoints !== null)).toEqual([
      !!calls,
      !!calls,
      !!calls,
      true,
    ]);
    expect(records[3]).toMatchObject({ suggestedPoints: 2, source: 'tests' });
    // left for manual grading, so nothing repeats it either
    expect(await db.select().from(jobs)).toHaveLength(calls);
    expect(await db.select().from(gradingRounds)).toHaveLength(calls);
  });

  it('throws when a counted task is missing from the final snapshot', async () => {
    await seedExam({
      snapshot: { schemaVersion: 1, tasks: [{ ...task(), id: id(299) }] },
      studentTaskIds: [TASK],
    });
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);

    await expect(run(submissionId)).rejects.toThrow(/isn't in the final snapshot/);
    expect(await aiRows()).toEqual([]);
  });

  it('uses at most 10 D1 queries in a run with two AI calls (CAP-2)', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);
    vi.spyOn(createAiProvider(env), 'suggestScores').mockResolvedValueOnce({ raw: '{}', usage });
    // drizzle prepares every statement, batched ones too; a batch is one query
    let queries = 0;
    const d1 = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') {
          return (query: string) => (queries++, target.prepare(query));
        }
        if (key === 'batch') {
          return (statements: D1PreparedStatement[]) => {
            queries += 1 - statements.length;
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });

    await gradeSubmissionJob.run({ submissionId }, { ...ctx(), db: createDb(d1) });

    expect(await aiRows()).toHaveLength(2);
    expect(await recordsOf(submissionId)).toHaveLength(4);
    expect(queries).toBeLessThanOrEqual(10);
  });

  it('sends no personal data, test input or expected output to the AI', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    const call = vi.spyOn(createAiProvider(env), 'suggestScores');

    await run(submissionId);

    const request = call.mock.calls[0]![0];
    expect(GradingRequest.parse(request)).toEqual(request);
    const sent = JSON.stringify(request);
    const user = (await db.select().from(users).where(eq(users.id, student)).get())!;
    const secrets = [user.id, user.name, user.email, user.enrolmentNo, submissionId, EXAM];
    for (const t of HIDDEN) secrets.push(JSON.stringify(t.input), JSON.stringify(t.expectedOutput));
    for (const secret of secrets.filter((s): s is string => !!s)) {
      expect(sent).not.toContain(secret.replace(/^"|"$/g, ''));
    }
  });
});

describe('gradeSubmissionJob.onFailed', () => {
  it('leaves the "ai" criteria for manual grading and ignores smallTypo', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, cvetka);
    await addCheck(submissionId, [false, false, false]);

    await gradeSubmissionJob.onFailed!({ submissionId }, { ...ctx(), attempt: 5 });

    expect((await recordsOf(submissionId)).map((r) => [r.suggestedPoints, r.source])).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [0, 'tests'],
    ]);
    expect(await aiRows()).toEqual([]);
  });

  it('records the Neurons of each Workers AI call', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    const answer = {
      criteria: [READS, LOOP, NEGATIVE].map((criterionId, i) => ({
        criterionId,
        points: i / 2,
        reason: `reason ${i}`,
        quotes: [],
      })),
      runs: { smallTypo: false, reason: '' },
    };
    const reply = (content: string, prompt_tokens: number, completion_tokens: number) => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens, completion_tokens },
    });
    const aiRun = vi
      .fn()
      .mockResolvedValueOnce(reply('no JSON', 1000, 200))
      .mockResolvedValueOnce(reply(JSON.stringify(answer), 1100, 300));
    const workersAi = {
      ...env,
      AI_PROVIDER: 'workers-ai',
      AI: { run: aiRun } as unknown as Env['AI'],
    };
    await gradeSubmissionJob.run({ submissionId }, { ...ctx(T), env: workersAi });

    expect(
      (await aiRows()).map((r) => [r.status, r.inputTokens, r.outputTokens, r.neurons]),
    ).toEqual([
      ['invalid', 1000, 200, 14.5456],
      ['ok', 1100, 300, 18.182],
    ]);
    expect(aiRun.mock.calls[1]![1].messages[1].content).toContain('The answer is not valid JSON.');
    expect((await recordsOf(submissionId)).map((r) => r.suggestedPoints)).toEqual([0, 0.5, 1, 2]);
  });

  it('records an upper estimate for a Workers AI call stopped after 150 s, and retries', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    const aiRun = vi.fn().mockReturnValue(new Promise(() => {}));
    const workersAi = {
      ...env,
      AI_PROVIDER: 'workers-ai',
      AI: { run: aiRun } as unknown as Env['AI'],
    };
    const run = gradeSubmissionJob
      .run({ submissionId }, { ...ctx(T), env: workersAi })
      .catch((error: unknown) => error);
    await vi.waitFor(() => expect(aiRun).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(LIMITS.jobLockMs / 4);

    expect(await run).toBeInstanceOf(Error); // the job runs again later
    const neurons = stoppedCallNeurons(env.AI_MODEL, aiRun.mock.calls[0]![1].messages);
    expect(neurons).toBeGreaterThan(0);
    expect(
      (await aiRows()).map((r) => [r.status, r.inputTokens, r.outputTokens, r.neurons]),
    ).toEqual([['error', 0, 0, neurons]]);
  });
});

const roundsOf = (submissionId: string) =>
  db
    .select()
    .from(gradingRounds)
    .where(eq(gradingRounds.submissionId, submissionId))
    .orderBy(asc(gradingRounds.round));
const queued = () =>
  db
    .select({
      type: jobs.type,
      payload: jobs.payload,
      dedupeKey: jobs.dedupeKey,
      runAfter: jobs.runAfter,
    })
    .from(jobs);
const points = (...values: number[]) =>
  CRITERIA.map((criterionId, i) => ({ criterionId, points: values[i]! }));

describe('gradeSubmissionJob: round 1 (S46)', () => {
  it('stores round 1 and queues round 2 together with the records', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);

    await run(submissionId);

    const [row] = await aiRows();
    expect(await roundsOf(submissionId)).toEqual([
      expect.objectContaining({
        round: 1,
        points: points(0.5, 1, 0.5, 2),
        aiRequestId: row!.id,
        createdAt: T,
      }),
    ]);
    expect(await queued()).toEqual([
      {
        type: 'grade.repeat',
        payload: { submissionId, round: 2 },
        dedupeKey: `grade-repeat:${submissionId}:2`,
        runAfter: T,
      },
    ]);
    // a second run finds the records and writes nothing more
    await run(submissionId, T + 60_000);
    expect(await roundsOf(submissionId)).toHaveLength(1);
    expect(await queued()).toHaveLength(1);
  });

  it('stores a failed round 1 and queues no repeat after two bad answers', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    vi.spyOn(createAiProvider(env), 'suggestScores').mockResolvedValue({ raw: '{}', usage });

    await run(submissionId);

    const [, second] = await aiRows();
    expect(await roundsOf(submissionId)).toEqual([
      expect.objectContaining({ round: 1, points: null, aiRequestId: second!.id }),
    ]);
    expect(await queued()).toEqual([]);
  });

  it('stores no round for a task without "ai" criteria', async () => {
    await seedExam({
      snapshot: {
        schemaVersion: 1,
        tasks: [{ ...task(), criteria: [{ ...task().criteria[3]! }] }],
      },
    });
    const submissionId = await addSubmission(1, ana);
    await addCheck(submissionId, [true, true, true]);

    await run(submissionId);

    expect(await recordsOf(submissionId)).toHaveLength(1);
    expect(await roundsOf(submissionId)).toEqual([]);
    expect(await queued()).toEqual([]);
  });

  it('stores nothing when the batch fails, so the retry grades again', async () => {
    await seedExam();
    const submissionId = await addSubmission(1, bor);
    await addCheck(submissionId, [true, false, true]);
    vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('D1 is full'));

    await expect(run(submissionId)).rejects.toThrow('D1 is full');

    expect(await recordsOf(submissionId)).toEqual([]);
    expect(await roundsOf(submissionId)).toEqual([]);
    expect(await queued()).toEqual([]);
  });
});

describe('gradeRepeatJob (S46)', () => {
  const repeat = (submissionId: string, round: number, now = T) =>
    gradeRepeatJob.run({ submissionId, round }, ctx(now));

  /** Ana's submission graded once, with a line that tells the fake to disagree in a repeat. */
  async function gradedOnce() {
    await seedExam();
    const submissionId = await addSubmission(1, `${ana}# fake: disagree\n`);
    await addCheck(submissionId, [true, true, true]);
    await run(submissionId);
    await db.delete(jobs);
    return submissionId;
  }

  it.each([3036, 4006])('waits one hour after Workers AI error %i', async (code) => {
    const submissionId = await gradedOnce();
    const records = await recordsOf(submissionId);
    const rounds = await roundsOf(submissionId);
    const history = await db.select().from(scoreHistory);
    const now = T + 60_000;

    const message = `AiError: ${code}: Workers AI temporarily unavailable`;
    const aiRun = vi.fn().mockRejectedValue(new Error(message));
    const workersAi = {
      ...env,
      AI_PROVIDER: 'workers-ai',
      AI: { run: aiRun } as unknown as Env['AI'],
    };

    expect(
      await gradeRepeatJob.run({ submissionId, round: 2 }, { ...ctx(now), env: workersAi }),
    ).toEqual({
      kind: 'wait',
      runAfter: now + LIMITS.aiUnavailableWaitMs,
    });

    expect(aiRun).toHaveBeenCalledTimes(1);
    expect(await recordsOf(submissionId)).toEqual(records);
    expect(await roundsOf(submissionId)).toEqual(rounds);
    expect(await db.select().from(scoreHistory)).toEqual(history);
    expect(await queued()).toEqual([]);

    expect(await aiRows()).toHaveLength(2);
    expect(await aiRows()).toContainEqual(
      expect.objectContaining({
        submissionId,
        kind: 'grade',
        status: 'error',
        error: message,
        neurons: 0,
        createdAt: now,
      }),
    );
  });

  it('grades again, stores the round and queues the next, and leaves the records alone', async () => {
    const submissionId = await gradedOnce();
    const records = await recordsOf(submissionId);
    const history = await db.select().from(scoreHistory);
    const ai = vi.spyOn(createAiProvider(env), 'suggestScores');

    expect(await repeat(submissionId, 2, T + 60_000)).toEqual({ kind: 'done' });

    expect(ai.mock.calls.map((c) => c[2])).toEqual([2]);
    const rows = await aiRows();
    expect(rows.map((r) => [r.kind, r.submissionId, r.createdAt])).toEqual([
      ['grade', submissionId, T],
      ['grade', submissionId, T + 60_000],
    ]);
    // the fake disagrees: 0 where round 1 gave the maximum; "runs" keeps the tests' points
    expect((await roundsOf(submissionId)).map((r) => [r.round, r.points, r.aiRequestId])).toEqual([
      [1, points(1, 2, 1, 3), rows[0]!.id],
      [2, points(0, 0, 0, 3), rows[1]!.id],
    ]);
    expect(await queued()).toEqual([
      {
        type: 'grade.repeat',
        payload: { submissionId, round: 3 },
        dedupeKey: `grade-repeat:${submissionId}:3`,
        runAfter: T + 60_000,
      },
    ]);
    expect(await recordsOf(submissionId)).toEqual(records);
    expect(await db.select().from(scoreHistory)).toEqual(history);
  });

  it('queues nothing after the last round', async () => {
    const submissionId = await gradedOnce();
    expect(await repeat(submissionId, LIMITS.gradingRounds)).toEqual({ kind: 'done' });
    expect((await roundsOf(submissionId)).map((r) => r.round)).toEqual([1, LIMITS.gradingRounds]);
    expect(await queued()).toEqual([]);
  });

  it('adds no second row or job when it runs twice with the same payload (G11)', async () => {
    const submissionId = await gradedOnce();
    await repeat(submissionId, 2);
    const [, round2] = await roundsOf(submissionId);

    const ai = vi.spyOn(createAiProvider(env), 'suggestScores');

    expect(await repeat(submissionId, 2, T + 60_000)).toEqual({ kind: 'done' });

    expect(ai).not.toHaveBeenCalled(); // nothing left to pay for
    expect((await roundsOf(submissionId))[1]).toEqual(round2);
    expect(await queued()).toHaveLength(1);
  });

  it('stores a failed round after two bad answers and queues no further round', async () => {
    const submissionId = await gradedOnce();
    vi.spyOn(createAiProvider(env), 'suggestScores').mockResolvedValue({ raw: '{}', usage });

    await repeat(submissionId, 2);

    const rows = await aiRows();
    expect((await roundsOf(submissionId))[1]).toMatchObject({
      round: 2,
      points: null,
      aiRequestId: rows.at(-1)!.id,
    });
    expect(await queued()).toEqual([]);
  });

  it('throws when the AI fails, after recording the call, and stores nothing', async () => {
    const submissionId = await gradedOnce();
    vi.spyOn(createAiProvider(env), 'suggestScores').mockRejectedValue(new Error('3040: Capacity'));

    await expect(repeat(submissionId, 2)).rejects.toThrow('3040: Capacity');

    expect((await aiRows()).at(-1)).toMatchObject({
      kind: 'grade',
      status: 'error',
      error: '3040: Capacity',
    });
    expect(await roundsOf(submissionId)).toHaveLength(1);
    expect(await queued()).toEqual([]);
  });

  it('stops once every record is confirmed, so a confirmed score never changes (ADR-003)', async () => {
    const submissionId = await gradedOnce();
    const [first, ...rest] = await recordsOf(submissionId);
    for (const r of rest) {
      await db.update(scoreRecords).set({ state: 'confirmed' }).where(eq(scoreRecords.id, r.id));
    }
    const ai = vi.spyOn(createAiProvider(env), 'suggestScores');

    await repeat(submissionId, 2); // one record still open: it grades
    expect(ai).toHaveBeenCalledTimes(1);

    await db.update(scoreRecords).set({ state: 'confirmed' }).where(eq(scoreRecords.id, first!.id));
    expect(await repeat(submissionId, 3)).toEqual({ kind: 'done' });
    expect(ai).toHaveBeenCalledTimes(1);
    expect((await roundsOf(submissionId)).map((r) => r.round)).toEqual([1, 2]);
  });

  it("waits until 00:05 UTC tomorrow once today's Neurons reach the repeat budget", async () => {
    const submissionId = await gradedOnce();
    const spent = (neurons: number, createdAt: number) => ({
      id: crypto.randomUUID(),
      examId: EXAM,
      submissionId: null,
      kind: 'grade' as const,
      model: 'fake',
      promptVersion: PROMPT_VERSION,
      attempt: 1,
      inputTokens: 0,
      outputTokens: 0,
      neurons,
      status: 'ok' as const,
      error: null,
      latencyMs: 1,
      createdAt,
    });
    const midnight = Date.parse('2026-12-01T00:00:00Z');
    await db
      .insert(aiRequests)
      .values([spent(5_000, midnight - 1), spent(LIMITS.aiDailyRepeatBudget - 1, midnight)]);
    expect(await repeat(submissionId, 2)).toEqual({ kind: 'done' });

    await db.insert(aiRequests).values(spent(1, T));
    expect(await repeat(submissionId, 3)).toEqual({
      kind: 'wait',
      runAfter: Date.parse('2026-12-02T00:05:00Z'),
    });
    expect((await roundsOf(submissionId)).map((r) => r.round)).toEqual([1, 2]);
  });

  it('skips a missing submission and one that is no longer counted', async () => {
    const submissionId = await gradedOnce();
    expect(await repeat(id(999), 2)).toEqual({ kind: 'done' });
    await addSubmission(2, bor, { arrivedAt: T - 1_000 }); // a newer submission counts instead
    expect(await repeat(submissionId, 2)).toEqual({ kind: 'done' });
    expect(await roundsOf(submissionId)).toHaveLength(1);
  });

  it('throws without a check result, and for a task without "ai" criteria (G21)', async () => {
    await seedExam();
    const unchecked = await addSubmission(1, ana);
    await expect(repeat(unchecked, 2)).rejects.toThrow(/check result/);

    await db.delete(exams);
    await db.delete(examVersions);
    await seedExam({
      snapshot: {
        schemaVersion: 1,
        tasks: [{ ...task(), criteria: [{ ...task().criteria[3]! }] }],
      },
    });
    await addCheck(unchecked, [true, true, true]);
    await run(unchecked);
    await expect(repeat(unchecked, 2)).rejects.toThrow(/no "ai" criterion/);
  });

  it('uses at most 10 D1 queries in a run with two AI calls (CAP-2)', async () => {
    const submissionId = await gradedOnce();
    vi.spyOn(createAiProvider(env), 'suggestScores').mockResolvedValueOnce({ raw: '{}', usage });
    let queries = 0;
    const d1 = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') return (query: string) => (queries++, target.prepare(query));
        if (key === 'batch') {
          return (statements: D1PreparedStatement[]) => {
            queries += 1 - statements.length;
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });

    await gradeRepeatJob.run({ submissionId, round: 2 }, { ...ctx(), db: createDb(d1) });

    expect((await aiRows()).filter((r) => r.createdAt === T)).toHaveLength(3);
    expect(await roundsOf(submissionId)).toHaveLength(2);
    expect(queries).toBeLessThanOrEqual(10);
  });
});
