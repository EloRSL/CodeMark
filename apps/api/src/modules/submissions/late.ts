import type { LateDecisionBody, Ok } from '@codemark/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { notifyIfQuery } from '../platform';
import { getSubmission } from './queries';
import { submissions } from './schema';

/** submissions.lateDecision (api.md #23). */
export async function decideLate(
  db: Db,
  input: { submissionId: string; professorId: string; body: LateDecisionBody; now: number },
): Promise<Ok> {
  const { submissionId, professorId, body, now } = input;
  const submission = await getSubmission(db, submissionId);
  // The registry's submission scope already answered 404 for an unknown ID.
  if (!submission) throw new Error(`submission ${submissionId} vanished after its access check`);
  // Both statements check that the decision is pending, so neither acts on an on-time or decided
  // submission, nor on one decided after the read (review.md checklist): no second notice.
  const pending = and(eq(submissions.id, submissionId), eq(submissions.lateDecision, 'pending'));
  const [, decided] = await db.batch([
    notifyIfQuery(
      db,
      {
        examId: submission.examId,
        userId: submission.studentId,
        kind: 'late_decision',
        payload: { submissionId, taskId: submission.taskId, decision: body.decision },
      },
      now,
      sql`EXISTS (SELECT 1 FROM ${submissions} WHERE ${pending})`,
    ),
    db
      .update(submissions)
      .set({ lateDecision: body.decision, lateDecidedBy: professorId, lateDecidedAt: now })
      .where(pending)
      .returning({ id: submissions.id }),
  ]);
  if (decided.length === 0) {
    throw new ApiError('CONFLICT', 'The submission is not late, or its decision is not pending');
  }
  return { ok: true };
}
