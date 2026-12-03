import type { ConfirmAllResponse, ConfirmBody, ScoreRecord } from '@codemark/contracts';
import { eq } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { submissions } from '../../db/schema';
import { ApiError } from '../../http/errors';
import { getFinalVersion } from '../exams';
import { notifyQuery } from '../platform';
import { getSubmission } from '../submissions';
import { closedExam, toScoreRecord, type RecordRow } from './records';
import { scoreHistory, scoreRecords } from './schema';

// review.confirm (api.md #30) and review.confirmAll (#31). Only these change confirmed points.

type Confirmation = { points: number; comment: string | null };

/**
 * The record update and its history row (rule 2). released_at is written only in state released:
 * writing back the value read before could undo a release that ran in between.
 *
 * shortcut: the update trusts what was read before it, so two rare races remain. A new suggestion
 * (ADR3-2) that lands between the read and the write loses its `new_suggestion` mark. A suggested
 * record confirmed while the release runs stays without released_at; the release needs every
 * counted record confirmed, so only a submission that doesn't count gets there.
 */
function confirmQueries(
  db: Db,
  record: RecordRow,
  next: Confirmation,
  ctx: { professorId: string; released: boolean; now: number },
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
        ...(ctx.released ? { releasedAt: ctx.now } : {}),
        updatedAt: ctx.now,
      })
      .where(eq(scoreRecords.id, record.id)),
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

  // Rule 3: nothing changes, so nothing is written.
  if (
    record.state === 'confirmed' &&
    record.points === points &&
    record.comment === comment &&
    !record.newSuggestion
  ) {
    return toScoreRecord(record);
  }

  const released = state === 'released';
  const writes: BatchItem[] = confirmQueries(
    db,
    record,
    { points, comment },
    { professorId, released, now },
  );
  // Rule 4: the student sees the new score, so they hear about it.
  if (released && (record.points !== points || record.releasedAt === null)) {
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
        { professorId, released, now },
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
