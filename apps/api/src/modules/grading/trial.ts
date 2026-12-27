import type { AiProvider, TrialGradeResponse } from '@codemark/contracts';
import { ApiError } from '../../http/errors';
import { getDraft } from '../exams';
import type { JobContext } from '../platform';
import { askAi, gradingRequest } from './answer';
import { callInTime, checkTrialDraftBudget } from './inRequest';
import { buildSuggestions } from './job';
import { buildMessages } from './prompt';
import { createAiProvider } from './provider';
import { recordAiCall } from './record';
import { gradingTokens } from './workersAi';

/** grading.trial (api.md #26): grades sample code for a task of the draft; stores no scores. */
export async function trialGrade(
  ctx: Pick<JobContext, 'db' | 'env' | 'now'>,
  input: { examId: string; taskId: string; code: string },
): Promise<TrialGradeResponse> {
  const { db, env, now } = ctx;
  const { examId, taskId, code } = input;
  const task = (await getDraft(db, examId))?.tasks.find((t) => t.id === taskId);
  if (!task) throw new ApiError('NOT_FOUND', 'No such task in the draft');
  const criteria = task.criteria.filter((c) => c.kind === 'ai');
  if (criteria.length === 0) throw new ApiError('BAD_REQUEST', 'The task has no "ai" criterion');
  await checkTrialDraftBudget(db, now);

  const provider = createAiProvider(env);
  let aiError: unknown;
  const limited: Pick<AiProvider, 'suggestScores'> = {
    async suggestScores(request, previousError) {
      try {
        return await callInTime(
          ctx,
          provider,
          () => buildMessages(request, previousError),
          () => provider.suggestScores(request, previousError),
          gradingTokens(request.criteria.length),
        );
      } catch (error) {
        aiError = error;
        throw error;
      }
    },
  };

  let neuronsUsed = 0;
  let model = '';
  const graded = await askAi(limited, gradingRequest(task, code, null), code, async (call) => {
    await recordAiCall(ctx, provider, { examId, submissionId: null, kind: 'trial' }, call);
    if (call.status === 'error') return;
    neuronsUsed += call.usage.neurons;
    model = call.usage.model;
  }).catch((error: unknown) => {
    // only the AI's failure is a 503; a failure to record its answer stays a 500
    if (error !== aiError) throw error;
    throw new ApiError('AI_UNAVAILABLE', error instanceof Error ? error.message : String(error));
  });
  if (!graded) throw new ApiError('AI_UNAVAILABLE', "The AI's answer failed the checks twice");

  return {
    // no tests ran, so only the "ai" criteria; checkGradingAnswer made sure each has an answer
    suggestions: buildSuggestions({ ...task, criteria }, code, [], graded).map((s) => ({
      criterionId: s.criterionId,
      ...s.suggestion!,
    })),
    neuronsUsed,
    model,
  };
}
