import { env } from 'cloudflare:workers';
import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  LIMITS,
  MySubmissionsResponse,
  Receipt,
  type ExamContent,
} from '@codemark/contracts';
import { buildStudentView, sha256Hex } from '@codemark/core';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { countRowsRead } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import { examMembers, examVersions, exams, submissions } from '../../db/schema';
import { clock } from '../../platform/clock';
import { getMembership } from '../accounts';
import { createSubmission } from './service';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3600000;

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

function content(taskIds: string[]): ExamContent {
  return {
    schemaVersion: 1,
    tasks: taskIds.map((id) => ({
      id,
      title: 'Task',
      instructions: 'Print the input',
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria: [
        { id: crypto.randomUUID(), name: 'Works', description: '', maxPoints: 1, kind: 'ai' },
      ],
      tests: [
        {
          id: crypto.randomUUID(),
          visibility: 'hidden',
          input: 'SECRET',
          expectedOutput: 'ANSWER',
        },
      ],
    })),
  };
}

/**
 * An exam with the professor and student1 as members. `versions` holds each version's task IDs;
 * the last one is the current version. Opens at T0 and closes at T0 + 1 hour unless practice.
 */
async function makeExam(
  options: {
    phase?: 'draft' | 'published' | 'released';
    practice?: boolean;
    closedAt?: number | null;
    versions?: string[][];
  } = {},
) {
  const { phase = 'published', practice = false, closedAt = null } = options;
  const taskId = crypto.randomUUID();
  const versions = options.versions ?? [[taskId]];
  const id = crypto.randomUUID();
  const current = versions.at(-1) ?? [];
  await db.batch([
    db.insert(exams).values({
      id,
      title: 'Submissions',
      joinCode: id.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: practice ? null : T0 + HOUR,
      phase,
      practice,
      settings: DEFAULT_SETTINGS,
      draft: content(current),
      currentVersion: phase === 'draft' ? 0 : versions.length,
      closedAt,
      releasedAt: phase === 'released' ? T0 + 2 * HOUR : null,
      createdBy: professor.me.id,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examMembers).values([
      { examId: id, userId: professor.me.id, role: 'professor', enrolmentNo: null, joinedAt: T0 },
      { examId: id, userId: student.me.id, role: 'student', enrolmentNo: '63240001', joinedAt: T0 },
    ]),
  ]);
  if (phase !== 'draft') {
    for (const [i, taskIds] of versions.entries()) {
      const snapshot = content(taskIds);
      await db.insert(examVersions).values({
        examId: id,
        version: i + 1,
        snapshot,
        studentView: buildStudentView(snapshot),
        note: '',
        createdAt: T0 - HOUR,
      });
    }
  }
  return { examId: id, taskId: versions.at(-1)?.[0] ?? taskId };
}

const path = (examId: string, taskId: string) => `/exams/${examId}/tasks/${taskId}/submissions`;
const body = (overrides: Partial<{ code: string; version: number; retryKey: string }> = {}) => ({
  code: 'print(input())',
  version: 1,
  retryKey: crypto.randomUUID(),
  ...overrides,
});

async function errorOf(res: Response) {
  const parsed = ApiErrorBody.parse(await res.json());
  return { status: res.status, code: parsed.error.code, message: parsed.error.message };
}

async function rowsFor(examId: string) {
  return db.select().from(submissions).where(eq(submissions.examId, examId));
}

/** Stores `count` submissions by student1 for the task. */
async function storeSubmissions(examId: string, taskId: string, count: number) {
  // One statement per row: D1 allows at most 100 bound parameters per statement.
  const [first, ...rest] = Array.from({ length: count }, (_, i) =>
    db.insert(submissions).values({
      id: crypto.randomUUID(),
      examId,
      taskId,
      studentId: student.me.id,
      version: 1,
      code: '',
      sha256: '0'.repeat(64),
      arrivedAt: T0 + i,
      late: false,
      retryKey: crypto.randomUUID(),
    }),
  );
  await db.batch([first!, ...rest]);
}

/**
 * Submits as student1, who is sent through `meanwhile` after createSubmission's checks and just
 * before its insert (its only `db.all`).
 */
async function submitWhile(
  examId: string,
  taskId: string,
  sent: ReturnType<typeof body>,
  meanwhile: () => Promise<void>,
) {
  let ran = false;
  const racing = new Proxy(db, {
    get: (target, key, receiver) =>
      key === 'all'
        ? async (query: Parameters<typeof db.all>[0]) => {
            await meanwhile();
            ran = true;
            return target.all(query);
          }
        : Reflect.get(target, key, receiver),
  });
  const membership = (await getMembership(db, examId, student.me.id))!;
  const input = { membership, taskId, body: sent, now: T0 + 600000 };
  try {
    return await createSubmission(racing, input);
  } finally {
    expect(ran).toBe(true);
  }
}
const finishExam = async (examId: string) =>
  expect((await student.request('POST', `/exams/${examId}/finish`)).status).toBe(200);

describe('submissions.create', () => {
  it('stores the submission and returns only the receipt', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const sent = body({ code: 'print("čšž")\n' });
    const res = await student.request('POST', path(examId, taskId), sent);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(
      ['arrivedAt', 'late', 'sha256', 'submissionId', 'taskId', 'version'].sort(),
    );
    const receipt = Receipt.parse(json);
    expect(receipt).toEqual({
      submissionId: receipt.submissionId,
      taskId,
      version: 1,
      sha256: await sha256Hex(sent.code),
      arrivedAt: new Date(T0 + 600000).toISOString(),
      late: false,
    });
    expect(JSON.stringify(json)).not.toMatch(/SECRET|ANSWER/);

    const [row] = await rowsFor(examId);
    expect(row).toEqual({
      id: receipt.submissionId,
      examId,
      taskId,
      studentId: student.me.id,
      version: 1,
      code: sent.code,
      sha256: receipt.sha256,
      arrivedAt: T0 + 600000,
      late: false,
      lateDecision: null,
      lateDecidedBy: null,
      lateDecidedAt: null,
      retryKey: sent.retryKey,
    });
  });

  it('returns the first receipt for the same retry key and stores nothing new', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const sent = body();
    const first = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), sent)).json(),
    );
    clock.set(T0 + 700000);
    const again = await student.request('POST', path(examId, taskId), { ...sent, code: 'other' });
    expect(again.status).toBe(200);
    expect(Receipt.parse(await again.json())).toEqual(first);
    expect(await rowsFor(examId)).toHaveLength(1);
  });

  it('looks a new submission up by its retry key only once, before the insert', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const counted = countRowsRead();
    const res = await app.request(
      `/api${path(examId, taskId)}`,
      {
        method: 'POST',
        headers: { Cookie: student.cookie, Origin: env.APP_ORIGIN },
        body: JSON.stringify(body()),
      },
      counted.env,
    );
    expect(res.status).toBe(200);
    const lookups = counted.statements.filter(
      (s) => /^select/i.test(s.sql) && s.sql.includes('"retry_key" = ?'),
    );
    expect(lookups).toHaveLength(1);
  });

  it('returns one receipt for the same retry key sent concurrently', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const sent = body();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => student.request('POST', path(examId, taskId), sent)),
    );
    const receipts = await Promise.all(
      responses.map(async (res) => {
        expect(res.status).toBe(200);
        return Receipt.parse(await res.json());
      }),
    );
    for (const receipt of receipts) expect(receipt).toEqual(receipts[0]);
    expect(await rowsFor(examId)).toHaveLength(1);
  });

  it('checks the retry key before any other rule', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const sent = body();
    const first = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), sent)).json(),
    );
    await db
      .update(exams)
      .set({ phase: 'released', closedAt: T0 + 2 * HOUR })
      .where(eq(exams.id, examId));
    clock.set(T0 + 3 * HOUR);
    const again = await student.request('POST', path(examId, taskId), sent);
    expect(again.status).toBe(200);
    expect(Receipt.parse(await again.json())).toEqual(first);
  });

  it('answers CONFLICT for a retry key used on another task or exam, before any other rule', async () => {
    const taskId = crypto.randomUUID();
    const otherTask = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[taskId, otherTask]] });
    // A released exam with the same task ID: rule 1 must stop on the exam alone, before the
    // EXAM_CLOSED that would come next.
    const released = await makeExam({
      phase: 'released',
      closedAt: T0 + HOUR + LIMITS.graceMs,
      versions: [[taskId]],
    });
    clock.set(T0 + 600000);
    const sent = body();
    expect((await student.request('POST', path(examId, taskId), sent)).status).toBe(200);

    for (const [exam, task] of [
      [examId, otherTask],
      [released.examId, released.taskId],
    ] as const) {
      expect(await errorOf(await student.request('POST', path(exam, task), sent))).toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'This retryKey was already used for another exam or task',
      });
    }
    expect(await rowsFor(examId)).toHaveLength(1);
    expect(await rowsFor(released.examId)).toHaveLength(0);
  });

  it('answers CONFLICT when one retry key is sent for two tasks at once (rule 4)', async () => {
    const taskId = crypto.randomUUID();
    const otherTask = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[taskId, otherTask]] });
    clock.set(T0 + 600000);
    const sent = body();
    const tasks = [taskId, otherTask, taskId, otherTask, taskId, otherTask];
    const responses = await Promise.all(
      tasks.map((task) => student.request('POST', path(examId, task), sent)),
    );

    const rows = await rowsFor(examId);
    expect(rows).toHaveLength(1);
    for (const [i, res] of responses.entries()) {
      if (tasks[i] === rows[0]!.taskId) {
        expect(Receipt.parse(await res.json()).submissionId).toBe(rows[0]!.id);
      } else {
        expect(await errorOf(res)).toMatchObject({ status: 409, code: 'CONFLICT' });
      }
    }
  });

  it("doesn't take another student's retry key for a resend", async () => {
    const { examId, taskId } = await makeExam();
    await db.insert(examMembers).values({
      examId,
      userId: outsider.me.id,
      role: 'student',
      enrolmentNo: '63240003',
      joinedAt: T0,
    });
    clock.set(T0 + 600000);
    const sent = body();
    const mine = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), sent)).json(),
    );
    const theirs = Receipt.parse(
      await (await outsider.request('POST', path(examId, taskId), sent)).json(),
    );
    expect(theirs.submissionId).not.toBe(mine.submissionId);
    expect(await rowsFor(examId)).toHaveLength(2);
  });

  it('never reads the snapshot of the current version (CAP-5)', async () => {
    const { examId, taskId } = await makeExam();
    // Reading this snapshot would fail to parse and end in 500.
    await env.DB.prepare("UPDATE exam_versions SET snapshot = 'not JSON' WHERE exam_id = ?")
      .bind(examId)
      .run();
    clock.set(T0 + 600000);
    expect((await student.request('POST', path(examId, taskId), body())).status).toBe(200);
  });

  it('fails loudly when the current version has no row', async () => {
    const { examId, taskId } = await makeExam();
    await db.delete(examVersions).where(eq(examVersions.examId, examId));
    clock.set(T0 + 600000);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await errorOf(await student.request('POST', path(examId, taskId), body())),
    ).toMatchObject({
      status: 500,
      code: 'INTERNAL',
    });
    expect(String(log.mock.calls[0]?.[1])).toContain(
      `Exam ${examId} has no row for its current version 1`,
    );
    log.mockRestore();
    expect(await rowsFor(examId)).toHaveLength(0);
  });

  it('answers EXAM_NOT_OPEN in states draft and scheduled', async () => {
    const draft = await makeExam({ phase: 'draft' });
    clock.set(T0 + 600000);
    expect(
      await errorOf(await student.request('POST', path(draft.examId, draft.taskId), body())),
    ).toMatchObject({ status: 409, code: 'EXAM_NOT_OPEN', message: 'The exam has not opened yet' });

    const scheduled = await makeExam();
    clock.set(T0 - 1000);
    expect(
      await errorOf(
        await student.request('POST', path(scheduled.examId, scheduled.taskId), body()),
      ),
    ).toMatchObject({ status: 409, code: 'EXAM_NOT_OPEN', message: 'The exam has not opened yet' });
    expect(await rowsFor(draft.examId)).toHaveLength(0);
    expect(await rowsFor(scheduled.examId)).toHaveLength(0);
  });

  it('answers EXAM_CLOSED in state released', async () => {
    const { examId, taskId } = await makeExam({ phase: 'released', closedAt: T0 + HOUR + 60000 });
    clock.set(T0 + 3 * HOUR);
    expect(
      await errorOf(await student.request('POST', path(examId, taskId), body())),
    ).toMatchObject({
      status: 409,
      code: 'EXAM_CLOSED',
      message: 'The exam is released',
    });
    expect(await rowsFor(examId)).toHaveLength(0);
  });

  it('answers EXAM_CLOSED to a student who finished the exam, and only to them (S53)', async () => {
    const { examId, taskId } = await makeExam();
    const other = await makeExam();
    await db.insert(examMembers).values({
      examId,
      userId: outsider.me.id,
      role: 'student',
      enrolmentNo: '63240003',
      joinedAt: T0,
    });
    clock.set(T0 + 600000);
    const sent = body();
    const first = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), sent)).json(),
    );
    await finishExam(examId);

    // Before the version check, as rule 2 orders them, and no late work after the exam closes.
    for (const at of [T0 + 600000, T0 + 2 * HOUR]) {
      clock.set(at);
      for (const refused of [body(), body({ version: 9 })]) {
        expect(
          await errorOf(await student.request('POST', path(examId, taskId), refused)),
        ).toMatchObject({
          status: 409,
          code: 'EXAM_CLOSED',
          message: 'You have finished this exam',
        });
      }
    }
    clock.set(T0 + 600000);
    // A resend of a submission that arrived before still gets its receipt (rule 1).
    const resend = await student.request('POST', path(examId, taskId), sent);
    expect(Receipt.parse(await resend.json())).toEqual(first);
    expect(await rowsFor(examId)).toHaveLength(1);

    expect((await outsider.request('POST', path(examId, taskId), body())).status).toBe(200);
    expect((await student.request('POST', path(other.examId, other.taskId), body())).status).toBe(
      200,
    );
  });

  it('stores nothing when the student finishes the exam while the submission runs', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    await expect(
      submitWhile(examId, taskId, body(), () => finishExam(examId)),
    ).rejects.toMatchObject({ code: 'EXAM_CLOSED', message: 'You have finished this exam' });
    expect(await rowsFor(examId)).toHaveLength(0);
  });

  it('says that the student finished, not that the limit is reached, when both are true', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    await storeSubmissions(examId, taskId, LIMITS.submissionsPerTask);
    await expect(
      submitWhile(examId, taskId, body(), () => finishExam(examId)),
    ).rejects.toMatchObject({ code: 'EXAM_CLOSED', message: 'You have finished this exam' });
  });

  it('returns the receipt of a resend whose first copy was stored just before the finish', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const sent = body();
    let first: unknown;
    const resend = await submitWhile(examId, taskId, sent, async () => {
      first = await (await student.request('POST', path(examId, taskId), sent)).json();
      await finishExam(examId);
    });
    expect(resend).toEqual(first);
    expect(await rowsFor(examId)).toHaveLength(1);
  });

  it('accepts versions 1 to the current version and rejects others with BAD_REQUEST', async () => {
    const taskId = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[taskId], [taskId]] });
    clock.set(T0 + 600000);
    for (const version of [1, 2]) {
      const res = await student.request('POST', path(examId, taskId), body({ version }));
      expect(res.status).toBe(200);
      expect(Receipt.parse(await res.json()).version).toBe(version);
    }
    // 0 fails the body's schema; 3 passes it and is past the current version.
    for (const [version, message] of [
      [0, 'The body does not match its schema'],
      [3, 'version is not between 1 and the current version'],
    ] as const) {
      expect(
        await errorOf(await student.request('POST', path(examId, taskId), body({ version }))),
      ).toMatchObject({ status: 400, code: 'BAD_REQUEST', message });
    }
    expect(await rowsFor(examId)).toHaveLength(2);
  });

  it('answers NOT_FOUND for a task that is not in the current version', async () => {
    const oldTask = crypto.randomUUID();
    const newTask = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[oldTask], [newTask]] });
    clock.set(T0 + 600000);
    for (const taskId of [oldTask, crypto.randomUUID()]) {
      expect(
        await errorOf(await student.request('POST', path(examId, taskId), body())),
      ).toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
        message: 'The task is not in the current version',
      });
    }
    expect(
      await errorOf(await student.request('POST', path(examId, 'not-a-uuid'), body())),
    ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(await rowsFor(examId)).toHaveLength(0);
  });

  it('answers LIMIT_EXCEEDED after LIMITS.submissionsPerTask submissions for one task', async () => {
    const otherTask = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[taskId, otherTask]] });
    clock.set(T0 + 600000);
    await storeSubmissions(examId, taskId, LIMITS.submissionsPerTask - 1);
    expect((await student.request('POST', path(examId, taskId), body())).status).toBe(200);
    expect(
      await errorOf(await student.request('POST', path(examId, taskId), body())),
    ).toMatchObject({
      status: 422,
      code: 'LIMIT_EXCEEDED',
      message: `At most ${LIMITS.submissionsPerTask} submissions per student per task`,
    });
    expect((await student.request('POST', path(examId, otherTask), body())).status).toBe(200);
    const rows = await db
      .select()
      .from(submissions)
      .where(and(eq(submissions.examId, examId), eq(submissions.taskId, taskId)));
    expect(rows).toHaveLength(LIMITS.submissionsPerTask);
  });

  it('keeps the limit when more submissions than it allows are sent at once', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const extra = 20;
    const responses = await Promise.all(
      Array.from({ length: LIMITS.submissionsPerTask + extra }, () =>
        student.request('POST', path(examId, taskId), body()),
      ),
    );
    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(LIMITS.submissionsPerTask);
    const refused = responses.filter((res) => res.status !== 200);
    expect(refused).toHaveLength(extra);
    for (const res of refused) {
      expect(await errorOf(res)).toMatchObject({ status: 422, code: 'LIMIT_EXCEEDED' });
    }
    expect(await rowsFor(examId)).toHaveLength(LIMITS.submissionsPerTask);
  });

  it('marks a submission late from the end of the grace period', async () => {
    const { examId, taskId } = await makeExam();
    const cases = [
      { at: T0 + HOUR - 1000, late: false },
      { at: T0 + HOUR + LIMITS.graceMs - 1, late: false },
      { at: T0 + HOUR + LIMITS.graceMs, late: true },
      { at: T0 + HOUR + LIMITS.graceMs + 1000, late: true },
    ];
    for (const { at, late } of cases) {
      clock.set(at);
      const res = await student.request('POST', path(examId, taskId), body());
      expect(res.status).toBe(200);
      const receipt = Receipt.parse(await res.json());
      expect(receipt.late).toBe(late);
      const row = await db
        .select()
        .from(submissions)
        .where(eq(submissions.id, receipt.submissionId))
        .get();
      expect(row?.lateDecision).toBe(late ? 'pending' : null);
    }
  });

  it('stores a submission as late in state closed', async () => {
    const { examId, taskId } = await makeExam({ closedAt: T0 + HOUR + LIMITS.graceMs });
    clock.set(T0 + 2 * HOUR);
    const receipt = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), body())).json(),
    );
    expect(receipt.late).toBe(true);
    const [row] = await rowsFor(examId);
    expect(row).toMatchObject({ late: true, lateDecision: 'pending' });
  });

  it('never marks a practice submission late', async () => {
    const { examId, taskId } = await makeExam({ practice: true });
    clock.set(T0 + 100 * HOUR); // long after closing would be; within the session's lifetime
    const receipt = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), body())).json(),
    );
    expect(receipt.late).toBe(false);
    const [row] = await rowsFor(examId);
    expect(row).toMatchObject({ late: false, lateDecision: null });
  });

  it('rejects a body that breaks the schema', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    for (const sent of [
      body({ code: 'x'.repeat(LIMITS.codeBytes + 1) }),
      body({ code: 'č'.repeat(LIMITS.codeBytes / 2 + 1) }),
      body({ retryKey: 'not-a-uuid' }),
      body({ version: 1.5 }),
      { code: 'print(1)', version: 1 },
    ]) {
      expect(
        await errorOf(await student.request('POST', path(examId, taskId), sent)),
      ).toMatchObject({
        status: 400,
        code: 'BAD_REQUEST',
      });
    }
    expect(
      (
        await student.request(
          'POST',
          path(examId, taskId),
          body({ code: 'x'.repeat(LIMITS.codeBytes) }),
        )
      ).status,
    ).toBe(200);
  });

  it('checks the caller: signed out, non-member, wrong role and wrong Origin', async () => {
    const { examId, taskId } = await makeExam();
    clock.set(T0 + 600000);
    const anonymous = await app.request(
      `/api${path(examId, taskId)}`,
      { method: 'POST', headers: { Origin: env.APP_ORIGIN }, body: JSON.stringify(body()) },
      env,
    );
    expect(await errorOf(anonymous)).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(
      await errorOf(await outsider.request('POST', path(examId, taskId), body())),
    ).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(
      await errorOf(await student.request('POST', path(crypto.randomUUID(), taskId), body())),
    ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(
      await errorOf(await professor.request('POST', path(examId, taskId), body())),
    ).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    const wrongOrigin = await app.request(
      `/api${path(examId, taskId)}`,
      {
        method: 'POST',
        headers: { Cookie: student.cookie, Origin: 'https://evil.example' },
        body: JSON.stringify(body()),
      },
      env,
    );
    expect(await errorOf(wrongOrigin)).toMatchObject({ status: 403, code: 'FORBIDDEN_ORIGIN' });
    expect(await rowsFor(examId)).toHaveLength(0);
  });
});

