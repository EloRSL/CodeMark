import { ScoreSuggestion, type ExamState, type ScoreRecord } from '@codemark/contracts';
import { stateOf } from '@codemark/core';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { hiddenResults, submissions } from '../../db/schema';
import { ApiError } from '../../http/errors';
import { getExam } from '../exams';
import { scoreRecords } from './schema';

// Helpers the review endpoints share.

export type RecordRow = typeof scoreRecords.$inferSelect;
export type ExamRecord = NonNullable<Awaited<ReturnType<typeof getExam>>>;

const Suggestion = ScoreSuggestion.omit({ criterionId: true });

export const isoOrNull = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

/** The exam row and its state. The access check found the caller's membership, so it exists. */
export async function examAndState(
  db: Db,
  examId: string,
  now: number,
): Promise<{ exam: ExamRecord; state: ExamState }> {
  const exam = await getExam(db, examId);
  if (!exam) throw new Error(`Exam ${examId} has a member but no row`);
  return { exam, state: stateOf(exam, now) };
}

/** For the endpoints that answer 409 CONFLICT unless the state is closed or released. */
export async function closedExam(
  db: Db,
  examId: string,
  now: number,
): Promise<{ exam: ExamRecord; state: 'closed' | 'released' }> {
  const { exam, state } = await examAndState(db, examId, now);
  if (state !== 'closed' && state !== 'released') {
    throw new ApiError('CONFLICT', `The exam is ${state}, not closed or released`);
  }
  return { exam, state };
}

/** A score_records row as the API sends it. The suggestion columns are checked on read (DM-2). */
export function toScoreRecord(row: RecordRow): ScoreRecord {
  return {
    id: row.id,
    submissionId: row.submissionId,
    criterionId: row.criterionId,
    state: row.state,
    points: row.points,
    suggestion:
      row.suggestedPoints === null
        ? null
        : Suggestion.parse({
            points: row.suggestedPoints,
            reason: row.reason,
            quotes: row.quotes,
            source: row.source,
            flagged: row.flagged,
          }),
    newSuggestion: row.newSuggestion,
    comment: row.comment,
    confirmedAt: isoOrNull(row.confirmedAt),
    releasedAt: isoOrNull(row.releasedAt),
  };
}

/** IDs of the exam's submissions that have a check result: one read, not one per submission. */
export async function checkedIds(db: Db, examId: string): Promise<Set<string>> {
  const rows = await db
    .select({ submissionId: hiddenResults.submissionId })
    .from(hiddenResults)
    .innerJoin(submissions, eq(submissions.id, hiddenResults.submissionId))
    .where(eq(submissions.examId, examId));
  return new Set(rows.map((row) => row.submissionId));
}

/** The state of every score record of the exam's submissions, grouped by submission. */
export async function recordStates(db: Db, examId: string) {
  const rows = await db
    .select({
      submissionId: scoreRecords.submissionId,
      criterionId: scoreRecords.criterionId,
      state: scoreRecords.state,
      suggestedPoints: scoreRecords.suggestedPoints,
      newSuggestion: scoreRecords.newSuggestion,
    })
    .from(scoreRecords)
    .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
    .where(eq(submissions.examId, examId));
  return Map.groupBy(rows, (row) => row.submissionId);
}
