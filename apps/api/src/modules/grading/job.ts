import { LIMITS, type StoredTestResult, type Task } from '@codemark/contracts';
import { buildCheckSummary, numberLines } from '@codemark/core';
import { and, eq, gte, ne, sql } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { scoreRecords, submissions } from '../../db/schema';
import { getFinalVersion } from '../exams';
import { enqueueQuery, type JobContext, type JobHandlerDef } from '../platform';
import { suggest, type SuggestInput } from '../review';
import { getCheckResult, getCountedSubmissions, getSubmission } from '../submissions';
import { AiUnavailableError, askAi, gradingRequest, runsSuggestion, type Graded } from './answer';
import { budgetResumesAt, neuronSum, startOfDay } from './budget';
import { defuse } from './prompt';
import { createAiProvider } from './provider';
import { recordAiCall } from './record';
import { aiRequests, gradingRounds } from './schema';

// gradeSubmissionJob and gradeRepeatJob (internal-interfaces.md section 3, grading; S46).
// At most 10 D1 queries each (CAP-2).

/** SQL: 1 when the submission already has score records, so it was graded before. */
const hasRecords = (submissionId: string) =>
  sql<number>`exists (select 1 from ${scoreRecords} where ${scoreRecords.submissionId} = ${submissionId})`;

/** SQL: 1 while a score record of the submission isn't confirmed, so a grading can still change it. */
const hasOpenRecords = (submissionId: string) =>
  sql<number>`exists (select 1 from ${scoreRecords} where ${and(
    eq(scoreRecords.submissionId, submissionId),
    ne(scoreRecords.state, 'confirmed'),
  )})`;

