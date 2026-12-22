import { env } from 'cloudflare:workers';
import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  LIMITS,
  RecheckBatch,
  RecheckSubmitResponse,
  type CheckedOutput,
  type ExamContent,
  type LateDecision,
} from '@codemark/contracts';
import { buildStudentView, expectNoHiddenData } from '@codemark/core';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import {
  examMembers,
  examVersions,
  exams,
  hiddenResults,
  jobs,
  submissions,
} from '../../db/schema';
import { clock } from '../../platform/clock';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;
const CLOSED = T0 + 2 * HOUR;

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let student: Client;
let outsider: Client;

beforeAll(async () => {
  professor = await signIn('professor');
  student = await signIn('student1');
  outsider = await signIn('student3');
});
afterEach(() => clock.set(null));

const HIDDEN = [
  { id: crypto.randomUUID(), input: 'SECRET1\n', expectedOutput: 'ANSWER1\n' },
  { id: crypto.randomUUID(), input: 'SECRET2\n', expectedOutput: 'ANSWER2\n' },
];
const content = (taskId: string, hidden = HIDDEN): ExamContent => ({
  schemaVersion: 1,
  tasks: [
    {
      id: taskId,
      title: 'Echo',
      instructions: 'Print the answer',
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria: [
        { id: crypto.randomUUID(), name: 'Runs', description: '', maxPoints: 3, kind: 'runs' },
      ],
      tests: [
        { id: crypto.randomUUID(), visibility: 'public', input: '1\n', expectedOutput: '1\n' },
        ...hidden.map((t) => ({ ...t, visibility: 'hidden' as const })),
      ],
    },
  ],
});

/**
 * An exam that opens at T0 and closes at T0 + 1 hour, with versions 1 and 2 of one task; with
 * `otherTasks`, a task with other hidden tests comes before it and another after it.
 */
async function makeExam(options: { phase?: 'published' | 'released'; otherTasks?: boolean } = {}) {
  const examId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const snapshot = content(taskId);
  if (options.otherTasks) {
    const other = () =>
      content(
        crypto.randomUUID(),
        HIDDEN.map((t) => ({ ...t, id: crypto.randomUUID() })),
      ).tasks[0]!;
    snapshot.tasks.unshift(other());
    snapshot.tasks.push(other());
  }
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'Recheck',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: T0 + HOUR,
      phase: options.phase ?? 'published',
      practice: false,
      settings: DEFAULT_SETTINGS,
      draft: snapshot,
      currentVersion: 2,
      closedAt: T0 + HOUR + LIMITS.graceMs,
      releasedAt: options.phase === 'released' ? CLOSED : null,
      createdBy: professor.me.id,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examMembers).values([
      { examId, userId: professor.me.id, role: 'professor', enrolmentNo: null, joinedAt: T0 },
      { examId, userId: student.me.id, role: 'student', enrolmentNo: '63240001', joinedAt: T0 },
    ]),
    ...[1, 2].map((version) =>
      db.insert(examVersions).values({
        examId,
        version,
        snapshot,
        studentView: buildStudentView(snapshot),
        note: '',
        createdAt: T0 - HOUR,
      }),
    ),
  ]);
  return { examId, taskId };
}

async function addSubmission(
  examId: string,
  taskId: string,
  options: { arrivedAt?: number; late?: boolean; lateDecision?: LateDecision } = {},
) {
  const id = crypto.randomUUID();
  await db.insert(submissions).values({
    id,
    examId,
    taskId,
    studentId: student.me.id,
    version: 1,
    code: 'print(input())',
    sha256: '0'.repeat(64),
    arrivedAt: options.arrivedAt ?? T0 + 600_000,
    late: options.late ?? false,
    lateDecision: options.lateDecision ?? null,
    retryKey: crypto.randomUUID(),
  });
  return id;
}

