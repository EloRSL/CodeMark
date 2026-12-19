import {
  LIMITS,
  type MySubmissionsResponse,
  type Receipt,
  type SubmitBody,
} from '@codemark/contracts';
import { isOnTime, sha256Hex, stateOf } from '@codemark/core';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { examVersions, exams } from '../../db/schema';
import { ApiError } from '../../http/errors';
import { getMembership, type Membership } from '../accounts';
import { viewHasTask } from './queries';
import { submissions } from './schema';

type SubmissionRow = typeof submissions.$inferSelect;

type ReceiptRow = Pick<
  SubmissionRow,
  'id' | 'taskId' | 'version' | 'sha256' | 'arrivedAt' | 'late'
>;

function receiptOf(row: ReceiptRow): Receipt {
  return {
    submissionId: row.id,
    taskId: row.taskId,
    version: row.version,
    sha256: row.sha256,
    arrivedAt: new Date(row.arrivedAt).toISOString(),
    late: row.late,
  };
}

/** Rule 1: the first receipt when the retry key was used for this exam and task, else CONFLICT. */
function resent(row: SubmissionRow, examId: string, taskId: string): Receipt {
  if (row.examId !== examId || row.taskId !== taskId) {
    throw new ApiError('CONFLICT', 'This retryKey was already used for another exam or task');
  }
  return receiptOf(row);
}

async function findByRetryKey(db: Db, studentId: string, retryKey: string) {
  return db
    .select()
    .from(submissions)
    .where(and(eq(submissions.studentId, studentId), eq(submissions.retryKey, retryKey)))
    .get();
}

const finishedError = () => new ApiError('EXAM_CLOSED', 'You have finished this exam');

/** submissions.create, with the rules of api.md #20 in their order. */
export async function createSubmission(
  db: Db,
  input: { membership: Membership; taskId: string; body: SubmitBody; now: number },
): Promise<Receipt> {
  const { membership, taskId, body, now } = input;
  const { examId, userId: studentId } = membership;

  // 1. A resend with the same retry key returns the first receipt, or CONFLICT when the key was
  // used for another exam or task; no other check runs.
  const existing = await findByRetryKey(db, studentId, body.retryKey);
  if (existing) return resent(existing, examId, taskId);

  // 2. State, finished exam (S53), version and task. The count is checked in the insert (step 4),
  // so that submissions sent at the same time can't get past the limit. One query reads the exam and
  // looks for the task in the current version's student view, never the snapshot (CAP-5).
  const exam = await db
    .select({
      phase: exams.phase,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      closedAt: exams.closedAt,
      practice: exams.practice,
      currentVersion: exams.currentVersion,
      storedVersion: examVersions.version, // null when the current version has no row
      hasTask: viewHasTask(examVersions.studentView, taskId),
    })
    .from(exams)
    .leftJoin(
      examVersions,
      and(eq(examVersions.examId, exams.id), eq(examVersions.version, exams.currentVersion)),
    )
    .where(eq(exams.id, examId))
    .get();
  if (!exam) {
    // The access check already found the caller's membership, and no endpoint deletes an exam.
    throw new Error(`Exam ${examId} has a member but no row`);
  }
  const state = stateOf(exam, now);
  if (state === 'draft' || state === 'scheduled') {
    throw new ApiError('EXAM_NOT_OPEN', 'The exam has not opened yet');
  }
  if (state === 'released') throw new ApiError('EXAM_CLOSED', 'The exam is released');
  if (membership.finishedAt !== null) throw finishedError();
  if (body.version > exam.currentVersion) {
    throw new ApiError('BAD_REQUEST', 'version is not between 1 and the current version');
  }
  if (exam.storedVersion === null) {
    throw new Error(`Exam ${examId} has no row for its current version ${exam.currentVersion}`);
  }
  if (exam.hasTask !== 1) {
    throw new ApiError('NOT_FOUND', 'The task is not in the current version');
  }

  // 3. Hash, arrival time and the late flag. A practice exam is never late (isOnTime);
  // in state closed the arrival is past the grace period, so the submission is late (rule 5).
  const late = !isOnTime(exam, now);
  const row: SubmissionRow = {
    id: crypto.randomUUID(),
    examId,
    taskId,
    studentId,
    version: body.version,
    code: body.code,
    sha256: await sha256Hex(body.code),
    arrivedAt: now,
    late,
    lateDecision: late ? 'pending' : null,
    lateDecidedBy: null,
    lateDecidedAt: null,
    retryKey: body.retryKey,
  };

  // 4. Insert only while the student has fewer than LIMITS.submissionsPerTask submissions for
  // this task and hasn't finished the exam, in one statement, so D1 checks and writes together.
  // When no row comes back, a resend with the same retry key won the unique key, the student
  // finished the exam after step 2, or the limit was reached.
  const inserted = await db.all<{ id: string }>(sql`
    INSERT INTO submissions (id, exam_id, task_id, student_id, version, code, sha256, arrived_at, late, late_decision, retry_key)
    SELECT ${row.id}, ${examId}, ${taskId}, ${studentId}, ${row.version}, ${row.code}, ${row.sha256}, ${now}, ${late ? 1 : 0}, ${row.lateDecision}, ${row.retryKey}
    WHERE (SELECT count(*) FROM submissions
           WHERE exam_id = ${examId} AND task_id = ${taskId} AND student_id = ${studentId}) < ${LIMITS.submissionsPerTask}
      AND EXISTS (SELECT 1 FROM exam_members
                  WHERE exam_id = ${examId} AND user_id = ${studentId} AND finished_at IS NULL)
    ON CONFLICT (student_id, retry_key) DO NOTHING
    RETURNING id`);
  if (inserted.length === 1) return receiptOf(row);
  const winner = await findByRetryKey(db, studentId, body.retryKey);
  if (winner) return resent(winner, examId, taskId);
  if ((await getMembership(db, examId, studentId))?.finishedAt) throw finishedError();
  throw new ApiError(
    'LIMIT_EXCEEDED',
    `At most ${LIMITS.submissionsPerTask} submissions per student per task`,
  );
}

/** SQL: the ID of every task in any version of the exam `examId`. */
function examTaskIds(examId: string): SQL {
  return sql`SELECT DISTINCT json_extract(task.value, '$.id') FROM ${examVersions}
    JOIN json_each(${examVersions.studentView}, '$.tasks') AS task
    WHERE ${examVersions.examId} = ${examId}`;
}

/** submissions.mine: the student's receipts in this exam, newest first (api.md #21). */
export async function listMyReceipts(
  db: Db,
  examId: string,
  studentId: string,
): Promise<MySubmissionsResponse> {
  // Only the receipt's columns: a student can have 50 submissions of 100 KB per task.
  const rows = await db
    .select({
      id: submissions.id,
      taskId: submissions.taskId,
      version: submissions.version,
      sha256: submissions.sha256,
      arrivedAt: submissions.arrivedAt,
      late: submissions.late,
    })
    .from(submissions)
    // The task IDs let SQLite use the (exam_id, task_id, student_id) index, so it reads only this
    // student's rows in this exam, not their rows in every exam (CAP-8). Every submission's task
    // is in some version: submissions.create takes only the current version's tasks, and version
    // rows are never deleted (data-model.md).
    .where(
      and(
        eq(submissions.examId, examId),
        sql`${submissions.taskId} IN (${examTaskIds(examId)})`,
        eq(submissions.studentId, studentId),
      ),
    )
    // Two submissions can arrive in the same millisecond; the later insert comes first.
    .orderBy(desc(submissions.arrivedAt), desc(sql`rowid`));
  return { receipts: rows.map(receiptOf) };
}
