import { LIMITS, type AiProvider } from '@codemark/contracts';
import { AiTimeLimitError, AiUnavailableError } from './answer';
import { buildDraftMessages } from './draftPrompt';
import { buildMessages, restoreIds } from './prompt';

/** Neurons per million tokens, from Cloudflare's Workers AI pricing page on 2026-12-08. */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  '@cf/zai-org/glm-4.7-flash': { input: 5500, output: 36400 },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': { input: 31876, output: 50488 },
  '@cf/meta/llama-4-scout-17b-16e-instruct': { input: 24545, output: 77273 },
  '@cf/ibm-granite/granite-4.0-h-micro': { input: 1542, output: 10158 },
  '@cf/google/gemma-4-26b-a4b-it': { input: 9091, output: 27273 },
  '@cf/openai/gpt-oss-20b': { input: 18182, output: 27273 },
  '@cf/openai/gpt-oss-120b': { input: 31818, output: 68182 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26668, output: 204805 },
};

export const JSON_MODE_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast'];

// ADR-006: reasoning as low as each model allows
const THINKING_OFF_MODELS = ['@cf/google/gemma-4-26b-a4b-it'];
const LOW_EFFORT_MODELS = ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b'];

// a job run makes at most two calls, and both have to end before its lock does
const CALL_LIMIT_MS = LIMITS.jobLockMs / 4;

const MAX_TOKENS = 2000;

/** max_tokens for a grading: a criterion takes 100 to 190 tokens (docs/ai-quality.md). */
export const gradingTokens = (criteria: number) => Math.max(MAX_TOKENS, 500 + 250 * criteria);

/**
 * The Neurons a call stopped by its time limit counts (data-model.md): an upper estimate, as no
 * token is shorter than a UTF-8 byte and the answer has at most `maxTokens`.
 */
export function stoppedCallNeurons(
  model: string,
  messages: { content: string }[],
  maxTokens = MAX_TOKENS,
): number {
  const price = MODEL_PRICES[model];
  if (!price) throw new Error(`AI_MODEL '${model}' has no price in MODEL_PRICES`);
  const inputTokens = new TextEncoder().encode(messages.map((m) => m.content).join('')).length;
  return (inputTokens * price.input + maxTokens * price.output) / 1_000_000;
}

type Reply = {
  response?: unknown;
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export function workersAiProvider(env: Env): AiProvider {
  const { AI } = env;
  if (!AI) throw new Error('AI_PROVIDER is workers-ai, but the Worker has no AI binding');
  const model = env.AI_MODEL;
  const price = MODEL_PRICES[model];
  // without a price the daily budget can't count the call (ADR6-5)
  if (!price) throw new Error(`AI_MODEL '${model}' has no price in MODEL_PRICES`);

  // one call for grading and for drafts: the same model, limits and usage
  const ask = async (messages: { role: string; content: string }[], maxTokens = MAX_TOKENS) => {
    const call = (async () =>
      AI.run(model, {
        messages,
        max_tokens: maxTokens,
        ...(JSON_MODE_MODELS.includes(model) && { response_format: { type: 'json_object' } }),
        ...(LOW_EFFORT_MODELS.includes(model) && { reasoning_effort: 'low' }),
        ...(THINKING_OFF_MODELS.includes(model) && {
          chat_template_kwargs: { enable_thinking: false },
        }),
      }))().catch((error: unknown) => {
      if (error instanceof Error && /\b(3036|4006)\b/.test(error.message)) {
        throw new AiUnavailableError(error);
      }
      throw error;
    });
    // AI.run has no time limit of its own, and its `signal` option can't pass getPlatformProxy
    let timer: number | null = null;
    const limit = new Promise<never>((_, reject) => {
      const message = `Workers AI: ${model} didn't answer within ${CALL_LIMIT_MS / 1000} s`;
      timer = setTimeout(
        () => reject(new AiTimeLimitError(message, stoppedCallNeurons(model, messages, maxTokens))),
        CALL_LIMIT_MS,
      );
    });
    const reply = (await Promise.race([call, limit]).finally(() => clearTimeout(timer))) as
      Reply | undefined;

    // JSON mode answers with a parsed object; an empty chat answer fails the answer checks
    const text = reply?.choices
      ? (reply.choices[0]?.message?.content ?? '')
      : typeof reply?.response === 'object'
        ? JSON.stringify(reply.response)
        : reply?.response;
    const inputTokens = reply?.usage?.prompt_tokens;
    const outputTokens = reply?.usage?.completion_tokens;
    // a paid call never has 0 tokens, so 0 or null is a broken reply
    if (typeof text !== 'string' || !inputTokens || !outputTokens) {
      throw new Error(
        `Workers AI: ${model} sent no text or no token counts, usage ${JSON.stringify(reply?.usage)}`,
      );
    }
    const neurons = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
    return { raw: text, usage: { model, inputTokens, outputTokens, neurons } };
  };

  return {
    name: 'workers-ai',
    async suggestScores(request, previousError) {
      const { criteria } = request;
      const reply = await ask(
        buildMessages(request, previousError),
        gradingTokens(criteria.length),
      );
      return { ...reply, raw: restoreIds(reply.raw, criteria) };
    },
    draftRubric: (request, previousError) =>
      ask(buildDraftMessages('rubric', request, previousError)),
    draftTests: (request, previousError) =>
      ask(buildDraftMessages('tests', request, previousError)),
  };
}
