import type { ConfirmAllResponse, ConfirmBody, ScoreRecord } from '@codemark/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { exams, submissions } from '../../db/schema';
import { ApiError } from '../../http/errors';
import { getFinalVersion } from '../exams';
import { notifyQuery } from '../platform';
import { getSubmission } from '../submissions';
import { closedExam, toScoreRecord, type RecordRow } from './records';
import { scoreHistory, scoreRecords } from './schema';

// review.confirm (api.md #30) and review.confirmAll (#31). Only these change confirmed points.

type Confirmation = { points: number; comment: string | null };

/**
 * The record update and its history row (rule 2). released_at is decided by the exam's phase when
 * the update runs, so a release that lands after the read still releases the record.
 *
 * shortcut: the update writes from what was read just before it, so a write that lands in between
 * is lost: a new suggestion (ADR3-2) loses its `new_suggestion` mark, and a confirm in another tab
 * is overwritten by "Accept all"; make the update conditional on the read values (409 when it
 * changes nothing) if regrades and confirms start to overlap.
 */
function confirmQueries(
  db: Db,
  record: RecordRow,
  next: Confirmation,
  ctx: { professorId: string; examId: string; now: number },
): [BatchItem, BatchItem] {
  return [
    db
      .update(scoreRecords)
      .set({
        state: 'confirmed',
        points: next.points,
        comment: next.comment,
        confirmedBy: ctx.professorId,
        confirmedAt: ctx.now,
        newSuggestion: false,
        releasedAt: sql`CASE WHEN ${exams.phase} = 'released' THEN ${ctx.now} ELSE ${scoreRecords.releasedAt} END`,
        updatedAt: ctx.now,
      })
      .from(exams) // a join, as G3 allows
      .where(and(eq(scoreRecords.id, record.id), eq(exams.id, ctx.examId))),
    // For confirmations the history holds the old and new confirmed points (data-model.md).
    db.insert(scoreHistory).values({
      id: crypto.randomUUID(),
      scoreRecordId: record.id,
      oldPoints: record.points,
      newPoints: next.points,
      oldState: record.state,
      newState: 'confirmed',
      actorId: ctx.professorId,
      at: ctx.now,
      note: next.comment,
    }),
  ];
}

export async function confirmScore(
  db: Db,
  input: {
    examId: string;
    scoreRecordId: string;
    professorId: string;
    body: ConfirmBody;
    now: number;
  },
): Promise<ScoreRecord> {
  const { examId, scoreRecordId, professorId, body, now } = input;
  const found = await db
    .select({ record: scoreRecords, taskId: submissions.taskId, studentId: submissions.studentId })
    .from(scoreRecords)
    .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
    .where(eq(scoreRecords.id, scoreRecordId))
    .get();
  if (!found) throw new Error(`Score record ${scoreRecordId} passed the scope check but is gone`);
  const { record, taskId, studentId } = found;
  const { state } = await closedExam(db, examId, now);

  const { snapshot } = await getFinalVersion(db, examId);
  const criterion = snapshot.tasks
    .find((task) => task.id === taskId)
    ?.criteria.find((c) => c.id === record.criterionId);
  if (!criterion) {
    // data-model.md: a record exists only for criteria of the final version.
    throw new Error(`Score record ${record.id} is for a criterion outside the final version`);
  }

  // Rule 1.
  const points = body.points ?? record.suggestedPoints;
  if (points === null) {
    throw new ApiError('BAD_REQUEST', 'Give points: this score has no suggestion to keep');
  }
  if (points > criterion.maxPoints) {
    throw new ApiError('BAD_REQUEST', `points is more than the criterion's ${criterion.maxPoints}`);
  }
  const comment = body.comment === undefined ? record.comment : body.comment;

  // Rule 3: nothing changes, so nothing is written. A suggested record has no points, so equal
  // points mean it is already confirmed.
  if (record.points === points && record.comment === comment && !record.newSuggestion) {
    return toScoreRecord(record);
  }

  const released = state === 'released';
  const writes: BatchItem[] = confirmQueries(
    db,
    record,
    { points, comment },
    {
      professorId,
      examId,
      now,
    },
  );
  // Rule 4: the student sees the new score, so they hear about it. A record that wasn't released
  // before was suggested, so its points were null and changed.
  if (released && record.points !== points) {
    writes.push(
      notifyQuery(
        db,
        { examId, userId: studentId, kind: 'grade_changed', payload: { taskId } },
        now,
      ),
    );
  }
  const [first, ...rest] = writes;
  await db.batch([first!, ...rest]);
  return toScoreRecord({
    ...record,
    state: 'confirmed',
    points,
    comment,
    confirmedBy: professorId,
    confirmedAt: now,
    newSuggestion: false,
    releasedAt: released ? now : record.releasedAt,
    updatedAt: now,
  });
}

export async function confirmAll(
  db: Db,
  input: { examId: string; submissionId: string; professorId: string; now: number },
): Promise<ConfirmAllResponse> {
  const { examId, submissionId, professorId, now } = input;
  const { state } = await closedExam(db, examId, now);
  const submission = await getSubmission(db, submissionId);
  if (!submission) throw new Error(`Submission ${submissionId} passed the scope check but is gone`);
  const records = await db
    .select()
    .from(scoreRecords)
    .where(eq(scoreRecords.submissionId, submissionId));

  // Records without a suggestion and records already confirmed stay as they are.
  const released = state === 'released';
  const writes = records
    .filter((record) => record.state === 'suggested' && record.suggestedPoints !== null)
    .flatMap((record) =>
      confirmQueries(
        db,
        record,
        { points: record.suggestedPoints!, comment: record.comment },
        { professorId, examId, now },
      ),
    );
  const confirmed = writes.length / 2;
  if (released && confirmed > 0) {
    writes.push(
      notifyQuery(
        db,
        {
          examId,
          userId: submission.studentId,
          kind: 'grade_changed',
          payload: { taskId: submission.taskId },
        },
        now,
      ),
    );
  }
  const [first, ...rest] = writes;
  if (first) await db.batch([first, ...rest]);
  return { confirmed };
}