const output = (testId: string, stdout: string, more: Partial<CheckedOutput> = {}) => ({
  testId,
  stdout,
  stderr: '',
  exitCode: 0,
  timedOut: false,
  durationMs: 12,
  ...more,
});
const goodOutputs = () => [output(HIDDEN[0]!.id, 'ANSWER1'), output(HIDDEN[1]!.id, 'ANSWER2\n')];
const result = (submissionId: string, outputs = goodOutputs(), version = 2) => ({
  submissionId,
  version,
  outputs,
});
const send = (examId: string, results: unknown[], client = professor) =>
  client.request('POST', `/exams/${examId}/recheck`, { results });
const errorOf = async (res: Response) => {
  const { code, message } = ApiErrorBody.parse(await res.json()).error;
  return { status: res.status, code, message };
};
const checksOf = (ids: string[]) =>
  db.select().from(hiddenResults).where(inArray(hiddenResults.submissionId, ids));
const jobsOf = (ids: string[]) =>
  db
    .select()
    .from(jobs)
    .where(
      inArray(
        jobs.dedupeKey,
        ids.map((id) => `grade:${id}`),
      ),
    )
    .orderBy(asc(jobs.dedupeKey));

describe('recheck.submit', () => {
  it('stores each check result with its version and queues one grading job', async () => {
    const { examId, taskId } = await makeExam();
    const good = await addSubmission(examId, taskId);
    const other = await addSubmission(examId, crypto.randomUUID());
    clock.set(CLOSED);

    const failing = [
      output(HIDDEN[0]!.id, '', { exitCode: 1, stderr: 'ValueError: SECRET1' }),
      output(HIDDEN[1]!.id, 'ANSWER2', { timedOut: true, exitCode: -1 }),
    ];
    const res = await send(examId, [result(good), result(other, failing)]);

    expect(res.status).toBe(200);
    expect(RecheckSubmitResponse.parse(await res.json())).toEqual({
      stored: 1,
      gradingJobsQueued: 1,
    });
    expect(await checksOf([good])).toEqual([
      {
        submissionId: good,
        version: 2,
        results: goodOutputs().map((o) => ({ ...o, passed: true })),
        passed: 2,
        total: 2,
        checkedBy: professor.me.id,
        createdAt: CLOSED,
      },
    ]);
    expect(await jobsOf([good])).toEqual([
      expect.objectContaining({
        type: 'grade.submission',
        payload: { submissionId: good },
        status: 'queued',
        runAfter: CLOSED,
      }),
    ]);
  });

  it('compares each output with the comparison rule', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    await send(examId, [
      result(submissionId, [
        output(HIDDEN[0]!.id, '', { exitCode: 1, stderr: 'ValueError: SECRET1' }),
        output(HIDDEN[1]!.id, 'ANSWER2', { timedOut: true, exitCode: -1 }),
      ]),
    ]);

    const [check] = await checksOf([submissionId]);
    expect(check!.results.map((r) => r.passed)).toEqual([false, false]);
    expect([check!.passed, check!.total]).toEqual([0, 2]);
  });

  it('stores and queues nothing for a result that is already stored', async () => {
    const { examId, taskId } = await makeExam({ phase: 'released' });
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);
    await send(examId, [result(submissionId)]);
    const [first] = await checksOf([submissionId]);
    await db.delete(jobs).where(eq(jobs.dedupeKey, `grade:${submissionId}`));

    clock.set(CLOSED + HOUR);
    const again = await send(examId, [
      result(submissionId, [output(HIDDEN[0]!.id, 'wrong'), output(HIDDEN[1]!.id, 'wrong')]),
    ]);

    expect(await again.json()).toEqual({ stored: 0, gradingJobsQueued: 0 });
    expect(await checksOf([submissionId])).toEqual([first]);
    expect(await jobsOf([submissionId])).toEqual([]);
  });

  it('counts a result once when the same request arrives several times at once', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const answers = await Promise.all(
      [1, 2, 3, 4].map(async () =>
        RecheckSubmitResponse.parse(await (await send(examId, [result(submissionId)])).json()),
      ),
    );

    expect(answers.reduce((sum, a) => sum + a.stored, 0)).toBe(1);
    expect(answers.reduce((sum, a) => sum + a.gradingJobsQueued, 0)).toBe(1);
    expect(await checksOf([submissionId])).toHaveLength(1);
    expect(await jobsOf([submissionId])).toHaveLength(1);
  });

  it('stores a result for each counted submission in the request', async () => {
    const { examId, taskId } = await makeExam();
    const first = await addSubmission(examId, taskId);
    const second = await addSubmission(examId, taskId);
    await db
      .update(submissions)
      .set({ studentId: outsider.me.id })
      .where(eq(submissions.id, second));
    clock.set(CLOSED);

    const res = await send(examId, [result(first), result(second)]);

    expect(await res.json()).toEqual({ stored: 2, gradingJobsQueued: 2 });
    expect(await checksOf([first, second])).toHaveLength(2);
    expect(await jobsOf([first, second])).toHaveLength(2);
  });

  it('stores the first result when the request repeats a submission', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const wrong = [output(HIDDEN[0]!.id, 'wrong'), output(HIDDEN[1]!.id, 'wrong')];
    const res = await send(examId, [result(submissionId), result(submissionId, wrong)]);

    expect(await res.json()).toEqual({ stored: 1, gradingJobsQueued: 1 });
    const [check] = await checksOf([submissionId]);
    expect(check!.passed).toBe(2);
    expect(await jobsOf([submissionId])).toHaveLength(1);
  });

  it('stores only the later insert of two submissions from the same millisecond', async () => {
    const { examId, taskId } = await makeExam();
    const first = await addSubmission(examId, taskId);
    const second = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const res = await send(examId, [result(first), result(second)]);

    expect(await res.json()).toEqual({ stored: 1, gradingJobsQueued: 1 });
    expect((await checksOf([first, second])).map((c) => c.submissionId)).toEqual([second]);
  });

  it.each([
    ['a newer on-time submission exists', { arrivedAt: T0 + 900_000 }],
    ['an accepted late submission exists', { late: true, lateDecision: 'accepted' as const }],
  ])('skips a submission that is no longer counted: %s', async (_case, newer) => {
    const { examId, taskId } = await makeExam();
    const older = await addSubmission(examId, taskId);
    await addSubmission(examId, taskId, { arrivedAt: T0 + 2 * HOUR, ...newer });
    clock.set(CLOSED);

    expect(await (await send(examId, [result(older)])).json()).toEqual({
      stored: 0,
      gradingJobsQueued: 0,
    });
    expect(await checksOf([older])).toEqual([]);
  });

  it("checks the outputs against the hidden tests of the submission's own task", async () => {
    const { examId, taskId } = await makeExam({ otherTasks: true });
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    expect(await (await send(examId, [result(submissionId)])).json()).toEqual({
      stored: 1,
      gradingJobsQueued: 1,
    });
  });

  it('throws when a counted submission has a task outside the final version', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    // broken data: the final snapshot lost the task its student view still lists
    await db
      .update(examVersions)
      .set({ snapshot: content(crypto.randomUUID()) })
      .where(and(eq(examVersions.examId, examId), eq(examVersions.version, 2)));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => log.mockRestore());
    clock.set(CLOSED);

    expect(await errorOf(await send(examId, [result(submissionId)]))).toMatchObject({
      status: 500,
      code: 'INTERNAL',
    });
    expect(String(log.mock.calls[0]?.[1])).toContain(
      `counted submission ${submissionId} has a task outside the final version`,
    );
    expect(await checksOf([submissionId])).toEqual([]);
  });

  it('reads no more rows for a batch as the class grows (CAP-8)', async () => {
    clock.set(CLOSED);
    const older = new Map<string, string>();
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      method: 'POST',
      closed: true,
      path: (exam) => `/exams/${exam.examId}/recheck`,
      // student1's older submission of a task: the request reads their rows, then skips it
      setup: async (load, exam) => {
        const row = await load
          .select({ id: submissions.id })
          .from(submissions)
          .where(and(eq(submissions.examId, exam.examId), eq(submissions.studentId, student.me.id)))
          .orderBy(asc(submissions.arrivedAt))
          .get();
        if (!row) throw new Error('seedLoadExam gave student1 no submission');
        older.set(exam.examId, row.id);
      },
      body: (exam) => ({ results: [result(older.get(exam.examId)!, [], 1)] }),
    });
  });

  it("skips a result for another exam's submission", async () => {
    const { examId, taskId } = await makeExam();
    const other = await makeExam();
    // exam B's submission carries exam A's task ID, so the task lookup can't be what skips it
    const foreign = await addSubmission(other.examId, taskId);
    clock.set(CLOSED);

    expect(await (await send(examId, [result(foreign)])).json()).toEqual({
      stored: 0,
      gradingJobsQueued: 0,
    });
    expect(await checksOf([foreign])).toEqual([]);
    expect(await jobsOf([foreign])).toEqual([]);
  });

  const NOT_HIDDEN_TESTS = /^outputs of .+ are not the hidden tests of its task in order$/;
  it.each([
    ['an earlier version', (id: string) => result(id, goodOutputs(), 1), /^version 1 is not/],
    ['a missing test', (id: string) => result(id, goodOutputs().slice(0, 1)), NOT_HIDDEN_TESTS],
    [
      'tests in the wrong order',
      (id: string) => result(id, goodOutputs().reverse()),
      NOT_HIDDEN_TESTS,
    ],
    [
      'an extra test',
      (id: string) => result(id, [...goodOutputs(), output(crypto.randomUUID(), '')]),
      NOT_HIDDEN_TESTS,
    ],
  ])('answers BAD_REQUEST for %s and stores nothing', async (_case, make, message) => {
    const { examId, taskId } = await makeExam();
    const good = await addSubmission(examId, taskId);
    clock.set(CLOSED);
    const bad = await addSubmission(examId, taskId);
    await db.update(submissions).set({ studentId: outsider.me.id }).where(eq(submissions.id, bad));

    expect(await errorOf(await send(examId, [result(good), make(bad)]))).toEqual({
      status: 400,
      code: 'BAD_REQUEST',
      message: expect.stringMatching(message),
    });
    expect(await checksOf([good, bad])).toEqual([]);
    expect(await jobsOf([good, bad])).toEqual([]);
  });

  it('answers CONFLICT unless the exam is closed or released', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    await db.update(exams).set({ closedAt: null }).where(eq(exams.id, examId));
    clock.set(T0 + 1_800_000);

    expect(await errorOf(await send(examId, [result(submissionId)]))).toEqual({
      status: 409,
      code: 'CONFLICT',
      message: 'The exam is not closed or released',
    });
    expect(await checksOf([submissionId])).toEqual([]);
  });

  it('checks the caller: signed out, non-member and wrong role', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);
    const results = [result(submissionId)];

    const anonymous = await app.request(
      `/api/exams/${examId}/recheck`,
      { method: 'POST', headers: { Origin: env.APP_ORIGIN }, body: JSON.stringify({ results }) },
      env,
    );
    expect(await errorOf(anonymous)).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(await errorOf(await send(examId, results, outsider))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(await errorOf(await send(examId, results, student))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(await checksOf([submissionId])).toEqual([]);
  });

  it('sends a student no hidden input or expected output', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const res = await send(examId, [result(submissionId)], student);

    expect(res.status).toBe(403);
    const response = await res.json();
    const versions = await db.select().from(examVersions).where(eq(examVersions.examId, examId));
    expect(versions).toHaveLength(2);
    for (const version of versions) expectNoHiddenData(response, version.snapshot);
  });
});

