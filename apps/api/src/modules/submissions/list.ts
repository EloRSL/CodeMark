import type { SubmissionListResponse } from '@codemark/contracts';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { examVersions, exams } from '../../db/schema';
import { listStudentMembers } from '../accounts';
import { getCountedSubmissions } from './queries';
import { hiddenResults, submissions } from './schema';

// submissions.list (api.md #22). Every read is one query for the whole exam, so the rows read
// grow with the class, not with its square (CAP-8).

const iso = (ms: number) => new Date(ms).toISOString();
const keyOf = (studentId: string, taskId: string) => `${studentId} ${taskId}`;

/** The task IDs of the exam's current version, in order; none before the first publish. */
async function currentTaskIds(db: Db, examId: string): Promise<string[]> {
  const rows = await db.all<{ id: string }>(sql`
    SELECT json_extract(task.value, '$.id') AS id FROM ${exams}
    JOIN ${examVersions} ON ${examVersions.examId} = ${exams.id} AND ${examVersions.version} = ${exams.currentVersion}
    JOIN json_each(${examVersions.studentView}, '$.tasks') AS task
    WHERE ${exams.id} = ${examId} ORDER BY task.key`);
  return rows.map((row) => row.id);
}

export async function listSubmissions(db: Db, examId: string): Promise<SubmissionListResponse> {
  const ofExam = eq(submissions.examId, examId);
  const [students, taskIds, totals, waiting, counted, checked] = await Promise.all([
    listStudentMembers(db, examId),
    currentTaskIds(db, examId),
    db
      .select({
        studentId: submissions.studentId,
        taskId: submissions.taskId,
        count: count(),
        lastArrivedAt: sql<number>`max(${submissions.arrivedAt})`,
      })
      .from(submissions)
      .where(ofExam)
      .groupBy(submissions.studentId, submissions.taskId),
    db
      .select({
        submissionId: submissions.id,
        studentId: submissions.studentId,
        taskId: submissions.taskId,
        arrivedAt: submissions.arrivedAt,
      })
      .from(submissions)
      .where(and(ofExam, eq(submissions.late, true), eq(submissions.lateDecision, 'pending')))
      .orderBy(asc(submissions.arrivedAt)),
    getCountedSubmissions(db, examId),
    db
      .select({ submissionId: hiddenResults.submissionId, checkedBy: hiddenResults.checkedBy })
      .from(hiddenResults)
      .innerJoin(submissions, eq(submissions.id, hiddenResults.submissionId))
      .where(ofExam),
  ]);
  const totalOf = new Map(totals.map((row) => [keyOf(row.studentId, row.taskId), row]));
  const waitingOf = Map.groupBy(waiting, (row) => keyOf(row.studentId, row.taskId));
  const countedOf = new Map(counted.map((row) => [keyOf(row.studentId, row.taskId), row]));
  const checkedIds = new Set(checked.map((row) => row.submissionId));
  const countedIds = new Set(counted.map((row) => row.submissionId));
  // checked_by is the professor whose browser ran the tests, null for the server sandbox
  const checkers = new Set(
    checked
      .filter((row) => countedIds.has(row.submissionId))
      .map((row) => (row.checkedBy === null ? 'sandbox' : 'browser')),
  );

  return {
    checkedBy: (['sandbox', 'browser'] as const).filter((checker) => checkers.has(checker)),
    members: students.map(({ userId, name, enrolmentNo, finishedAt }) => ({
      userId,
      name,
      enrolmentNo,
      finishedAt: finishedAt === null ? null : iso(finishedAt),
      tasks: taskIds.map((taskId) => {
        const key = keyOf(userId, taskId);
        const total = totalOf.get(key);
        const countedId = countedOf.get(key)?.submissionId ?? null;
        return {
          taskId,
          submissions: total?.count ?? 0,
          lastArrivedAt: total ? iso(total.lastArrivedAt) : null,
          countedSubmissionId: countedId,
          lateWaiting: (waitingOf.get(key) ?? []).map((row) => ({
            submissionId: row.submissionId,
            arrivedAt: iso(row.arrivedAt),
          })),
          checked: countedId !== null && checkedIds.has(countedId),
        };
      }),
    })),
  };
}
