import { DEFAULT_SETTINGS, LIMITS, Notice, type ExamContent } from '@codemark/contracts';
import { buildStudentView, DEMO_USERS } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth, T0 as LOAD_T0, type LoadExam } from '../../../test/rows';
import { createDb } from '../../db/client';
import { examMembers, examVersions, exams, notices, submissions } from '../../db/schema';
import { clock } from '../../platform/clock';
import { decideLate } from './late';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const MIN = 60_000;
const CLOSED = T0 + 2 * 60 * MIN;
const { professor, student1: ana, student2: bor } = DEMO_USERS;

let request: Awaited<ReturnType<typeof signIn>>['request'];
beforeAll(async () => {
  request = (await signIn('professor')).request;
});
afterEach(() => clock.set(null));

const content = (taskIds: string[]): ExamContent => ({
  schemaVersion: 1,
  tasks: taskIds.map((id) => ({
    id,
    title: 'Task',
    instructions: '',
    tips: '',
    starterCode: '',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [],
    tests: [],
  })),
});

/** A closed exam, open from T0 to T0 + 1 hour, with Ana and Bor; returns its ID and two task IDs. */
async function makeExam() {
  const examId = crypto.randomUUID();
  const taskIds = [crypto.randomUUID(), crypto.randomUUID()];
  const snapshot = content(taskIds);
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'Late',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: T0 + 60 * MIN,
      closedAt: T0 + 61 * MIN,
      phase: 'published',
      settings: DEFAULT_SETTINGS,
      draft: snapshot,
      currentVersion: 1,
      createdBy: professor.id,
      createdAt: T0 - MIN,
      updatedAt: T0 - MIN,
    }),
    db.insert(examMembers).values(
      [
        { userId: professor.id, role: 'professor' as const, enrolmentNo: null },
        { userId: ana.id, role: 'student' as const, enrolmentNo: '63240001' },
        { userId: bor.id, role: 'student' as const, enrolmentNo: '63240002' },
      ].map((m) => ({ ...m, examId, joinedAt: T0 })),
    ),
    db.insert(examVersions).values({
      examId,
      version: 1,
      snapshot,
      studentView: buildStudentView(snapshot),
      note: '',
      createdAt: T0,
    }),
  ]);
  return { examId, taskIds: taskIds as [string, string] };
}

/** Stores a submission (late when it has a decision) and returns its ID. */
async function submit(
  examId: string,
  taskId: string,
  studentId: string,
  lateDecision: 'pending' | 'accepted' | 'rejected' | null,
) {
  const id = crypto.randomUUID();
  await db.insert(submissions).values({
    id,
    examId,
    taskId,
    studentId,
    version: 1,
    code: 'print(1)',
    sha256: '0'.repeat(64),
    arrivedAt: lateDecision === null ? T0 + 30 * MIN : T0 + 90 * MIN,
    late: lateDecision !== null,
    lateDecision,
    retryKey: crypto.randomUUID(),
  });
  return id;
}

const stored = async (id: string) =>
  (await db
    .select({
      lateDecision: submissions.lateDecision,
      lateDecidedBy: submissions.lateDecidedBy,
      lateDecidedAt: submissions.lateDecidedAt,
    })
    .from(submissions)
    .where(eq(submissions.id, id))
    .get())!;

const noticesOf = async (examId: string) =>
  (await db.select().from(notices).where(eq(notices.examId, examId))).map((n) => ({
    userId: n.userId,
    kind: n.kind,
    payload: n.payload,
    createdAt: n.createdAt,
  }));

const decide = (id: string, decision: unknown) =>
  request('POST', `/submissions/${id}/late-decision`, { decision });

const errorOf = async (res: Response) => ({
  status: res.status,
  ...((await res.json()) as { error: { code: string; message: string } }).error,
});
const CONFLICT = {
  status: 409,
  code: 'CONFLICT',
  message: 'The submission is not late, or its decision is not pending',
};

