import { CheckResult, type LateDecision } from '@codemark/contracts';
import { and, asc, eq, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db/client';
import { examVersions, exams } from '../../db/schema';
import { hiddenResults, submissions } from './schema';

// The submissions module's public reads (internal-interfaces.md section 3, submissions).

export type CountedSubmission = {
  submissionId: string;
  studentId: string;
  taskId: string;
  arrivedAt: number;
  late: boolean;
};

export type SubmissionRecord = {
  id: string;
  examId: string;
  taskId: string;
  studentId: string;
  version: number;
  code: string;
  sha256: string;
  arrivedAt: number;
  late: boolean;
  lateDecision: LateDecision | null;
};

/**
 * SQL: 1 when the student view in `view` has a task with the ID `taskId`, otherwise 0. SQLite
 * reads the JSON, so the Worker parses none of it, and the view is smaller than the snapshot (CAP-5).
 */
export function viewHasTask(view: SQLWrapper, taskId: SQLWrapper | string): SQL<number> {
  return sql<number>`EXISTS (SELECT 1 FROM json_each(${view}, '$.tasks') AS task WHERE json_extract(task.value, '$.id') = ${taskId})`;
}

const other = alias(submissions, 'other');

/** On time, or late and accepted: only these can be counted (S19). */
const canCount = (s: typeof submissions | typeof other) =>
  or(eq(s.late, false), eq(s.lateDecision, 'accepted'));

/**
 * SQL: another submission of the same student and task beats this one. Both can be counted, so a
 * late one is accepted: it beats an on-time one, then the later arrival wins, and two arrivals in
 * the same millisecond go by insert order (rowid), as in submissions.mine.
 */
const beaten = sql`SELECT 1 FROM ${submissions} AS ${other} WHERE ${and(
  eq(other.examId, submissions.examId),
  eq(other.taskId, submissions.taskId),
  eq(other.studentId, submissions.studentId),
  canCount(other),
)} AND (${other.late}, ${other.arrivedAt}, "other".rowid) > (${submissions.late}, ${submissions.arrivedAt}, ${submissions}.rowid)`;

/**
 * SQL for the counted-submission rule (data-model.md) on a row of `submissions`: it can be counted,
 * no other submission beats it, and its task is in the final version of an exam that isn't a
 * practice exam. `examId` is one exam's ID, or `submissions.examId` to check single rows.
 */
function counted(examId: string | SQLWrapper): SQL {
  // The current version is the final version once the exam closes (getFinalVersion).
  const finalTaskIds = sql`SELECT json_extract(task.value, '$.id') FROM ${exams}
    JOIN ${examVersions} ON ${examVersions.examId} = ${exams.id} AND ${examVersions.version} = ${exams.currentVersion}
    JOIN json_each(${examVersions.studentView}, '$.tasks') AS task
    WHERE ${exams.id} = ${examId} AND ${exams.practice} = 0`;
  return sql`${canCount(submissions)} AND NOT EXISTS (${beaten}) AND ${submissions.taskId} IN (${finalTaskIds})`;
}

/**
 * The counted submission of each student for each task of the final version, oldest first;
 * none for a practice exam. Before the exam closes, the current version stands in for the final one.
 */
export async function getCountedSubmissions(db: Db, examId: string): Promise<CountedSubmission[]> {
  return db
    .select({
      submissionId: submissions.id,
      studentId: submissions.studentId,
      taskId: submissions.taskId,
      arrivedAt: submissions.arrivedAt,
      late: submissions.late,
    })
    .from(submissions)
    .where(and(eq(submissions.examId, examId), counted(examId)))
    .orderBy(asc(submissions.arrivedAt), asc(submissions.id));
}

/** Whether the submission is the counted one for its student and task. False for an unknown ID. */
export async function isCounted(db: Db, submissionId: string): Promise<boolean> {
  const row = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), counted(submissions.examId)))
    .get();
  return row !== undefined;
}

export async function getSubmission(
  db: Db,
  submissionId: string,
): Promise<SubmissionRecord | null> {
  const row = await db
    .select({
      id: submissions.id,
      examId: submissions.examId,
      taskId: submissions.taskId,
      studentId: submissions.studentId,
      version: submissions.version,
      code: submissions.code,
      sha256: submissions.sha256,
      arrivedAt: submissions.arrivedAt,
      late: submissions.late,
      lateDecision: submissions.lateDecision,
    })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .get();
  return row ?? null;
}

/** The stored hidden-test check of the submission, or null when it isn't checked yet. */
export async function getCheckResult(db: Db, submissionId: string): Promise<CheckResult | null> {
  const row = await db
    .select({
      version: hiddenResults.version,
      passed: hiddenResults.passed,
      total: hiddenResults.total,
      tests: hiddenResults.results,
    })
    .from(hiddenResults)
    .where(eq(hiddenResults.submissionId, submissionId))
    .get();
  return row ? CheckResult.parse(row) : null; // DM-2: the results JSON is checked on every read
}

/** The scope resolver for `submission` routes, wired in app.ts: the submission's exam, or null. */
export async function submissionExamId(db: Db, submissionId: string): Promise<string | null> {
  const row = await db
    .select({ examId: submissions.examId })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .get();
  return row?.examId ?? null;
}
