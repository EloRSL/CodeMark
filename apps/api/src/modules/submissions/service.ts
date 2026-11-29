import { LIMITS, type Receipt, type SubmitBody } from '@codemark/contracts';
import { isOnTime, sha256Hex, stateOf } from '@codemark/core';
import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getExam, getVersion } from '../exams';
import { submissions } from './schema';

type SubmissionRow = typeof submissions.$inferSelect;

function receiptOf(row: SubmissionRow): Receipt {
  return {
    submissionId: row.id,
    taskId: row.taskId,
    version: row.version,
    sha256: row.sha256,
    arrivedAt: new Date(row.arrivedAt).toISOString(),
    late: row.late,
  };
}

async function findByRetryKey(db: Db, studentId: string, retryKey: string) {
  return db
    .select()
    .from(submissions)
    .where(and(eq(submissions.studentId, studentId), eq(submissions.retryKey, retryKey)))
    .get();
}

/** submissions.create, with the rules of api.md #20 in their order. */
export async function createSubmission(
  db: Db,
  input: { examId: string; taskId: string; studentId: string; body: SubmitBody; now: number },
): Promise<Receipt> {
  const { examId, taskId, studentId, body, now } = input;

  // 1. A resend with the same retry key returns the first receipt; no other check runs.
  const existing = await findByRetryKey(db, studentId, body.retryKey);
  if (existing) return receiptOf(existing);

  // 2. State, version, task and count.
  const exam = await getExam(db, examId);
  if (!exam) throw new ApiError('NOT_FOUND', 'No such exam');
  const state = stateOf(exam, now);
  if (state === 'draft' || state === 'scheduled') {
    throw new ApiError('EXAM_NOT_OPEN', 'The exam has not opened yet');
  }
  if (state === 'released') throw new ApiError('EXAM_CLOSED', 'The exam is released');
  if (body.version > exam.currentVersion) {
    throw new ApiError('BAD_REQUEST', 'version is not between 1 and the current version');
  }
  const current = await getVersion(db, examId, exam.currentVersion);
  if (!current) {
    throw new Error(`Exam ${examId} has no row for its current version ${exam.currentVersion}`);
  }
  if (!current.snapshot.tasks.some((task) => task.id === taskId)) {
    throw new ApiError('NOT_FOUND', 'The task is not in the current version');
  }
  const counted = await db
    .select({ n: count() })
    .from(submissions)
    .where(
      and(
        eq(submissions.examId, examId),
        eq(submissions.taskId, taskId),
        eq(submissions.studentId, studentId),
      ),
    )
    .get();
  if ((counted?.n ?? 0) >= LIMITS.submissionsPerTask) {
    throw new ApiError(
      'LIMIT_EXCEEDED',
      `At most ${LIMITS.submissionsPerTask} submissions per student per task`,
    );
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

  // 4. Insert, then return the receipt. A concurrent resend with the same retry key
  // hits the unique key: read the row that won and return its receipt.
  const inserted = await db
    .insert(submissions)
    .values(row)
    .onConflictDoNothing({ target: [submissions.studentId, submissions.retryKey] })
    .returning({ id: submissions.id });
  if (inserted.length === 1) return receiptOf(row);
  const winner = await findByRetryKey(db, studentId, body.retryKey);
  if (!winner) {
    throw new Error(`The insert for retry key ${body.retryKey} conflicted, but no row has it`);
  }
  return receiptOf(winner);
}
