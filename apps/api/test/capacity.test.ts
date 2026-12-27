import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_USERS } from '@codemark/core';
import { eq, max } from 'drizzle-orm';
import { notices } from '../src/db/schema';
import { notifyQuery } from '../src/modules/platform';
import { clock } from '../src/platform/clock';
import { expectRowsGrowth, T0, type LoadExam } from './rows';
import type { Db } from '../src/db/client';

// CAP-8 for the endpoints in main that read an exam; each module tests its own new ones.
afterEach(() => clock.set(null));

const OPEN = T0 + 600_000;
const CLOSED = T0 + 2 * 3_600_000;

describe('rows read as the exam grows (CAP-8)', () => {
  it.each([
    ['student1', 'exams.status', (id: string) => `/exams/${id}/status`],
    ['student1', 'exams.get', (id: string) => `/exams/${id}`],
    ['professor', 'exams.get', (id: string) => `/exams/${id}`],
    ['student1', 'exams.list', () => '/exams'],
    ['professor', 'exams.list', () => '/exams'],
  ] as const)("%s's %s doesn't grow with the class", async (user, _, path) => {
    clock.set(OPEN);
    await expectRowsGrowth({ user, growth: 'none', path: (exam) => path(exam.examId) });
  });

  // #132: one late_decision notice for every other student, as after the professor's decisions.
  it.each([
    ['without since', () => ''],
    [
      "from the cursor the browser keeps (the exam's newest notice)",
      (newest: number) => `?since=${newest}`,
    ],
    ['from an older cursor', () => '?since=0'],
  ])("student1's exams.status %s doesn't read other students' notices", async (_, query) => {
    clock.set(OPEN);
    const newest = new Map<string, number>();
    const setup = async (db: Db, exam: LoadExam) => {
      await db.batch(
        exam.studentIds.map((userId) =>
          notifyQuery(
            db,
            {
              examId: exam.examId,
              userId,
              kind: 'late_decision',
              payload: {
                submissionId: DEMO_USERS.student1.id, // any UUID: nothing reads it here
                taskId: exam.taskIds[0]!,
                decision: 'accepted',
              },
            },
            OPEN,
          ),
        ) as [ReturnType<typeof notifyQuery>],
      );
      const [row] = await db
        .select({ id: max(notices.id) })
        .from(notices)
        .where(eq(notices.examId, exam.examId));
      newest.set(exam.examId, row!.id!);
    };
    await expectRowsGrowth({
      user: 'student1',
      growth: 'none',
      setup,
      path: (exam) => `/exams/${exam.examId}/status${query(newest.get(exam.examId) ?? 0)}`,
    });
  });

  it("the professor's exams.adjustCriterion doesn't grow with the class (S50)", async () => {
    clock.set(CLOSED);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      closed: true,
      method: 'PUT',
      path: ({ examId, taskIds: [id] }) => `/exams/${examId}/tasks/${id}/criteria/${id}/adjustment`,
      body: () => ({ removed: true, keepAsBonus: false }),
    });
  });

  it("student1's submissions.create doesn't grow with the class", async () => {
    clock.set(OPEN);
    await expectRowsGrowth({
      user: 'student1',
      growth: 'none',
      method: 'POST',
      path: (exam) => `/exams/${exam.examId}/tasks/${exam.taskIds[0]}/submissions`,
      body: () => ({ code: 'print(1)', version: 1, retryKey: crypto.randomUUID() }),
    });
  });

  it('exams.gradesCsv grows at most linearly', async () => {
    clock.set(CLOSED);
    const rows = await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      closed: true,
      path: (exam) => `/exams/${exam.examId}/grades.csv`,
    });
    expect(rows.large).toBeGreaterThan(rows.small); // it does read every student
  });
});
