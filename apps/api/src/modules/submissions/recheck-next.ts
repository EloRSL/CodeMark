import type { RecheckBatch } from '@codemark/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getExamState, getFinalVersion } from '../exams';
import { getCountedSubmissions } from './queries';
import { hiddenResults, submissions } from './schema';

/** recheck.next (api.md #24). */
export async function nextRecheck(
  db: Db,
  examId: string,
  limit: number,
  now: number,
): Promise<RecheckBatch> {
  const state = await getExamState(db, examId, now);

  if (state !== 'closed' && state !== 'released') {
    throw new ApiError('CONFLICT', 'The exam is not closed or released');
  }

  const counted = await getCountedSubmissions(db, examId);

  const checked = await db
    .select({ submissionId: hiddenResults.submissionId })
    .from(submissions)
    .innerJoin(hiddenResults, eq(hiddenResults.submissionId, submissions.id))
    .where(eq(submissions.examId, examId));

  const checkedIds = new Set(checked.map((row) => row.submissionId));
  const unchecked = counted.filter((row) => !checkedIds.has(row.submissionId));
  const batch = unchecked.slice(0, limit);

  if (batch.length === 0) {
    return { items: [], remaining: 0, sandbox: false };
  }

  const final = await getFinalVersion(db, examId);

  const codes = await db
    .select({ id: submissions.id, code: submissions.code })
    .from(submissions)
    .where(
      inArray(
        submissions.id,
        batch.map((row) => row.submissionId),
      ),
    );

  const codeById = new Map(codes.map((row) => [row.id, row.code]));

  const items = batch.map((row) => {
    const task = final.snapshot.tasks.find((task) => task.id === row.taskId);
    const code = codeById.get(row.submissionId);

    if (!task || code === undefined) {
      throw new Error(`Missing task or code for submission ${row.submissionId}`);
    }

    return {
      submissionId: row.submissionId,
      version: final.version,
      code,
      timeLimitMs: task.timeLimitMs,
      tests: task.tests
        .filter((test) => test.visibility === 'hidden')
        .map((test) => ({ testId: test.id, input: test.input })),
    };
  });

  // shortcut: the sandbox's API side (S44) isn't built yet, so the browser always checks; replaced on this branch
  return { items, remaining: unchecked.length - items.length, sandbox: false };
}
