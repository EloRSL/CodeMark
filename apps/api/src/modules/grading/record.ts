import type { AiProvider } from '@codemark/contracts';
import type { JobContext } from '../platform';
import type { AiCall } from './answer';
import { PROMPT_VERSION } from './prompt';
import { aiRequests } from './schema';

/** Records one AI call in ai_requests and returns the row's ID. Drafts give their own prompt version. */
export async function recordAiCall(
  { db, env, now }: Pick<JobContext, 'db' | 'env' | 'now'>,
  provider: AiProvider,
  subject: Pick<typeof aiRequests.$inferInsert, 'examId' | 'submissionId' | 'kind'> & {
    promptVersion?: number;
  },
  call: AiCall,
): Promise<string> {
  const id = crypto.randomUUID();
  // a failed call reports no usage: it is recorded with the configured model, no tokens, and
  // the Neurons it counts (0, or the estimate for a call stopped by its time limit)
  const usage =
    call.status === 'error'
      ? {
          model: provider.name === 'fake' ? 'fake' : env.AI_MODEL,
          inputTokens: 0,
          outputTokens: 0,
          neurons: call.neurons,
        }
      : call.usage;
  await db.insert(aiRequests).values({
    id,
    promptVersion: PROMPT_VERSION,
    ...subject,
    attempt: call.attempt,
    ...usage,
    status: call.status,
    error: call.error,
    latencyMs: call.latencyMs,
    createdAt: now,
  });
  return id;
}
