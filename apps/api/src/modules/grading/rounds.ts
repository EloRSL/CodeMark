import { asc, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { gradingRounds } from './schema';

/** The grading rounds of these submissions (S46), by submission, then round. Reads only their rows. */
export async function getGradingRounds(db: Db, submissionIds: string[]) {
  return db
    .select({
      submissionId: gradingRounds.submissionId,
      round: gradingRounds.round,
      points: gradingRounds.points,
      createdAt: gradingRounds.createdAt,
    })
    .from(gradingRounds)
    .where(inArray(gradingRounds.submissionId, submissionIds))
    .orderBy(asc(gradingRounds.submissionId), asc(gradingRounds.round));
}
