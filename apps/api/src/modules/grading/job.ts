import {
  LIMITS,
  type GradingAnswer,
  type GradingRequest,
  type StoredTestResult,
  type Task,
} from '@codemark/contracts';
import { buildCheckSummary, checkGradingAnswer, numberLines, runsPoints } from '@codemark/core';
import { and, desc, eq, gte, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { examVersions, exams, hiddenResults, scoreRecords, submissions } from '../../db/schema';
import type { JobHandlerDef } from '../platform';
import { suggest, type SuggestInput } from '../review';
import { PROMPT_VERSION } from './index';
import { createAiProvider } from './provider';
import { aiRequests } from './schema';

// gradeSubmissionJob (internal-interfaces.md section 3, grading). At most 8 D1 queries (CAP-2).

const DAY_MS = 86_400_000;

/** A counted submission without score records, with its final-version task; null to skip. */
async function loadUngraded(db: Db, submissionId: string) {
  const row = await db
    .select({
      examId: submissions.examId,
      taskId: submissions.taskId,
      studentId: submissions.studentId,
      code: submissions.code,
      practice: exams.practice,
      version: exams.currentVersion,
      results: hiddenResults.results,
      graded: sql<number>`exists (select 1 from ${scoreRecords} where ${scoreRecords.submissionId} = ${submissions.id})`,
    })
    .from(submissions)
    .innerJoin(exams, eq(exams.id, submissions.examId))
    .leftJoin(hiddenResults, eq(hiddenResults.submissionId, submissions.id))
    .where(eq(submissions.id, submissionId))
    .get();
  if (!row || row.practice || row.graded) return null;

  // shortcut: reads the counted-submission rule (data-model.md) itself, until bjaksic84's
  // submissions.isCounted exists (review task 2, M2)
  const counted = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.examId, row.examId),
        eq(submissions.taskId, row.taskId),
        eq(submissions.studentId, row.studentId),
        or(eq(submissions.late, false), eq(submissions.lateDecision, 'accepted')),
      ),
    )
    .orderBy(desc(submissions.late), desc(submissions.arrivedAt))
    .limit(1)
    .get();
  if (counted?.id !== submissionId) return null;

  const final = await db
    .select({ snapshot: examVersions.snapshot })
    .from(examVersions)
    .where(and(eq(examVersions.examId, row.examId), eq(examVersions.version, row.version)))
    .get();
  if (!final) throw new Error(`Exam ${row.examId} has no final version ${row.version}`);
  const task = final.snapshot.tasks.find((t) => t.id === row.taskId);
  if (!task) return null;
  if (!row.results) throw new Error(`Submission ${submissionId} has no check result yet`);
  return { examId: row.examId, code: row.code, results: row.results, task };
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
    const submission = await loadUngraded(db, submissionId);
    if (!submission) return { kind: 'done' };
    const { examId, code, results, task } = submission;

    const today = Math.floor(now / DAY_MS) * DAY_MS;
    const used = await db
      .select({ neurons: sql<number>`coalesce(sum(${aiRequests.neurons}), 0)` })
      .from(aiRequests)
      .where(gte(aiRequests.createdAt, today))
      .get();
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
    const submission = await loadUngraded(db, submissionId);
    if (!submission) return;
    const { code, results, task } = submission;
    await suggest(
      db,
      { submissionId, aiRequestId: null, suggestions: buildSuggestions(task, code, results, null) },
      now,
    );
  },
};
