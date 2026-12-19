import { LIMITS, type StoredTestResult, type Task } from '@codemark/contracts';
import { buildCheckSummary } from '@codemark/core';
import { eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { scoreRecords, submissions } from '../../db/schema';
import { getFinalVersion } from '../exams';
import type { JobHandlerDef } from '../platform';
import { suggest, type SuggestInput } from '../review';
import { getCheckResult, getSubmission, isCounted } from '../submissions';
import { AiUnavailableError, askAi, gradingRequest, runsSuggestion, type Graded } from './answer';
import { budgetResumesAt, neuronSum, startOfDay } from './budget';
import { createAiProvider } from './provider';
import { recordAiCall } from './record';
import { aiRequests } from './schema';

// gradeSubmissionJob (internal-interfaces.md section 3, grading). At most 10 D1 queries (CAP-2).

/** SQL: 1 when the submission already has score records, so it was graded before. */
const hasRecords = (submissionId: string) =>
  sql<number>`exists (select 1 from ${scoreRecords} where ${scoreRecords.submissionId} = ${submissionId})`;

/** A counted submission with its final-version task and check result; null to skip. */
async function loadCounted(db: Db, submissionId: string) {
  // isCounted is false for a practice exam: it has no final version
  const submission = await getSubmission(db, submissionId);
  if (!submission || !(await isCounted(db, submissionId))) return null;

  const { snapshot } = await getFinalVersion(db, submission.examId);
  const task = snapshot.tasks.find((t) => t.id === submission.taskId);
  // isCounted read the task from student_view, so a miss here is broken data (G21)
  if (!task) {
    throw new Error(
      `Exam ${submission.examId}: counted task ${submission.taskId} isn't in the final snapshot`,
    );
  }
  const check = await getCheckResult(db, submissionId);
  if (!check) throw new Error(`Submission ${submissionId} has no check result yet`);
  return { examId: submission.examId, code: submission.code, results: check.tests, task };
}

export function buildSuggestions(
  task: Task,
  code: string,
  results: StoredTestResult[],
  graded: Graded | null,
): SuggestInput['suggestions'] {
  const passed = results.filter((r) => r.passed).length;
  return task.criteria.map((c) => {
    if (c.kind === 'runs') {
      return {
        criterionId: c.id,
        suggestion: {
          ...runsSuggestion({
            maxPoints: c.maxPoints,
            code,
            passed,
            total: results.length,
            graded,
          }),
          quotes: [],
          source: 'tests',
          flagged: false,
        },
      };
    }
    const answer = graded?.answer.criteria.find((a) => a.criterionId === c.id);
    return {
      criterionId: c.id,
      suggestion: answer
        ? {
            points: answer.points,
            reason: answer.reason,
            quotes: answer.quotes,
            source: 'ai',
            flagged: graded!.flagged.includes(c.id),
          }
        : null,
    };
  });
}

export const gradeSubmissionJob: JobHandlerDef<'grade.submission'> = {
  async run({ submissionId }, ctx) {
    const { db, now } = ctx;
    const submission = await loadCounted(db, submissionId);
    if (!submission) return { kind: 'done' };
    const { examId, code, results, task } = submission;

    // one query for both keeps the run within CAP-2
    const used = await db
      .select({
        neurons: neuronSum,
        graded: hasRecords(submissionId),
      })
      .from(aiRequests)
      .where(gte(aiRequests.createdAt, startOfDay(now)))
      .get();
    if (used!.graded) return { kind: 'done' };
    if (used!.neurons >= LIMITS.aiDailyGradingBudget) {
      return { kind: 'wait', runAfter: budgetResumesAt(now) };
    }

    let graded: Graded | null = null;
    let aiRequestId: string | null = null;
    if (task.criteria.some((c) => c.kind === 'ai')) {
      const request = gradingRequest(task, code, buildCheckSummary(results));
      const provider = createAiProvider(ctx.env);
      try {
        graded = await askAi(provider, request, code, async (call) => {
          const subject = { examId, submissionId, kind: 'grade' } as const;
          const id = await recordAiCall(ctx, provider, subject, call);
          if (call.status !== 'error') aiRequestId = id;
        });
      } catch (error) {
        if (error instanceof AiUnavailableError) {
          return { kind: 'wait', runAfter: now + LIMITS.aiUnavailableWaitMs };
        }
        throw error;
      }
    }

    await suggest(
      db,
      { submissionId, aiRequestId, suggestions: buildSuggestions(task, code, results, graded) },
      now,
    );
    return { kind: 'done' };
  },

  async onFailed({ submissionId }, { db, now }) {
    const submission = await loadCounted(db, submissionId);
    if (!submission) return;
    const done = await db
      .select({ graded: hasRecords(submissionId) })
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .get();
    if (done!.graded) return;
    const { code, results, task } = submission;
    await suggest(
      db,
      { submissionId, aiRequestId: null, suggestions: buildSuggestions(task, code, results, null) },
      now,
    );
  },
};
