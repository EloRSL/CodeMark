import { LIMITS, type AiProvider, type TrialGradeResponse } from '@codemark/contracts';
import { ApiError } from '../../http/errors';
import { clock } from '../../platform/clock';
import { getDraft } from '../exams';
import type { JobContext } from '../platform';
import { AiTimeLimitError, askAi, gradingRequest } from './answer';
import { neuronsToday } from './budget';
import { buildSuggestions } from './job';
import { buildMessages } from './prompt';
import { createAiProvider } from './provider';
import { recordAiCall } from './record';
import { stoppedCallNeurons } from './workersAi';

// the app's api() gives up after requestMs, so the answer leaves 5 seconds before (api.md #26)
const ANSWER_WITHIN_MS = LIMITS.requestMs - 5_000;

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
  const used = (await neuronsToday(db, now).get())!;
  if (used.neurons >= LIMITS.aiDailyNeuronQuota) {
    throw new ApiError('LIMIT_EXCEEDED', "Today's Neurons are used up");
  }
  // ADR6-5 keeps the rest of the quota for trials and AI drafts, so they never take the grading jobs' budget
  if (used.trialDraftNeurons >= LIMITS.aiDailyNeuronQuota - LIMITS.aiDailyGradingBudget) {
    throw new ApiError('LIMIT_EXCEEDED', "Today's Neurons for trial grading are used up");
  }

  const provider = createAiProvider(env);
  // each call gets the time left since the request arrived (`now`), so the retry only what the
  // first call and its recording left
  let aiError: unknown;
  const limited: Pick<AiProvider, 'name' | 'suggestScores'> = {
    name: provider.name,
    async suggestScores(...args) {
      let timer: number | null = null;
      try {
        const left = ANSWER_WITHIN_MS - (clock.now() - now);
        // a call started now could only be dropped (no call, so it counts no Neurons)
        if (left <= 0) throw new Error('No time was left for the AI call');
        const limit = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const neurons =
              provider.name === 'fake'
                ? 0
                : stoppedCallNeurons(env.AI_MODEL, buildMessages(args[0], args[1]));
            reject(new AiTimeLimitError("The AI didn't answer in time", neurons));
          }, left);
        });
        return await Promise.race([provider.suggestScores(...args), limit]);
      } catch (error) {
        aiError = error;
        throw error;
      } finally {
        clearTimeout(timer);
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
