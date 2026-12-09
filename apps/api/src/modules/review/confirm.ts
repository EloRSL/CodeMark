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

const CHANGED = 'NOT NULL constraint failed: score_history.new_state';

/**
 * The history row and the record update (rule 2), in that order. The history row is written only
 * while the record still holds what was read: otherwise its new_state is NULL, which the column
 * refuses, so D1 rolls the whole batch back and nothing is written (see `writeConfirmations`).
 * released_at is decided by the exam's phase when the update runs, so a release that lands after
 * the read still releases the record.
 */
function confirmQueries(
  db: Db,
  record: RecordRow,
  next: Confirmation,
  ctx: { professorId: string; examId: string; now: number },
): [BatchItem, BatchItem] {
  // Every column a suggestion or a confirm writes, so the professor confirms what they saw; not
  // released_at, which the release may set meanwhile. The quotes compare as their stored JSON.
  const asRead = and(
    eq(scoreRecords.state, record.state),
    eq(scoreRecords.newSuggestion, record.newSuggestion),
    eq(scoreRecords.flagged, record.flagged),
    sql`${scoreRecords.points} IS ${record.points}`,
    sql`${scoreRecords.comment} IS ${record.comment}`,
    sql`${scoreRecords.suggestedPoints} IS ${record.suggestedPoints}`,
    sql`${scoreRecords.reason} IS ${record.reason}`,
    sql`${scoreRecords.source} IS ${record.source}`,
    sql`${scoreRecords.aiRequestId} IS ${record.aiRequestId}`,
    sql`${scoreRecords.quotes} IS ${record.quotes && JSON.stringify(record.quotes)}`,
  );
  // For confirmations the history holds the old and new confirmed points (data-model.md).
  // Stryker disable StringLiteral: the INSERT ... SELECT goes by position; Drizzle needs the aliases only for its types
  const history = db
    .select({
      id: sql<string>`${crypto.randomUUID()}`.as('id'),
      scoreRecordId: scoreRecords.id,
      oldPoints: scoreRecords.points,
      newPoints: sql<number>`${next.points}`.as('new_points'),
      oldState: scoreRecords.state,
      newState: sql<'confirmed'>`CASE WHEN ${asRead} THEN 'confirmed' END`.as('new_state'),
      actorId: sql<string>`${ctx.professorId}`.as('actor_id'),
      at: sql<number>`${ctx.now}`.as('at'),
      note: sql<string | null>`${next.comment}`.as('note'),
    })
    .from(scoreRecords)
    .where(eq(scoreRecords.id, record.id));
  // Stryker restore StringLiteral
  return [
    db.insert(scoreHistory).select(history),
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
  ];
}

/** Runs the batch; a record that changed since it was read rolls it all back (409). */
async function writeConfirmations(db: Db, writes: [BatchItem, ...BatchItem[]]): Promise<void> {
  try {
    await db.batch(writes);
  } catch (error) {
    if (error instanceof Error && error.message.includes(CHANGED)) {
      throw new ApiError('CONFLICT', 'The score changed while it was being confirmed; reload it');
    }
    throw error;
  }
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
  await writeConfirmations(db, [first!, ...rest]);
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
  if (first) await writeConfirmations(db, [first, ...rest]);
  return { confirmed };
}
