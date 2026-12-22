import {
  StoredTestResult,
  type RecheckSubmitBody,
  type RecheckSubmitResponse,
} from '@codemark/contracts';
import { testPassed } from '@codemark/core';
import { and, eq, inArray } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getExamState, getFinalVersion } from '../exams';
import { enqueueQuery } from '../platform';
import { getCountedSubmissions } from './queries';
import { hiddenResults, submissions } from './schema';

/**
 * recheck.submit (api.md #25), and sandbox.submit (#37) with `checkedBy` null and its `also`
 * statements in the same batch.
 */
export async function submitRecheck(
  db: Db,
  input: {
    examId: string;
    checkedBy: string | null;
    body: RecheckSubmitBody;
    now: number;
    also?: BatchItem[];
  },
): Promise<RecheckSubmitResponse> {
  const { examId, checkedBy, body, now, also = [] } = input;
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

  // only the batch's students, so a batch reads no more as the class grows (CAP-8)
  const students = [...new Set(rows.map((r) => r.studentId))];
  const countedRows = await Promise.all(students.map((s) => getCountedSubmissions(db, examId, s)));
  const counted = new Set(countedRows.flat().map((c) => c.submissionId));

  const stored: { submissionId: string; results: StoredTestResult[] }[] = [];
  for (const result of body.results) {
    if (result.version !== final.version) {
      throw new ApiError('BAD_REQUEST', `version ${result.version} is not the final version`);
    }
    const row = rows.find((r) => r.id === result.submissionId);
    if (!row || row.checked || !counted.has(row.id)) continue;
    // getCountedSubmissions counts only the final version's tasks, so this is broken data
    const task = final.snapshot.tasks.find((t) => t.id === row.taskId);
    if (!task) {
      throw new Error(
        `Exam ${examId}: counted submission ${row.id} has a task outside the final version`,
      );
    }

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
        checkedBy,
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
  statements.push(...also);
  if (statements.length === 0) return { stored: 0, gradingJobsQueued: 0 };
  const batch = await db.batch(statements as [BatchItem, ...BatchItem[]]);
  // count only the rows this request inserted: a request at the same time, or an earlier result
  // for the same submission in this request, may have stored the rest
  // Stryker disable next-line ConditionalExpression,ArithmeticOperator: an enqueue's result is not an array, so its length is never above 0
  const inserted = batch.filter((rows, i) => i % 2 === 0 && (rows as unknown[]).length > 0).length;
  return { stored: inserted, gradingJobsQueued: inserted };
}
