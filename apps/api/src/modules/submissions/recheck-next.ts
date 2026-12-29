import type { ExamContent, RecheckBatch, RecheckItem } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { eq, gt, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getExamState, getFinalVersion } from '../exams';
import { getCountedSubmissions, type CountedSubmission } from './queries';
import { hiddenResults, sandboxQueue, sandboxStatus, submissions } from './schema';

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

  const unchecked = await uncheckedOf(db, examId);
  if (unchecked.length === 0) return { items: [], remaining: 0, sandbox: false };
  // rule 5: the server sandbox checks this exam now, so the browser waits (S44)
  if (await sandboxChecks(db, examId, now)) {
    return { items: [], remaining: unchecked.length, sandbox: true };
  }
  const final = await getFinalVersion(db, examId);
  const items = await itemsOf(db, final, unchecked.slice(0, limit));
  return { items, remaining: unchecked.length - items.length, sandbox: false };
}

/** The exam's counted submissions without a check result, oldest arrived_at first (#24 rule 1). */
export async function uncheckedOf(db: Db, examId: string): Promise<CountedSubmission[]> {
  const counted = await getCountedSubmissions(db, examId);

  const checked = await db
    .select({ submissionId: hiddenResults.submissionId })
    .from(submissions)
    .innerJoin(hiddenResults, eq(hiddenResults.submissionId, submissions.id))
    .where(eq(submissions.examId, examId));

  const checkedIds = new Set(checked.map((row) => row.submissionId));
  return counted.filter((row) => !checkedIds.has(row.submissionId));
}

/** The items of these unchecked submissions: hidden inputs only (#24 rules 2 and 3, SEC-2). */
export async function itemsOf(
  db: Db,
  final: { version: number; snapshot: ExamContent },
  batch: CountedSubmission[],
): Promise<RecheckItem[]> {
  if (batch.length === 0) return [];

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

  return batch.map((row) => {
    const task = final.snapshot.tasks.find((task) => task.id === row.taskId);
    const code = codeById.get(row.submissionId);

    if (!task || code === undefined) {
      throw new Error(`Missing task or code for submission ${row.submissionId}`);
    }

    return {
      submissionId: row.submissionId,
      version: final.version,
      code,
      ...(languageOf(task) !== 'python' && { language: task.language }),
      timeLimitMs: task.timeLimitMs,
      tests: task.tests
        .filter((test) => test.visibility === 'hidden')
        .map((test) => ({ testId: test.id, input: test.input })),
    };
  });
}

/** The exam is on the sandbox's queue and the sandbox's last batch may still be running. */
async function sandboxChecks(db: Db, examId: string, now: number): Promise<boolean> {
  const row = await db
    .select({ one: sql`1` })
    .from(sandboxQueue)
    .innerJoin(sandboxStatus, gt(sandboxStatus.seenUntil, now))
    .where(eq(sandboxQueue.examId, examId))
    .get();
  return row !== undefined;
}
