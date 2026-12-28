import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  LIMITS,
  RecheckBatch,
  RecheckSubmitResponse,
  SandboxBatch,
  type ExamContent,
  type Language,
} from '@codemark/contracts';
import { buildStudentView } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCron, signIn } from '../../../test/client';
import { countRowsRead, seedLoadExam } from '../../../test/rows';
import { app } from '../../app';
import { createDb, type BatchItem, type Db } from '../../db/client';
import {
  examMembers,
  examVersions,
  exams,
  hiddenResults,
  jobs,
  sandboxQueue,
  sandboxStatus,
  submissions,
} from '../../db/schema';
import { clock } from '../../platform/clock';
import { nextSandbox, queueClosedExam, sandboxQueueQuery } from './sandbox';

// S44, api.md #36 and #37: the server sandbox's API side, and recheck.next's `sandbox` (#24 rule 5).

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;
const CLOSED = T0 + 2 * HOUR;
const SECRET = 'test-sandbox-secret-0123456789abcdef';
const sandboxEnv = { ...env, SANDBOX_SECRET: SECRET };

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let student: Client;

beforeAll(async () => {
  professor = await signIn('professor');
  student = await signIn('student1');
});
// one queue for every test: each starts from an empty one
beforeEach(async () => {
  await db.batch([db.delete(sandboxQueue), db.delete(sandboxStatus)]);
});
afterEach(() => clock.set(null));

