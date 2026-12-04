import {
  StoredTestResult,
  type RecheckSubmitBody,
  type RecheckSubmitResponse,
} from '@codemark/contracts';
import { testPassed } from '@codemark/core';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getExamState, getFinalVersion } from '../exams';
import { enqueueQuery } from '../platform';
import { hiddenResults, submissions } from './schema';

/** recheck.submit (api.md #25), written by lukaazman. */
export async function submitRecheck(
  db: Db,
  input: { examId: string; professorId: string; body: RecheckSubmitBody; now: number },
): Promise<RecheckSubmitResponse> {
  const { examId, professorId, body, now } = input;
  const state = await getExamState(db, examId, now);
  if (state !== 'closed' && state !== 'released') {
    throw new ApiError('CONFLICT', 'The exam is not closed or released');
  }
  const final = await getFinalVersion(db, examId);
  const ids = body.results.map((r) => r.submissionId);
  const rows = await db
    .select({
      id: submissions.id,
      taskId: submissions.taskId,
      studentId: submissions.studentId,
      checked: hiddenResults.submissionId,
    })
    .from(submissions)
    .leftJoin(hiddenResults, eq(hiddenResults.submissionId, submissions.id))
    .where(and(eq(submissions.examId, examId), inArray(submissions.id, ids)))
    .all();

  // shortcut: reads the counted-submission rule (data-model.md) itself, until bjaksic84's
  // getCountedSubmissions exists (review task 2, M2)
  const candidates = await db
    .select({
      id: submissions.id,
      taskId: submissions.taskId,
      studentId: submissions.studentId,
      late: submissions.late,
      arrivedAt: submissions.arrivedAt,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.examId, examId),
        inArray(submissions.studentId, [...new Set(rows.map((r) => r.studentId))]),
        or(eq(submissions.late, false), eq(submissions.lateDecision, 'accepted')),
      ),
    )
    .all();
  const counted = new Map<string, (typeof candidates)[number]>();
  for (const c of candidates) {
    const key = `${c.studentId}/${c.taskId}`;
    const best = counted.get(key);
    // an accepted late submission wins over on-time ones, then the latest
    const newer = best && (Number(c.late) - Number(best.late) || c.arrivedAt - best.arrivedAt) > 0;
    if (!best || newer) counted.set(key, c);
  }

  const stored: { submissionId: string; results: StoredTestResult[] }[] = [];
  for (const result of body.results) {
    if (result.version !== final.version) {
      throw new ApiError('BAD_REQUEST', `version ${result.version} is not the final version`);
    }
    const row = rows.find((r) => r.id === result.submissionId);
    const task = final.snapshot.tasks.find((t) => t.id === row?.taskId);
    if (
      !row ||
      !task ||
      row.checked ||
      counted.get(`${row.studentId}/${row.taskId}`)?.id !== row.id
    )
      continue;

    const hidden = task.tests.filter((t) => t.visibility === 'hidden');
    const testIds = result.outputs.map((o) => o.testId);
    if (testIds.join() !== hidden.map((t) => t.id).join()) {
      throw new ApiError(
        'BAD_REQUEST',
        `outputs of ${row.id} are not the hidden tests of its task in order`,
      );
    }
    stored.push({
      submissionId: row.id,
      results: StoredTestResult.array().parse(
        result.outputs.map((o, i) => ({ ...o, passed: testPassed(o, hidden[i]!.expectedOutput) })),
      ),
    });
  }

  const statements: BatchItem[] = stored.flatMap(({ submissionId, results }) => [
    db
      .insert(hiddenResults)
      .values({
        submissionId,
        version: final.version,
        results,
        passed: results.filter((r) => r.passed).length,
        total: results.length,
        checkedBy: professorId,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ submissionId: hiddenResults.submissionId }),
    enqueueQuery(
      db,
      {
        type: 'grade.submission',
        payload: { submissionId },
        dedupeKey: `grade:${submissionId}`,
        runAfter: now,
      },
      now,
    ),
  ]);
  if (statements.length === 0) return { stored: 0, gradingJobsQueued: 0 };
  const batch = await db.batch(statements as [BatchItem, ...BatchItem[]]);
  // count only the rows this request inserted: a request at the same time, or an earlier result
  // for the same submission in this request, may have stored the rest
  // Stryker disable next-line ConditionalExpression,ArithmeticOperator: an enqueue's result is not an array, so its length is never above 0
  const inserted = batch.filter((rows, i) => i % 2 === 0 && (rows as unknown[]).length > 0).length;
  return { stored: inserted, gradingJobsQueued: inserted };
}
