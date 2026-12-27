import { LIMITS, type AiProvider } from '@codemark/contracts';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { clock } from '../../platform/clock';
import { AiTimeLimitError } from './answer';
import { neuronsToday } from './budget';
import { stoppedCallNeurons } from './workersAi';

// AI calls made while a professor waits: grading.trial (api.md #26) and grading.draft (#34).

// the app's api() gives up after requestMs, so the answer leaves 5 seconds before (#26 rule 5)
const ANSWER_WITHIN_MS = LIMITS.requestMs - 5_000;

/** 422 once today's Neurons are used up, or the part ADR6-5 keeps for trials and drafts. */
export async function checkTrialDraftBudget(db: Db, now: number): Promise<void> {
  const used = (await neuronsToday(db, now).get())!;
  if (used.neurons >= LIMITS.aiDailyNeuronQuota) {
    throw new ApiError('LIMIT_EXCEEDED', "Today's Neurons are used up");
  }
  // so trials and drafts never take the grading jobs' budget
  if (used.trialDraftNeurons >= LIMITS.aiDailyNeuronQuota - LIMITS.aiDailyGradingBudget) {
    throw new ApiError(
      'LIMIT_EXCEEDED',
      "Today's Neurons for trial grading and AI drafts are used up",
    );
  }
}

/**
 * One AI call, stopped at the time left since the request arrived (`now`), so a retry gets only
 * what the first call and its recording left. A stopped call counts the estimate of `messages`,
 * with an answer of at most `maxTokens`.
 */
export async function callInTime<T>(
  { env, now }: { env: Env; now: number },
  provider: Pick<AiProvider, 'name'>,
  messages: () => { content: string }[],
  run: () => Promise<T>,
  maxTokens?: number,
): Promise<T> {
  let timer: number | null = null;
  try {
    const left = ANSWER_WITHIN_MS - (clock.now() - now);
    // a call started now could only be dropped (no call, so it counts no Neurons)
    if (left <= 0) throw new Error('No time was left for the AI call');
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const neurons =
          provider.name === 'fake' ? 0 : stoppedCallNeurons(env.AI_MODEL, messages(), maxTokens);
        reject(new AiTimeLimitError("The AI didn't answer in time", neurons));
      }, left);
    });
    return await Promise.race([run(), limit]);
  } finally {
    clearTimeout(timer);
  }
}