const sandbox = (method: string, body?: unknown, base: Env = sandboxEnv, query = '') =>
  app.request(
    `/api/sandbox/recheck${query}`,
    {
      method,
      headers: { Authorization: `Bearer ${SECRET}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    base,
  );
const next = async (query = '') => {
  const res = await sandbox('GET', undefined, sandboxEnv, query);
  expect(res.status).toBe(200);
  return SandboxBatch.parse(await res.json());
};
const errorOf = async (res: Response) => ({
  status: res.status,
  code: ApiErrorBody.parse(await res.json()).error.code,
});
const queueRows = () => db.select().from(sandboxQueue).orderBy(asc(sandboxQueue.examId));
const seenUntil = async () => (await db.select().from(sandboxStatus).get())?.seenUntil;

/** Two tasks that differ in their time limit and number of hidden tests. */
function content(): ExamContent {
  const task = (timeLimitMs: number, hidden: number) => ({
    id: crypto.randomUUID(),
    title: `Task ${timeLimitMs}`,
    instructions: 'Print the answer',
    tips: '',
    starterCode: '',
    timeLimitMs,
    criteria: [
      {
        id: crypto.randomUUID(),
        name: 'Runs',
        description: '',
        maxPoints: 1,
        kind: 'runs' as const,
      },
    ],
    tests: [
      {
        id: crypto.randomUUID(),
        visibility: 'public' as const,
        input: 'P\n',
        expectedOutput: 'P\n',
      },
      ...Array.from({ length: hidden }, (_, i) => ({
        id: crypto.randomUUID(),
        visibility: 'hidden' as const,
        input: `SECRET${i}\n`,
        expectedOutput: `ANSWER${i}\n`,
      })),
    ],
  });
  return { schemaVersion: 1, tasks: [task(1000, 1), task(3000, 2)] };
}

/** A closed exam (released with `released`) whose student1 submitted each task once. */
async function makeExam(options: { released?: boolean; open?: boolean; language?: Language } = {}) {
  const examId = crypto.randomUUID();
  const snapshot = content();
  // the first task, whose submission is the older one
  if (options.language) snapshot.tasks[0]!.language = options.language;
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'Sandbox',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: options.open ? CLOSED + 10 * HOUR : T0 + HOUR,
      phase: options.released ? 'released' : 'published',
      practice: false,
      settings: DEFAULT_SETTINGS,
      draft: snapshot,
      currentVersion: 1,
      closedAt: options.open ? null : T0 + HOUR + LIMITS.graceMs,
      releasedAt: options.released ? CLOSED : null,
      createdBy: professor.me.id,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examMembers).values([
      { examId, userId: professor.me.id, role: 'professor', enrolmentNo: null, joinedAt: T0 },
      { examId, userId: student.me.id, role: 'student', enrolmentNo: '63240001', joinedAt: T0 },
    ]),
    db.insert(examVersions).values({
      examId,
      version: 1,
      snapshot,
      studentView: buildStudentView(snapshot),
      note: '',
      createdAt: T0 - HOUR,
    }),
  ]);
  const submissionIds = [];
  for (const [i, task] of snapshot.tasks.entries()) {
    const id = crypto.randomUUID();
    await db.insert(submissions).values({
      id,
      examId,
      taskId: task.id,
      studentId: student.me.id,
      version: 1,
      code: `print(${i})`,
      sha256: '0'.repeat(64),
      arrivedAt: T0 + (10 + i) * 60_000,
      late: false,
      lateDecision: null,
      retryKey: crypto.randomUUID(),
    });
    submissionIds.push(id);
  }
  return { examId, snapshot, submissionIds };
}

const queue = (examId: string, queuedAt: number, openBatches = 0) =>
  db.insert(sandboxQueue).values({ examId, queuedAt, openBatches });

/** The outputs the sandbox sends for one item: the right answers, so every test passes. */
const outputsOf = (item: SandboxBatch['items'][number]) =>
  item.tests.map((test) => ({
    testId: test.testId,
    stdout: test.input.replace('SECRET', 'ANSWER'),
    stderr: '',
    exitCode: 0,
    timedOut: false,
    durationMs: 5,
  }));
const resultsOf = (batch: SandboxBatch) =>
  batch.items.map((item) => ({
    submissionId: item.submissionId,
    version: item.version,
    outputs: outputsOf(item),
  }));

describe('sandbox.next', () => {
  it('answers no exam and keeps the browser waiting only sandboxSeenMs when the queue is empty', async () => {
    clock.set(CLOSED);
    expect(await next()).toEqual({ examId: null, items: [] });
    expect(await seenUntil()).toBe(CLOSED + LIMITS.sandboxSeenMs);
  });

  it("gives the oldest queued exam's unchecked submissions, with hidden inputs only", async () => {
    const older = await makeExam();
    const newer = await makeExam();
    await queue(newer.examId, CLOSED - 1000);
    await queue(older.examId, CLOSED - 2000);
    clock.set(CLOSED);

    const batch = await next();

    const [first, second] = older.snapshot.tasks;
    const hiddenOf = (task: typeof first) =>
      task!.tests
        .filter((t) => t.visibility === 'hidden')
        .map((t) => ({ testId: t.id, input: t.input }));
    expect(batch).toEqual({
      examId: older.examId,
      items: [
        {
          submissionId: older.submissionIds[0],
          version: 1,
          code: 'print(0)',
          timeLimitMs: 1000,
          tests: hiddenOf(first),
        },
        {
          submissionId: older.submissionIds[1],
          version: 1,
          code: 'print(1)',
          timeLimitMs: 3000,
          tests: hiddenOf(second),
        },
      ],
    });
    // no expected output and nothing about the student (SEC-2, SEC-14)
    const text = JSON.stringify(batch);
    expect(text).not.toContain('ANSWER');
    expect(text).not.toContain(student.me.id);
    expect(text).not.toContain('63240001');
    // the batch may take 1 × 1000 + 2 × 3000 ms in the sandbox, so the browser waits that too
    expect(await seenUntil()).toBe(CLOSED + LIMITS.sandboxSeenMs + 7000);
    expect((await queueRows()).find((r) => r.examId === older.examId)?.openBatches).toBe(1);
  });

  it('takes the smaller exam ID first when two exams were queued at the same time', async () => {
    const [a, b] = [await makeExam(), await makeExam()];
    await queue(a.examId, CLOSED - 1000);
    await queue(b.examId, CLOSED - 1000);
    clock.set(CLOSED);
    expect((await next()).examId).toBe([a.examId, b.examId].sort()[0]);
  });

  it(`gives at most LIMITS.recheckBatchSize (${LIMITS.recheckBatchSize}) items`, async () => {
    clock.set(CLOSED);
    const load = await seedLoadExam(db, { students: 4, perTask: 1, closed: true }); // 15 counted
    await queue(load.examId, CLOSED - 1000);
    expect((await next()).items).toHaveLength(LIMITS.recheckBatchSize);
  });

  it('takes a checked exam off the queue, and the sandbox then asks again at once', async () => {
    const { examId, submissionIds } = await makeExam({ released: true });
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    const batch = await next();
    expect(batch.items.map((i) => i.submissionId)).toEqual(submissionIds);
    expect((await sandbox('POST', { examId, results: resultsOf(batch) })).status).toBe(200);

    expect(await next()).toEqual({ examId, items: [] });
    expect(await queueRows()).toEqual([]);
    expect(await seenUntil()).toBe(CLOSED + LIMITS.sandboxSeenMs);
    expect(await next()).toEqual({ examId: null, items: [] });
  });

  it('keeps an exam whose late work was accepted while it was taken off', async () => {
    const { examId } = await makeExam();
    await queue(examId, CLOSED - 1000);
    await db.insert(hiddenResults).select(
      db
        .select({
          submissionId: submissions.id,
          version: sql<number>`1`.as('version'),
          results: sql<string>`'[]'`.as('results'),
          passed: sql<number>`0`.as('passed'),
          total: sql<number>`0`.as('total'),
          checkedBy: sql<null>`NULL`.as('checked_by'),
          createdAt: sql<number>`${CLOSED}`.as('created_at'),
        })
        .from(submissions)
        .where(eq(submissions.examId, examId)),
    );
    // a late decision queues the exam again between the read of the queue and the delete
    const raced = new Proxy(db, {
      get(target, key, receiver) {
        if (key === 'batch') {
          return async (statements: Parameters<Db['batch']>[0]) => {
            await sandboxQueueQuery(target, examId, CLOSED, sql`1`);
            return target.batch(statements);
          };
        }
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    expect(await nextSandbox(raced, CLOSED, ['python'])).toEqual({ examId, items: [] });
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED, openBatches: 0 }]);
  });

  it(`hands an exam to the browser once ${LIMITS.sandboxTries} batches of it did not come back`, async () => {
    const { examId } = await makeExam();
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    for (let i = 1; i <= LIMITS.sandboxTries; i++) {
      expect((await next()).items).toHaveLength(2); // the sandbox crashed on it each time
    }
    expect(await next()).toEqual({ examId, items: [] });
    expect(await queueRows()).toEqual([]);
  });

  it('leaves submissions in a language the sandbox did not name to the browser', async () => {
    const { examId, submissionIds } = await makeExam({ language: 'sql' });
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);

    const batch = await next(); // an older sandbox names no language: only Python
    expect(batch.items.map((i) => i.submissionId)).toEqual([submissionIds[1]]);
    expect((await sandbox('POST', { examId, results: resultsOf(batch) })).status).toBe(200);

    expect(await next()).toEqual({ examId, items: [] });
    expect(await queueRows()).toEqual([]);
    const res = await professor.request('GET', `/exams/${examId}/recheck`);
    const browser = RecheckBatch.parse(await res.json());
    expect(browser.sandbox).toBe(false);
    expect(browser.items).toMatchObject([{ submissionId: submissionIds[0], language: 'sql' }]);
  });

  it('gives SQL to a sandbox that names it', async () => {
    const { examId, submissionIds } = await makeExam({ language: 'sql' });
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    const { items } = await next('?languages=python,sql');
    expect(items.map((i) => i.submissionId)).toEqual(submissionIds);
    expect(items[0]!.language).toBe('sql');
    expect(items[1]).not.toHaveProperty('language');
  });

  it('fills the batch from the languages the sandbox named', async () => {
    clock.set(CLOSED);
    const load = await seedLoadExam(db, { students: 4, perTask: 1, closed: true });
    const version = eq(examVersions.examId, load.examId);
    const row = await db.select().from(examVersions).where(version).get();
    const { tasks } = row!.snapshot;
    // every task but one is SQL, so a batch cut first would lose Python submissions
    const snapshot = {
      ...row!.snapshot,
      tasks: tasks.map((task, i) => ({
        ...task,
        language: i === 0 ? undefined : ('sql' as const),
      })),
    };
    await db.update(examVersions).set({ snapshot }).where(version);
    await queue(load.examId, CLOSED - 1000);
    const python = (await next()).items;
    await db.update(sandboxQueue).set({ openBatches: 0 });
    const sql = (await next('?languages=sql')).items;
    const languages = (items: SandboxBatch['items']) => new Set(items.map((i) => i.language));
    expect(languages(python)).toEqual(new Set([undefined]));
    expect(languages(sql)).toEqual(new Set(['sql']));
    expect([python.length, sql.length]).toEqual([5, LIMITS.recheckBatchSize]);
  });

  it('throws for a queued exam that is not closed, which only broken data makes (G21)', async () => {
    const { examId } = await makeExam({ open: true });
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    await expect(nextSandbox(db, CLOSED, ['python'])).rejects.toThrow(
      `Exam ${examId} is on the sandbox's queue in state open`,
    );
  });

  it("reads only the queue's first row and that exam's rows (CAP-8)", async () => {
    clock.set(CLOSED);
    const read = async (examId: string) => {
      await db.delete(sandboxQueue);
      await queue(examId, CLOSED - 1000);
      const counted = countRowsRead(sandboxEnv);
      const res = await sandbox('GET', undefined, counted.env);
      expect(res.status).toBe(200);
      return counted.statements.reduce((n, s) => n + s.rows, 0);
    };
    const small = await seedLoadExam(db, { students: 150, perTask: 2, closed: true });
    const before = await read(small.examId);
    const large = await seedLoadExam(db, { students: 300, perTask: 4, closed: true });
    const after = await read(small.examId);
    const largeRows = await read(large.examId);
    expect(after).toBeLessThanOrEqual(before * 1.05 + 2);
    expect(largeRows).toBeLessThanOrEqual(before * 5);
  });
});