describe('submissions.mine', () => {
  const minePath = (examId: string) => `/exams/${examId}/my-submissions`;

  async function insertRow(examId: string, taskId: string, studentId: string, arrivedAt: number) {
    const row = {
      id: crypto.randomUUID(),
      examId,
      taskId,
      studentId,
      version: 1,
      code: 'print(1)',
      sha256: '0'.repeat(64),
      arrivedAt,
      late: false,
      retryKey: crypto.randomUUID(),
    };
    await db.insert(submissions).values(row);
    return row.id;
  }

  it("returns the caller's receipts in this exam, newest first", async () => {
    const otherTask = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const { examId } = await makeExam({ versions: [[taskId, otherTask]] });
    const other = await makeExam();
    clock.set(T0 + 600000);
    const first = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), body())).json(),
    );
    clock.set(T0 + 700000);
    const second = Receipt.parse(
      await (await student.request('POST', path(examId, otherTask), body())).json(),
    );
    clock.set(T0 + HOUR + LIMITS.graceMs);
    const late = Receipt.parse(
      await (await student.request('POST', path(examId, taskId), body())).json(),
    );
    expect(late.late).toBe(true);
    // Not the caller's, and not this exam: never listed.
    await insertRow(examId, taskId, outsider.me.id, T0 + 800000);
    await insertRow(other.examId, other.taskId, student.me.id, T0 + 800000);

    const res = await student.request('GET', minePath(examId));
    expect(res.status).toBe(200);
    expect(MySubmissionsResponse.parse(await res.json())).toEqual({
      receipts: [late, second, first],
    });
  });

  it('lists submissions that arrived in the same millisecond with the later one first', async () => {
    const { examId, taskId } = await makeExam();
    const earlier = await insertRow(examId, taskId, student.me.id, T0 + 600000);
    const later = await insertRow(examId, taskId, student.me.id, T0 + 600000);
    clock.set(T0 + 700000);
    const { receipts } = MySubmissionsResponse.parse(
      await (await student.request('GET', minePath(examId))).json(),
    );
    expect(receipts.map((receipt) => receipt.submissionId)).toEqual([later, earlier]);
  });

  it('returns an empty list in every state before the first submission', async () => {
    const draft = await makeExam({ phase: 'draft' });
    const released = await makeExam({ phase: 'released', closedAt: T0 + HOUR + LIMITS.graceMs });
    clock.set(T0 + 3 * HOUR);
    for (const { examId } of [draft, released]) {
      const res = await student.request('GET', minePath(examId));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ receipts: [] });
    }
  });

  it('checks the caller: signed out, non-member and wrong role', async () => {
    const { examId } = await makeExam();
    clock.set(T0 + 600000);
    const anonymous = await app.request(`/api${minePath(examId)}`, {}, env);
    expect(await errorOf(anonymous)).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(await errorOf(await outsider.request('GET', minePath(examId)))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(
      await errorOf(await student.request('GET', minePath(crypto.randomUUID()))),
    ).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(await errorOf(await professor.request('GET', minePath(examId)))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });
});