/** A counted submission with its final-version task and check result; null to skip. */
async function loadCounted(db: Db, submissionId: string) {
  const submission = await getSubmission(db, submissionId);
  if (!submission) return null;
  // none in a practice exam: it has no final version
  const counted = await getCountedSubmissions(db, submission.examId, submission.studentId);
  if (!counted.some((one) => one.submissionId === submissionId)) return null;

  const { snapshot } = await getFinalVersion(db, submission.examId);
  const task = snapshot.tasks.find((t) => t.id === submission.taskId);
  // the counted ones have their task in student_view, so a miss here is broken data (G21)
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

/** Asks the AI for one round of a submission, recording each call as a grading (`kind` grade). */
async function grade(
  ctx: JobContext,
  submission: NonNullable<Awaited<ReturnType<typeof loadCounted>>>,
  submissionId: string,
  round: number,
) {
  const { examId, code, results, task } = submission;
  const provider = createAiProvider(ctx.env);
  let aiRequestId: string | null = null;
  const request = gradingRequest(task, code, buildCheckSummary(results));
  const graded = await askAi(
    provider,
    request,
    code,
    async (call) => {
      const subject = { examId, submissionId, kind: 'grade' } as const;
      const id = await recordAiCall(ctx, provider, subject, call);
      if (call.status !== 'error') aiRequestId = id;
    },
    round,
  );
  return { graded, aiRequestId: aiRequestId as string | null };
}

/**
 * The grading_rounds row of a round (on conflict nothing, G11) and, while rounds are left, the
 * job of the next one (S46). `points` is null after two failed checks.
 */
function roundWrites(
  db: Db,
  round: { submissionId: string; round: number; aiRequestId: string | null; now: number },
  suggestions: SuggestInput['suggestions'] | null,
  queueNext: boolean,
): BatchItem[] {
  const { submissionId, aiRequestId, now } = round;
  const points =
    suggestions?.map((s) => ({ criterionId: s.criterionId, points: s.suggestion!.points })) ?? null;
  const writes: BatchItem[] = [
    db
      .insert(gradingRounds)
      .values({
        id: crypto.randomUUID(),
        submissionId,
        round: round.round,
        points,
        aiRequestId,
        createdAt: now,
      })
      .onConflictDoNothing(),
  ];
  const next = round.round + 1;
  if (queueNext && next <= LIMITS.gradingRounds) {
    writes.push(
      enqueueQuery(
        db,
        {
          type: 'grade.repeat',
          payload: { submissionId, round: next },
          dedupeKey: `grade-repeat:${submissionId}:${next}`,
          runAfter: now,
        },
        now,
      ),
    );
  }
  return writes;
}

export const gradeSubmissionJob: JobHandlerDef<'grade.submission'> = {
  async run({ submissionId }, ctx) {
    const { db, now } = ctx;
    const submission = await loadCounted(db, submissionId);
    if (!submission) return { kind: 'done' };
    const { code, results, task } = submission;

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

    // 100 KB costs hundreds of Neurons a grading, so a few of them could end the day for every exam
    const inPrompt = new TextEncoder().encode(defuse(numberLines(code)));
    const tooLong = inPrompt.length > LIMITS.aiCodeBytes;
    if (tooLong || !task.criteria.some((c) => c.kind === 'ai')) {
      const suggestions = buildSuggestions(task, code, results, null);
      await suggest(db, { submissionId, aiRequestId: null, suggestions }, now);
      return { kind: 'done' };
    }
    try {
      const { graded, aiRequestId } = await grade(ctx, submission, submissionId, 1);
      const suggestions = buildSuggestions(task, code, results, graded);
      // round 1 and the next round land with the records, or nothing does (S46)
      const round = { submissionId, round: 1, aiRequestId, now };
      const also = roundWrites(db, round, graded && suggestions, graded !== null);
      await suggest(db, { submissionId, aiRequestId, suggestions }, now, also);
      return { kind: 'done' };
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        return { kind: 'wait', runAfter: now + LIMITS.aiUnavailableWaitMs };
      }
      throw error;
    }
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

export const gradeRepeatJob: JobHandlerDef<'grade.repeat'> = {
  async run({ submissionId, round }, ctx) {
    const { db, now } = ctx;
    const submission = await loadCounted(db, submissionId);
    if (!submission) return { kind: 'done' };
    const { code, results, task } = submission;
    // gradeSubmissionJob queues a repeat only for "ai" criteria, so this is broken data (G21)
    if (!task.criteria.some((c) => c.kind === 'ai')) {
      throw new Error(
        `grade.repeat for submission ${submissionId}, whose task has no "ai" criterion`,
      );
    }

    const used = await db
      .select({
        neurons: neuronSum,
        open: hasOpenRecords(submissionId),
        // a rerun after the batch landed has nothing left to do, and no AI call to pay for (G11)
        stored: sql<number>`exists (select 1 from ${gradingRounds} where ${and(
          eq(gradingRounds.submissionId, submissionId),
          eq(gradingRounds.round, round),
        )})`,
      })
      .from(aiRequests)
      .where(gte(aiRequests.createdAt, startOfDay(now)))
      .get();
    // every record confirmed: no grading can change it (ADR-003)
    if (!used!.open || used!.stored) return { kind: 'done' };
    // repeats leave the rest of the budget to a later exam's first gradings (ADR6-5)
    if (used!.neurons >= LIMITS.aiDailyRepeatBudget) {
      return { kind: 'wait', runAfter: budgetResumesAt(now) };
    }

    try {
      const { graded, aiRequestId } = await grade(ctx, submission, submissionId, round);
      // the score records keep round 1's suggestion; only the round is stored
      const suggestions = graded && buildSuggestions(task, code, results, graded);
      const [write, ...more] = roundWrites(
        db,
        { submissionId, round, aiRequestId, now },
        suggestions,
        graded !== null, // as round 1: an AI that failed twice gets no further round
      );
      await db.batch([write!, ...more]);
      return { kind: 'done' };
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        return { kind: 'wait', runAfter: now + LIMITS.aiUnavailableWaitMs };
      }
      throw error;
    }
  },
};
