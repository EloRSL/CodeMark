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

/** On time, or late and accepted: only these can be counted (S19). */
const canCount = or(eq(submissions.late, false), eq(submissions.lateDecision, 'accepted'));

/** SQL: the task IDs of the final version of the exam `examId`, none for a practice exam. */
function finalTaskIds(examId: SQLWrapper | string): SQL {
  // The current version is the final version once the exam closes (getFinalVersion).
  return sql`SELECT json_extract(task.value, '$.id') FROM ${exams}
    JOIN ${examVersions} ON ${examVersions.examId} = ${exams.id} AND ${examVersions.version} = ${exams.currentVersion}
    JOIN json_each(${examVersions.studentView}, '$.tasks') AS task
    WHERE ${exams.id} = ${examId} AND ${exams.practice} = 0`;
}

/**
 * The order of one student's submissions of one task that can be counted (data-model.md); the
 * first one is counted. A late one is accepted, so it comes first, then the later arrival, and two
 * arrivals in the same millisecond go by insert order (rowid), as in submissions.mine.
 */
const countOrder = sql`${submissions.late} DESC, ${submissions.arrivedAt} DESC, ${submissions}.rowid DESC`;

/**
 * When nothing was counted, makes sure that's not because the current version's row is missing:
 * the task list would be empty, so nothing would count, with no error (G21).
 */
async function expectVersionRow(db: Db, examId: string): Promise<void> {
  const exam = await db
    .select({
      practice: exams.practice,
      currentVersion: exams.currentVersion,
      storedVersion: examVersions.version, // null when the current version has no row
    })
    .from(exams)
    .leftJoin(
      examVersions,
      and(eq(examVersions.examId, exams.id), eq(examVersions.version, exams.currentVersion)),
    )
    .where(eq(exams.id, examId))
    .get();
  if (exam && !exam.practice && exam.currentVersion > 0 && exam.storedVersion === null) {
    throw new Error(`Exam ${examId} has no row for its current version ${exam.currentVersion}`);
  }
}

/**
 * The counted submission of each student for each task of the final version, oldest first;
 * none for a practice exam. Before the exam closes, the current version stands in for the final one.
 * With `studentId`, only that student's, and only their rows are read. Throws when the exam's
 * current version has no row, instead of counting nothing.
 */
export async function getCountedSubmissions(
  db: Db,
  examId: string,
  studentId?: string,
): Promise<CountedSubmission[]> {
  const ranked = db
    .select({
      submissionId: submissions.id,
      studentId: submissions.studentId,
      taskId: submissions.taskId,
      arrivedAt: submissions.arrivedAt,
      late: submissions.late,
      // 1 for the counted submission of each student and task. One pass over the rows, so the
      // rows read grow with the submissions, not with their square.
      rank: sql<number>`ROW_NUMBER() OVER (PARTITION BY ${submissions.studentId}, ${submissions.taskId} ORDER BY ${countOrder})`.as(
        'rank',
      ),
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.examId, examId),
        studentId === undefined ? undefined : eq(submissions.studentId, studentId),
        canCount,
        sql`${submissions.taskId} IN (${finalTaskIds(examId)})`,
      ),
    )
    .as('ranked');
  const rows = await db
    .select({
      submissionId: ranked.submissionId,
      studentId: ranked.studentId,
      taskId: ranked.taskId,
      arrivedAt: ranked.arrivedAt,
      late: ranked.late,
    })
    .from(ranked)
    .where(eq(ranked.rank, 1))
    .orderBy(asc(ranked.arrivedAt), asc(ranked.submissionId));
  if (rows.length === 0) await expectVersionRow(db, examId);
  return rows;
}

/**
 * Whether the submission is the counted one for its student and task. False for an unknown ID;
 * throws when its exam's current version has no row.
 */
export async function isCounted(db: Db, submissionId: string): Promise<boolean> {
  // The submission's own row picks the exam, student and task; the first in countOrder counts.
  const target = alias(submissions, 'target');
  const first = await db
    .select({ submissionId: submissions.id })
    .from(submissions)
    .innerJoin(
      target,
      and(
        eq(target.examId, submissions.examId),
        eq(target.studentId, submissions.studentId),
        eq(target.taskId, submissions.taskId),
      ),
    )
    .where(
      and(
        eq(target.id, submissionId),
        canCount,
        // Every row here has the target's task, so the final version is read once, for it.
        sql`${target.taskId} IN (${finalTaskIds(target.examId)})`,
      ),
    )
    .orderBy(countOrder)
    .limit(1)
    .get();
  if (first?.submissionId === submissionId) return true;
  const examId = await submissionExamId(db, submissionId);
  if (examId !== null) await expectVersionRow(db, examId);
  return false;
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