describe('submissions.lateDecision (api.md #23)', () => {
  it.each(['accepted', 'rejected'] as const)(
    'stores %s with who and when, and tells only that student',
    async (decision) => {
      clock.set(CLOSED);
      const { examId, taskIds } = await makeExam();
      const other = await submit(examId, taskIds[0], ana.id, 'pending');
      const late = await submit(examId, taskIds[1], bor.id, 'pending');

      const res = await decide(late, decision);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(await stored(late)).toEqual({
        lateDecision: decision,
        lateDecidedBy: professor.id,
        lateDecidedAt: CLOSED,
      });
      expect(await stored(other)).toEqual({
        lateDecision: 'pending',
        lateDecidedBy: null,
        lateDecidedAt: null,
      });
      const sent = await noticesOf(examId);
      expect(sent).toEqual([
        {
          userId: bor.id,
          kind: 'late_decision',
          payload: { submissionId: late, taskId: taskIds[1], decision },
          createdAt: CLOSED,
        },
      ]);
      expect(
        Notice.safeParse({ id: 1, ...sent[0], createdAt: new Date(CLOSED).toISOString() }),
      ).toMatchObject({ success: true });
    },
  );

  it.each([
    ['an on-time submission', null],
    ['an accepted one', 'accepted'],
    ['a rejected one', 'rejected'],
  ] as const)('answers 409 CONFLICT for %s and changes nothing', async (_, lateDecision) => {
    clock.set(CLOSED);
    const { examId, taskIds } = await makeExam();
    const id = await submit(examId, taskIds[0], ana.id, lateDecision);
    const before = await stored(id);

    expect(await errorOf(await decide(id, 'accepted'))).toEqual(CONFLICT);
    expect(await stored(id)).toEqual(before);
    expect(await noticesOf(examId)).toEqual([]);
  });

  it.each([
    ['pending', { decision: 'pending' }],
    ['an unknown decision', { decision: 'maybe' }],
    ['no decision', {}],
  ])('answers 400 BAD_REQUEST for %s and changes nothing', async (_, body) => {
    clock.set(CLOSED);
    const { examId, taskIds } = await makeExam();
    const id = await submit(examId, taskIds[0], ana.id, 'pending');
    const res = await request('POST', `/submissions/${id}/late-decision`, body);
    expect(await errorOf(res)).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect((await stored(id)).lateDecision).toBe('pending');
    expect(await noticesOf(examId)).toEqual([]);
  });

  it('keeps the decision that lands between the read and the write, with its one notice', async () => {
    const { examId, taskIds } = await makeExam();
    const id = await submit(examId, taskIds[0], ana.id, 'pending');
    const input = { submissionId: id, professorId: professor.id, now: CLOSED };
    // Both read pending; the other decision's batch lands before this one's.
    const racing = new Proxy(db, {
      get: (target, key, receiver) =>
        key === 'batch'
          ? async (queries: Parameters<typeof db.batch>[0]) => {
              await decideLate(db, { ...input, body: { decision: 'rejected' }, now: CLOSED - 1 });
              return target.batch(queries);
            }
          : Reflect.get(target, key, receiver),
    });

    await expect(
      decideLate(racing, { ...input, body: { decision: 'accepted' } }),
    ).rejects.toMatchObject({ code: CONFLICT.code, message: CONFLICT.message });
    expect(await stored(id)).toEqual({
      lateDecision: 'rejected',
      lateDecidedBy: professor.id,
      lateDecidedAt: CLOSED - 1,
    });
    expect((await noticesOf(examId)).map((n) => n.payload)).toEqual([
      { submissionId: id, taskId: taskIds[0], decision: 'rejected' },
    ]);
  });

  it('throws when the submission is gone after the access check, instead of answering 409', async () => {
    const submissionId = crypto.randomUUID();
    await expect(
      decideLate(db, {
        submissionId,
        professorId: professor.id,
        body: { decision: 'accepted' },
        now: CLOSED,
      }),
    ).rejects.toThrow(`submission ${submissionId} vanished after its access check`);
  });

  it("doesn't grow with the class (CAP-8)", async () => {
    clock.set(LOAD_T0 + 2 * 60 * MIN);
    // measure() decides twice in the small exam and once in the large one: a pending one each time.
    const waiting = new Map<string, string[]>();
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      closed: true,
      method: 'POST',
      setup: async (_, exam: LoadExam) => {
        const ids = await Promise.all(
          [0, 1].map(() => submit(exam.examId, exam.taskIds[0]!, exam.studentIds[0]!, 'pending')),
        );
        waiting.set(exam.examId, ids);
      },
      path: (exam) => `/submissions/${waiting.get(exam.examId)?.shift() ?? ':id'}/late-decision`,
      body: () => ({ decision: 'accepted' }),
    });
  });
});