describe('recheck.next', () => {
  it('returns only the final version hidden test inputs', async () => {
    const { examId, taskId } = await makeExam();
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);

    const body = await res.json();

    expect(body).toEqual({
      items: [
        {
          submissionId,
          version: 2,
          code: 'print(input())',
          timeLimitMs: LIMITS.timeLimitMs.default,
          tests: HIDDEN.map((test) => ({
            testId: test.id,
            input: test.input,
          })),
        },
      ],
      remaining: 0,
      sandbox: false,
    });

    expect(JSON.stringify(body)).not.toContain('expectedOutput');

    for (const test of HIDDEN) {
      expect(JSON.stringify(body)).not.toContain(test.expectedOutput.trim());
    }

    expect(RecheckBatch.parse(body)).toEqual(body);
  });

  it('gives each item its own code, task and time limit', async () => {
    const { examId, taskId } = await makeExam();
    const otherId = crypto.randomUUID();
    const otherTest = {
      id: crypto.randomUUID(),
      input: 'SECRET3\n',
      expectedOutput: 'ANSWER3\n',
    };
    const snapshot = content(taskId);
    snapshot.tasks.push({
      ...content(otherId, [otherTest]).tasks[0]!,
      timeLimitMs: 5000,
    });
    await db
      .update(examVersions)
      .set({ snapshot, studentView: buildStudentView(snapshot) })
      .where(and(eq(examVersions.examId, examId), eq(examVersions.version, 2)));

    const added = await addSubmission(examId, otherId, {
      arrivedAt: T0 + 1000,
    });
    const second = await addSubmission(examId, taskId, {
      arrivedAt: T0 + 2000,
    });

    // the oldest has the highest ID, so reading the codes by ID gives the other order
    const first = 'ffffffff-ffff-4fff-bfff-ffffffffffff';
    await db
      .update(submissions)
      .set({ id: first, code: 'print(1)' })
      .where(eq(submissions.id, added));

    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        {
          submissionId: first,
          version: 2,
          code: 'print(1)',
          timeLimitMs: 5000,
          tests: [{ testId: otherTest.id, input: otherTest.input }],
        },
        {
          submissionId: second,
          version: 2,
          code: 'print(input())',
          timeLimitMs: LIMITS.timeLimitMs.default,
          tests: HIDDEN.map((t) => ({ testId: t.id, input: t.input })),
        },
      ],
      remaining: 0,
      sandbox: false,
    });
  });

  it('returns an empty batch when there are no submissions', async () => {
    const { examId } = await makeExam();
    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], remaining: 0, sandbox: false });
  });

  it('limits the batch and skips checked submissions', async () => {
    const { examId, taskId } = await makeExam({ otherTasks: true });
    const secondStudent = await signIn('student2');

    await db.insert(examMembers).values({
      examId,
      userId: secondStudent.me.id,
      role: 'student',
      enrolmentNo: '63240002',
      joinedAt: T0,
    });
    const earlierSnapshot = content(taskId, [
      {
        id: crypto.randomUUID(),
        input: 'OLD_SECRET\n',
        expectedOutput: 'OLD_ANSWER\n',
      },
    ]);

    await db
      .update(examVersions)
      .set({
        snapshot: earlierSnapshot,
        studentView: buildStudentView(earlierSnapshot),
      })
      .where(and(eq(examVersions.examId, examId), eq(examVersions.version, 1)));

    const first = await addSubmission(examId, taskId, {
      arrivedAt: T0 + 1000,
    });

    const second = await addSubmission(examId, taskId, {
      arrivedAt: T0 + 2000,
    });

    await db
      .update(submissions)
      .set({ studentId: secondStudent.me.id })
      .where(eq(submissions.id, second));

    clock.set(CLOSED);

    const path = `/exams/${examId}/recheck?limit=1`;

    const before = await professor.request('GET', path);
    expect(before.status).toBe(200);

    const batch = RecheckBatch.parse(await before.json());

    expect(batch.items.map((item) => item.submissionId)).toEqual([first]);
    expect(batch.items[0]!.tests).toEqual(HIDDEN.map((t) => ({ testId: t.id, input: t.input })));
    expect(batch.remaining).toBe(1);

    const stored = await send(examId, [result(first)]);
    expect(stored.status).toBe(200);

    const after = await professor.request('GET', path);
    expect(after.status).toBe(200);

    const next = RecheckBatch.parse(await after.json());

    expect(next.items.map((item) => item.submissionId)).toEqual([second]);
    expect(next.remaining).toBe(0);
  });

  it('rejects requests before the exam closes', async () => {
    const { examId } = await makeExam();

    await db.update(exams).set({ closedAt: null }).where(eq(exams.id, examId));

    clock.set(T0 + 1000);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(await errorOf(res)).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    clock.set(T0 - 1000);

    const scheduled = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(await errorOf(scheduled)).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('denies access to students and non-members', async () => {
    const { examId, taskId } = await makeExam();
    await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const path = `/exams/${examId}/recheck`;

    const memberResponse = await student.request('GET', path);
    expect(memberResponse.status).toBe(403);

    const outsiderResponse = await outsider.request('GET', path);
    expect(outsiderResponse.status).toBe(404);

    for (const response of [memberResponse, outsiderResponse]) {
      const body = await response.text();

      for (const test of HIDDEN) {
        expect(body).not.toContain(test.input.trim());
        expect(body).not.toContain(test.expectedOutput.trim());
      }
    }
  });

  it('reads rows at most linearly as the exam grows (CAP-8)', async () => {
    clock.set(CLOSED);

    await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      closed: true,
      // check results for one task, so a read of every exam's results fails too
      setup: async (db, exam) => {
        await db.run(sql`INSERT INTO hidden_results
          (submission_id, version, results, passed, total, checked_by, created_at)
          SELECT id, 1, '[]', 0, 0, 'load', 0 FROM submissions
          WHERE exam_id = ${exam.examId} AND task_id = ${exam.taskIds[0]}`);
      },
      path: (exam) => `/exams/${exam.examId}/recheck`,
    });
  });

  it('allows recheck after results are released', async () => {
    const { examId, taskId } = await makeExam({ phase: 'released' });
    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);

    const batch = RecheckBatch.parse(await res.json());

    expect(batch.items.map((item) => item.submissionId)).toEqual([submissionId]);
    expect((await send(examId, [result(submissionId)])).status).toBe(200);

    const late = await addSubmission(examId, taskId, {
      arrivedAt: CLOSED,
      late: true,
      lateDecision: 'accepted',
    });

    const next = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(await next.json()).toMatchObject({
      items: [{ submissionId: late }],
      remaining: 0,
      sandbox: false,
    });
  });

  it('returns only the counted submission', async () => {
    const { examId, taskId } = await makeExam();

    await addSubmission(examId, taskId, {
      arrivedAt: T0 + 1000,
    });

    const latest = await addSubmission(examId, taskId, {
      arrivedAt: T0 + 2000,
    });

    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);

    const batch = RecheckBatch.parse(await res.json());

    expect(batch.items.map((item) => item.submissionId)).toEqual([latest]);
    expect(batch.remaining).toBe(0);
  });

  it('returns an empty tests array for a task without hidden tests', async () => {
    const { examId, taskId } = await makeExam();
    const snapshot = content(taskId, []);

    await db
      .update(examVersions)
      .set({
        snapshot,
        studentView: buildStudentView(snapshot),
      })
      .where(and(eq(examVersions.examId, examId), eq(examVersions.version, 2)));

    const submissionId = await addSubmission(examId, taskId);
    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        {
          submissionId,
          version: 2,
          code: 'print(input())',
          timeLimitMs: LIMITS.timeLimitMs.default,
          tests: [],
        },
      ],
      remaining: 0,
      sandbox: false,
    });
  });

  it('rejects unauthenticated callers', async () => {
    const { examId } = await makeExam();
    clock.set(CLOSED);

    const res = await app.request(
      `/api/exams/${examId}/recheck`,
      { method: 'GET', headers: { Origin: env.APP_ORIGIN } },
      env,
    );

    expect(await errorOf(res)).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it.each(['0', '11', 'abc'])('rejects invalid limit %s', async (limit) => {
    const { examId } = await makeExam();
    clock.set(CLOSED);

    const res = await professor.request('GET', `/exams/${examId}/recheck?limit=${limit}`);

    expect(await errorOf(res)).toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });
});
