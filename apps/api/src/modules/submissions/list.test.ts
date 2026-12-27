import {
  DEFAULT_SETTINGS,
  LIMITS,
  SubmissionListResponse,
  type ExamContent,
} from '@codemark/contracts';
import { buildStudentView, DEMO_USERS } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth } from '../../../test/rows';
import { createDb } from '../../db/client';
import { examMembers, examVersions, exams, hiddenResults, submissions } from '../../db/schema';
import { clock } from '../../platform/clock';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const { professor, student1: ana, student2: bor, student3: cvetka } = DEMO_USERS;

let request: Awaited<ReturnType<typeof signIn>>['request'];
beforeAll(async () => {
  request = (await signIn('professor')).request;
});
afterEach(() => clock.set(null));

function content(taskIds: string[]): ExamContent {
  return {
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
  };
}

/**
 * An exam open from T0 to T0 + 1 hour whose versions hold the given task IDs (the last one is
 * current; none for a draft), with Ana (63240002), Bor (63240001) and Cvetka (63240003).
 */
async function makeExam(versions: string[][], options: { practice?: boolean } = {}) {
  const examId = crypto.randomUUID();
  const { practice = false } = options;
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'List',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: practice ? null : T0 + 60 * MIN,
      phase: versions.length === 0 ? 'draft' : 'published',
      practice,
      settings: DEFAULT_SETTINGS,
      // A task no version has, so a read of the draft instead of the current version fails (CAP-5).
      draft: content([crypto.randomUUID()]),
      currentVersion: versions.length,
      createdBy: professor.id,
      createdAt: T0 - MIN,
      updatedAt: T0 - MIN,
    }),
    db.insert(examMembers).values(
      [
        [professor.id, null],
        [ana.id, '63240002'],
        [bor.id, '63240001'],
        [cvetka.id, '63240003'],
      ].map(([userId, enrolmentNo]) => ({
        examId,
        userId: userId!,
        role: enrolmentNo ? ('student' as const) : ('professor' as const),
        enrolmentNo,
        joinedAt: T0,
      })),
    ),
    ...versions.map((taskIds, i) => {
      const snapshot = content(taskIds);
      return db.insert(examVersions).values({
        examId,
        version: i + 1,
        snapshot,
        studentView: buildStudentView(snapshot),
        note: '',
        createdAt: T0,
      });
    }),
  ]);
  return examId;
}

/** Stores a submission and returns its ID. */
async function submit(
  examId: string,
  taskId: string,
  studentId: string,
  arrivedAt: number,
  lateDecision: 'pending' | 'accepted' | 'rejected' | null = null,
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
    arrivedAt,
    late: lateDecision !== null,
    lateDecision,
    retryKey: crypto.randomUUID(),
  });
  return id;
}

const check = (submissionId: string) =>
  db.insert(hiddenResults).values({
    submissionId,
    version: 1,
    results: [],
    passed: 0,
    total: 0,
    checkedBy: professor.id,
    createdAt: T0,
  });

async function list(examId: string) {
  const res = await request('GET', `/exams/${examId}/submissions`);
  expect(res.status).toBe(200);
  return SubmissionListResponse.parse(await res.json()).members;
}

const none = (taskId: string) => ({
  taskId,
  submissions: 0,
  lastArrivedAt: null,
  countedSubmissionId: null,
  lateWaiting: [],
  checked: false,
});