describe('sandbox.submit', () => {
  it('stores the results without a professor, queues grading, and closes the open batch', async () => {
    const { examId, submissionIds } = await makeExam();
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    const batch = await next();

    const res = await sandbox('POST', { examId, results: resultsOf(batch) });

    expect(RecheckSubmitResponse.parse(await res.json())).toEqual({
      stored: 2,
      gradingJobsQueued: 2,
    });
    const stored = await db
      .select()
      .from(hiddenResults)
      .where(inArray(hiddenResults.submissionId, submissionIds))
      .orderBy(asc(hiddenResults.total));
    expect(stored.map((r) => [r.passed, r.total, r.checkedBy, r.version])).toEqual([
      [1, 1, null, 1],
      [2, 2, null, 1],
    ]);
    const queued = await db
      .select({ key: jobs.dedupeKey })
      .from(jobs)
      .where(
        inArray(
          jobs.dedupeKey,
          submissionIds.map((id) => `grade:${id}`),
        ),
      );
    expect(queued).toHaveLength(2);
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED - 1000, openBatches: 0 }]);
  });

  it('skips a result the browser stored first, and still closes the open batch', async () => {
    const { examId } = await makeExam();
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    const batch = await next();
    const browser = await professor.request('POST', `/exams/${examId}/recheck`, {
      results: resultsOf(batch),
    });
    expect(browser.status).toBe(200);

    const res = await sandbox('POST', { examId, results: resultsOf(batch) });

    expect(await res.json()).toEqual({ stored: 0, gradingJobsQueued: 0 });
    expect((await queueRows())[0]?.openBatches).toBe(0);
  });

  it('answers 404 for an unknown exam and 409 for an open one', async () => {
    const open = await makeExam({ open: true });
    clock.set(CLOSED);
    const results = [{ submissionId: open.submissionIds[0], version: 1, outputs: [] }];
    expect(await errorOf(await sandbox('POST', { examId: crypto.randomUUID(), results }))).toEqual({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(await errorOf(await sandbox('POST', { examId: open.examId, results }))).toEqual({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('answers 400 for a body without a valid exam ID', async () => {
    const { submissionIds } = await makeExam();
    clock.set(CLOSED);
    const results = [{ submissionId: submissionIds[0], version: 1, outputs: [] }];
    for (const body of [{ results }, { examId: 'not-a-uuid', results }]) {
      expect(await errorOf(await sandbox('POST', body))).toEqual({
        status: 400,
        code: 'BAD_REQUEST',
      });
    }
  });

  it("stores nothing for submissions of another exam than the body's", async () => {
    const [given, other] = [await makeExam(), await makeExam()];
    await queue(given.examId, CLOSED - 1000);
    clock.set(CLOSED);
    const batch = await next();

    const res = await sandbox('POST', { examId: other.examId, results: resultsOf(batch) });

    expect(await res.json()).toEqual({ stored: 0, gradingJobsQueued: 0 });
    const stored = await db
      .select()
      .from(hiddenResults)
      .where(inArray(hiddenResults.submissionId, given.submissionIds));
    expect(stored).toEqual([]);
  });
});

describe("recheck.next's sandbox (#24 rule 5)", () => {
  const ask = async (examId: string) => {
    const res = await professor.request('GET', `/exams/${examId}/recheck`);
    expect(res.status).toBe(200);
    return RecheckBatch.parse(await res.json());
  };

  it("leaves a queued exam to the sandbox until its batch's time is over", async () => {
    const { examId } = await makeExam();
    await queue(examId, CLOSED - 1000);
    clock.set(CLOSED);
    await next(); // the sandbox has both submissions
    const until = (await seenUntil())!;

    clock.set(until - 1);
    expect(await ask(examId)).toEqual({ items: [], remaining: 2, sandbox: true });
    clock.set(until);
    const batch = await ask(examId);
    expect([batch.items.length, batch.remaining, batch.sandbox]).toEqual([2, 0, false]);
  });

  it('lets the browser check an exam that is not queued, or has nothing left', async () => {
    const queued = await makeExam({ released: true });
    const notQueued = await makeExam();
    await queue(queued.examId, CLOSED - 1000);
    clock.set(CLOSED);
    await db.insert(sandboxStatus).values({ id: 1, seenUntil: CLOSED + HOUR });

    expect((await ask(notQueued.examId)).sandbox).toBe(false);
    const all = await ask(queued.examId);
    expect(all).toEqual({ items: [], remaining: 2, sandbox: true });
    await db.insert(hiddenResults).values(
      queued.submissionIds.map((submissionId) => ({
        submissionId,
        version: 1,
        results: [],
        passed: 0,
        total: 0,
        checkedBy: null,
        createdAt: CLOSED,
      })),
    );
    expect(await ask(queued.examId)).toEqual({ items: [], remaining: 0, sandbox: false });
  });
});

describe('the sandbox queue (sandboxQueueQuery)', () => {
  it('puts an exam on the queue from the cron run that closes it, and from no other', async () => {
    const { examId } = await makeExam({ open: true });
    await db
      .update(exams)
      .set({ closesAt: CLOSED - LIMITS.graceMs })
      .where(eq(exams.id, examId));
    clock.set(CLOSED);
    await runCron();
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED, openBatches: 0 }]);

    await db.delete(sandboxQueue);
    clock.set(CLOSED + 60_000);
    await runCron();
    expect(await queueRows()).toEqual([]);
    // a run that overlapped and found the exam already closed by the other one queues nothing
    await db.batch(queueClosedExam(db, CLOSED + 60_000)(examId) as [BatchItem]);
    expect(await queueRows()).toEqual([]);
    await db.batch(queueClosedExam(db, CLOSED)(examId) as [BatchItem]);
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED, openBatches: 0 }]);
  });

  it('queues the exam again when late work is accepted, and not when it is rejected or refused', async () => {
    const { examId, snapshot } = await makeExam();
    const late = async () => {
      const id = crypto.randomUUID();
      await db.insert(submissions).values({
        id,
        examId,
        taskId: snapshot.tasks[0]!.id,
        studentId: student.me.id,
        version: 1,
        code: 'print("late")',
        sha256: '0'.repeat(64),
        arrivedAt: CLOSED - 1000,
        late: true,
        lateDecision: 'pending',
        retryKey: crypto.randomUUID(),
      });
      return id;
    };
    const decide = (id: string, decision: string) =>
      professor.request('POST', `/submissions/${id}/late-decision`, { decision });
    const [rejected, accepted] = [await late(), await late()];
    await queue(examId, T0, 1);

    clock.set(CLOSED);
    expect((await decide(rejected, 'rejected')).status).toBe(200);
    expect(await queueRows()).toEqual([{ examId, queuedAt: T0, openBatches: 1 }]);

    expect((await decide(accepted, 'accepted')).status).toBe(200);
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED, openBatches: 0 }]);

    clock.set(CLOSED + 1000);
    expect((await decide(accepted, 'accepted')).status).toBe(409);
    expect((await decide(rejected, 'accepted')).status).toBe(409);
    expect(await queueRows()).toEqual([{ examId, queuedAt: CLOSED, openBatches: 0 }]);
  });
});
