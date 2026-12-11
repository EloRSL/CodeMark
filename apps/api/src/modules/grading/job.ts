import {
  LIMITS,
  type GradingAnswer,
  type GradingRequest,
  type StoredTestResult,
  type Task,
} from '@codemark/contracts';
import { buildCheckSummary, checkGradingAnswer, numberLines, runsPoints } from '@codemark/core';
import { eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { scoreRecords, submissions } from '../../db/schema';
import { getFinalVersion } from '../exams';
import type { JobHandlerDef } from '../platform';
import { suggest, type SuggestInput } from '../review';
import { getCheckResult, getSubmission, isCounted } from '../submissions';
import { PROMPT_VERSION } from './prompt';
import { createAiProvider } from './provider';
import { aiRequests } from './schema';

// gradeSubmissionJob (internal-interfaces.md section 3, grading). At most 10 D1 queries (CAP-2).

const DAY_MS = 86_400_000;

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

function buildSuggestions(
  task: Task,
  code: string,
  results: StoredTestResult[],
  graded: { answer: GradingAnswer; flagged: string[] } | null,
): SuggestInput['suggestions'] {
  const passed = results.filter((r) => r.passed).length;
  // an empty program earns 0 (ADR3-5)
  const smallTypo = !!graded?.answer.runs.smallTypo && passed === 0 && code.trim() !== '';
  return task.criteria.map((c) => {
    if (c.kind === 'runs') {
      return {
        criterionId: c.id,
        suggestion: {
          points: runsPoints({ maxPoints: c.maxPoints, passed, total: results.length, smallTypo }),
          reason: smallTypo ? graded!.answer.runs.reason : '',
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

    const today = Math.floor(now / DAY_MS) * DAY_MS;
    // one query for both keeps the run within CAP-2
    const used = await db
      .select({
        neurons: sql<number>`coalesce(sum(${aiRequests.neurons}), 0)`,
        graded: hasRecords(submissionId),
      })
      .from(aiRequests)
      .where(gte(aiRequests.createdAt, today))
      .get();
    if (used!.graded) return { kind: 'done' };
    if (used!.neurons >= LIMITS.aiDailyGradingBudget) {
      return { kind: 'wait', runAfter: today + DAY_MS + 5 * 60_000 };
    }

    const aiCriteria = task.criteria.filter((c) => c.kind === 'ai');
    let graded: { answer: GradingAnswer; flagged: string[] } | null = null;
    let aiRequestId: string | null = null;
    if (aiCriteria.length > 0) {
      const request: GradingRequest = {
        task: { title: task.title, instructions: task.instructions },
        criteria: aiCriteria.map(({ id, name, description, maxPoints }) => ({
          id,
          name,
          description,
          maxPoints,
        })),
        numberedCode: numberLines(code),
        check: buildCheckSummary(results),
      };
      const provider = createAiProvider(ctx.env);
      let previousError: string | undefined;
      for (const attempt of [1, 2]) {
        const row = {
          id: crypto.randomUUID(),
          examId,
          submissionId,
          kind: 'grade' as const,
          promptVersion: PROMPT_VERSION,
          attempt,
          createdAt: now,
        };
        const started = performance.now();
        const latencyMs = () => Math.round(performance.now() - started);
        let reply: Awaited<ReturnType<typeof provider.suggestScores>>;
        try {
          reply = await provider.suggestScores(request, previousError);
        } catch (error) {
          await db.insert(aiRequests).values({
            ...row,
            model: provider.name === 'fake' ? 'fake' : ctx.env.AI_MODEL,
            inputTokens: 0,
            outputTokens: 0,
            neurons: 0,
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
            latencyMs: latencyMs(),
          });
          throw error;
        }
        const check = checkGradingAnswer(reply.raw, request, code);
        await db.insert(aiRequests).values({
          ...row,
          ...reply.usage,
          status: check.ok ? 'ok' : 'invalid',
          error: check.ok ? null : check.error,
          latencyMs: latencyMs(),
        });
        aiRequestId = row.id;
        if (check.ok) {
          graded = check;
          break;
        }
        previousError = check.error;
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
