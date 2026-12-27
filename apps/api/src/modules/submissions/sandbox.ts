import {
  LIMITS,
  type Language,
  type RecheckSubmitResponse,
  type SandboxBatch,
  type SandboxSubmitBody,
} from '@codemark/contracts';
import { languageOf, stateOf } from '@codemark/core';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { exams } from '../../db/schema';
import { getExam, getFinalVersion } from '../exams';
import { submitRecheck } from './recheck';
import { itemsOf, uncheckedOf } from './recheck-next';
import { sandboxQueue, sandboxStatus } from './schema';

// The server sandbox's API side (S44, api.md #36 and #37, SEC-14).

/**
 * Puts the exam on the sandbox's queue, or moves it to the back with no open batch, but only while
 * `condition` holds (internal-interfaces.md section 3, submissions).
 */
export function sandboxQueueQuery(db: Db, examId: string, now: number, condition: SQL): BatchItem {
  return db
    .insert(sandboxQueue)
    .select(
      db
        .select({
          examId: sql<string>`${examId}`.as('exam_id'),
          queuedAt: sql<number>`${now}`.as('queued_at'),
          openBatches: sql<number>`0`.as('open_batches'),
        })
        .from(sql`(SELECT 1)`)
        // SQLite needs a WHERE in an INSERT ... SELECT with ON CONFLICT
        .where(condition),
    )
    .onConflictDoUpdate({ target: sandboxQueue.examId, set: { queuedAt: now, openBatches: 0 } });
}

/** For closeDueExams' `also`: queues the exam only from the run that closed it. */
export const queueClosedExam = (db: Db, now: number) => (examId: string) => [
  sandboxQueueQuery(
    db,
    examId,
    now,
    sql`EXISTS (SELECT 1 FROM ${exams} WHERE ${exams.id} = ${examId} AND ${exams.closedAt} = ${now})`,
  ),
];

const seenUntil = (db: Db, until: number) =>
  db
    .insert(sandboxStatus)
    .values({ id: 1, seenUntil: until })
    .onConflictDoUpdate({ target: sandboxStatus.id, set: { seenUntil: until } });

/** sandbox.next (api.md #36). */
export async function nextSandbox(
  db: Db,
  now: number,
  languages: Language[],
): Promise<SandboxBatch> {
  const head = await db
    .select()
    .from(sandboxQueue)
    .orderBy(asc(sandboxQueue.queuedAt), asc(sandboxQueue.examId))
    .limit(1)
    .get();
  if (!head) {
    await seenUntil(db, now + LIMITS.sandboxSeenMs);
    return { examId: null, items: [] };
  }
  const { examId } = head;
  // a later queueing changes queued_at, so this never deletes an exam with new work (rules 2, 5)
  const dropHead = db
    .delete(sandboxQueue)
    .where(and(eq(sandboxQueue.examId, examId), eq(sandboxQueue.queuedAt, head.queuedAt)));
  if (head.openBatches >= LIMITS.sandboxTries) {
    // rule 2: its batch never came back, so the professor's browser checks the exam
    await dropHead;
    return { examId, items: [] };
  }
  // rule 3: only the cron's close and late work of a closed exam queue it, so this is broken data
  const exam = await getExam(db, examId);
  const state = exam && stateOf(exam, now);
  if (state !== 'closed' && state !== 'released') {
    throw new Error(`Exam ${examId} is on the sandbox's queue in state ${state ?? 'missing'}`);
  }
  const final = await getFinalVersion(db, examId);
  // the browser checks the languages the sandbox didn't name, once the exam is off the queue (rule 4)
  const left = new Set(
    final.snapshot.tasks.filter((t) => !languages.includes(languageOf(t))).map((t) => t.id),
  );
  const unchecked = (await uncheckedOf(db, examId)).filter((row) => !left.has(row.taskId));
  const items = await itemsOf(db, final, unchecked.slice(0, LIMITS.recheckBatchSize));
  if (items.length === 0) {
    await db.batch([dropHead, seenUntil(db, now + LIMITS.sandboxSeenMs)]);
    return { examId, items: [] };
  }
  // the browser waits as long as the sandbox may take for this batch (rule 6)
  const batchMs = items.reduce((sum, item) => sum + item.timeLimitMs * item.tests.length, 0);
  await db.batch([
    db
      .update(sandboxQueue)
      .set({ openBatches: sql`${sandboxQueue.openBatches} + 1` })
      .where(eq(sandboxQueue.examId, examId)),
    seenUntil(db, now + LIMITS.sandboxSeenMs + batchMs),
  ]);
  return { examId, items };
}

/** sandbox.submit (api.md #37). */
export async function submitSandbox(
  db: Db,
  body: SandboxSubmitBody,
  now: number,
): Promise<RecheckSubmitResponse> {
  const { examId, results } = body;
  return submitRecheck(db, {
    examId,
    checkedBy: null,
    body: { results },
    now,
    // the batch came back, so the sandbox may try the exam again (#36 rule 2)
    also: [db.update(sandboxQueue).set({ openBatches: 0 }).where(eq(sandboxQueue.examId, examId))],
  });
}