describe('submissions.list', () => {
  it('lists every student by enrolment number, with each task of the current version', async () => {
    // Fixed IDs whose sorted order isn't the version's order, so a sort by ID fails.
    const [a, b, gone] = ['01', '02', '03'].map(
      (n) => `00000000-0000-4000-8000-0000000000${n}`,
    ) as [string, string, string];
    const examId = await makeExam([
      [a, gone],
      [b, a],
    ]);
    // Ana, task a: the later on-time one counts and is checked; a late one waits for a decision.
    await submit(examId, a, ana.id, T0 + MIN);
    const anaA = await submit(examId, a, ana.id, T0 + 2 * MIN);
    const waiting = await submit(examId, a, ana.id, T0 + 70 * MIN, 'pending');
    await submit(examId, a, ana.id, T0 + 71 * MIN, 'rejected');
    await check(anaA);
    // Ana, task b: an accepted late one counts over an on-time one, whose check doesn't count.
    await check(await submit(examId, b, ana.id, T0 + 3 * MIN));
    const anaB = await submit(examId, b, ana.id, T0 + 80 * MIN, 'accepted');
    // Bor: only late work waiting, and work on a task the current version removed.
    const borWaiting = await submit(examId, b, bor.id, T0 + 75 * MIN, 'pending');
    await submit(examId, gone, bor.id, T0 + 4 * MIN);
    // Bor and Cvetka finished early, at different times (S53).
    for (const [userId, finishedAt] of [
      [bor.id, T0 + 20 * MIN],
      [cvetka.id, T0 + 30 * MIN],
    ] as const) {
      await db
        .update(examMembers)
        .set({ finishedAt })
        .where(and(eq(examMembers.examId, examId), eq(examMembers.userId, userId)));
    }

    expect(await list(examId)).toEqual([
      {
        userId: bor.id,
        name: bor.name,
        enrolmentNo: '63240001',
        finishedAt: iso(T0 + 20 * MIN),
        tasks: [
          {
            ...none(b),
            submissions: 1,
            lastArrivedAt: iso(T0 + 75 * MIN),
            lateWaiting: [{ submissionId: borWaiting, arrivedAt: iso(T0 + 75 * MIN) }],
          },
          none(a),
        ],
      },
      {
        userId: ana.id,
        name: ana.name,
        enrolmentNo: '63240002',
        finishedAt: null,
        tasks: [
          {
            taskId: b,
            submissions: 2,
            lastArrivedAt: iso(T0 + 80 * MIN),
            countedSubmissionId: anaB,
            lateWaiting: [],
            checked: false,
          },
          {
            taskId: a,
            submissions: 4,
            lastArrivedAt: iso(T0 + 71 * MIN),
            countedSubmissionId: anaA,
            lateWaiting: [{ submissionId: waiting, arrivedAt: iso(T0 + 70 * MIN) }],
            checked: true,
          },
        ],
      },
      {
        userId: cvetka.id,
        name: cvetka.name,
        enrolmentNo: '63240003',
        finishedAt: iso(T0 + 30 * MIN),
        tasks: [none(b), none(a)],
      },
    ]);
  });

  it('says who checked the counted submissions, not the ones that no longer count', async () => {
    const [a, b] = ['01', '02'].map((n) => `00000000-0000-4000-8000-0000000000${n}`) as [
      string,
      string,
    ];
    const examId = await makeExam([[a, b]]);
    const checkedBy = async () => {
      const res = await request('GET', `/exams/${examId}/submissions`);
      return SubmissionListResponse.parse(await res.json()).checkedBy;
    };
    const old = await submit(examId, a, ana.id, T0 + MIN);
    const newer = await submit(examId, a, ana.id, T0 + 2 * MIN);
    await check(old);
    expect(await checkedBy()).toEqual([]);
    await check(newer);
    expect(await checkedBy()).toEqual(['browser']);
    const other = await submit(examId, b, ana.id, T0 + 3 * MIN);
    await check(other);
    await db
      .update(hiddenResults)
      .set({ checkedBy: null })
      .where(eq(hiddenResults.submissionId, other));
    expect(await checkedBy()).toEqual(['sandbox', 'browser']);
  });

  it('lists late work waiting for a decision oldest first', async () => {
    const a = crypto.randomUUID();
    const examId = await makeExam([[a]]);
    const second = await submit(examId, a, ana.id, T0 + 90 * MIN, 'pending');
    const first = await submit(examId, a, ana.id, T0 + 70 * MIN, 'pending');
    const [, anaRow] = await list(examId);
    expect(anaRow?.tasks[0]?.lateWaiting.map((w) => w.submissionId)).toEqual([first, second]);
  });

  it('counts nothing in a practice exam', async () => {
    const a = crypto.randomUUID();
    const examId = await makeExam([[a]], { practice: true });
    const id = await submit(examId, a, ana.id, T0 + MIN);
    await check(id);
    const [, anaRow] = await list(examId);
    expect(anaRow?.tasks).toEqual([{ ...none(a), submissions: 1, lastArrivedAt: iso(T0 + MIN) }]);
  });

  it('fails loudly when the current version has no row, also in a practice exam', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const examId = await makeExam([[crypto.randomUUID()]], { practice: true });
    await db.delete(examVersions).where(eq(examVersions.examId, examId));
    const res = await request('GET', `/exams/${examId}/submissions`);
    expect(res.status).toBe(500);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('lists the students without tasks before the first publish', async () => {
    const examId = await makeExam([]);
    expect((await list(examId)).map((member) => member.tasks)).toEqual([[], [], []]);
  });

  it('grows at most linearly with the class (CAP-8)', async () => {
    clock.set(T0 + 2 * 60 * MIN);
    const rows = await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      closed: true,
      path: (exam) => `/exams/${exam.examId}/submissions`,
      // Check results for one task, so a read of every exam's results fails too.
      setup: async (setupDb, exam) => {
        await setupDb.run(sql`INSERT INTO hidden_results
          (submission_id, version, results, passed, total, checked_by, created_at)
          SELECT id, 1, '[]', 0, 0, 'load', 0 FROM submissions
          WHERE exam_id = ${exam.examId} AND task_id = ${exam.taskIds[0]}`);
      },
    });
    expect(rows.large).toBeGreaterThan(rows.small); // it does read every student
  });
});
