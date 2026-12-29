import type { AiDraftResponse, DraftPart, DraftRequest } from '@codemark/contracts';
import { checkDraftAnswer } from '@codemark/core';
import { ApiError } from '../../http/errors';
import { getDraft } from '../exams';
import type { JobContext } from '../platform';
import { askChecked } from './answer';
import { buildDraftMessages, DRAFT_PROMPT_VERSION } from './draftPrompt';
import { callInTime, checkTrialDraftBudget } from './inRequest';
import { createAiProvider } from './provider';
import { recordAiCall } from './record';

/** grading.draft (api.md #34): a rubric or tests for a task of the draft; stores only the calls. */
export async function aiDraft(
  ctx: Pick<JobContext, 'db' | 'env' | 'now'>,
  input: { examId: string; taskId: string; part: DraftPart },
): Promise<AiDraftResponse> {
  const { db, env } = ctx;
  const { examId, taskId, part } = input;
  const task = (await getDraft(db, examId))?.tasks.find((t) => t.id === taskId);
  if (!task) throw new ApiError('NOT_FOUND', 'No such task in the draft');
  if (task.instructions.trim() === '') {
    throw new ApiError('BAD_REQUEST', 'The task has no instructions to draft from');
  }
  // two small tables already need more than LIMITS.draftTextChars
  if (part === 'tests' && task.language === 'sql') {
    throw new ApiError('BAD_REQUEST', 'No test drafts for an SQL task');
  }
  await checkTrialDraftBudget(db, ctx.now);

  // only the task's own text and language, and whether a "runs" criterion can have hidden tests (rule 1, G7)
  const request: DraftRequest = {
    task: { title: task.title, instructions: task.instructions },
    hasHiddenTests: task.tests.some((t) => t.visibility === 'hidden'),
    language: task.language,
  };
  const provider = createAiProvider(env);
  let aiError: unknown;
  let neuronsUsed = 0;
  let model = '';
  const drafted = await askChecked(
    async (previousError) => {
      try {
        return await callInTime(
          ctx,
          provider,
          () => buildDraftMessages(part, request, previousError),
          () =>
            part === 'rubric'
              ? provider.draftRubric(request, previousError)
              : provider.draftTests(request, previousError),
        );
      } catch (error) {
        aiError = error;
        throw error;
      }
    },
    (raw) => checkDraftAnswer(raw, part, request),
    async (call) => {
      const subject = { examId, submissionId: null, kind: 'draft' as const };
      await recordAiCall(ctx, provider, { ...subject, promptVersion: DRAFT_PROMPT_VERSION }, call);
      if (call.status === 'error') return;
      neuronsUsed += call.usage.neurons;
      model = call.usage.model;
    },
  ).catch((error: unknown) => {
    // only the AI's failure is a 503; a failure to record its answer stays a 500
    if (error !== aiError) throw error;
    throw new ApiError('AI_UNAVAILABLE', error instanceof Error ? error.message : String(error));
  });
  if (!drafted) throw new ApiError('AI_UNAVAILABLE', "The AI's answer failed the checks twice");

  return drafted.part === 'rubric'
    ? { part: 'rubric', criteria: drafted.criteria, neuronsUsed, model }
    : { part: 'tests', tests: drafted.tests, neuronsUsed, model };
}
