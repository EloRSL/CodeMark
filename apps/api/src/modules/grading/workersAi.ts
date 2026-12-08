import type { AiProvider } from '@codemark/contracts';
import { buildMessages } from './prompt';

/** Neurons per million tokens, from Cloudflare's Workers AI pricing page on 2026-12-08. */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  '@cf/qwen/qwen3-30b-a3b-fp8': { input: 4625, output: 30475 },
  '@cf/openai/gpt-oss-20b': { input: 18182, output: 27273 },
  '@cf/openai/gpt-oss-120b': { input: 31818, output: 68182 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { input: 26668, output: 204805 },
};

export const JSON_MODE_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast'];

// ADR-006: reasoning as low as each model allows. Qwen3 has no parameter for it, only a switch
// in the prompt.
const NO_THINK_MODELS = ['@cf/qwen/qwen3-30b-a3b-fp8'];
const LOW_EFFORT_MODELS = ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b'];

type Reply = {
  response?: unknown;
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export function workersAiProvider(env: Env): AiProvider {
  // wrangler.toml declares no AI binding (local work and CI use the AI fake), so Env has none
  const { AI } = env as Env & { AI?: Ai };
  if (!AI) throw new Error('AI_PROVIDER is workers-ai, but the Worker has no AI binding');
  const model = env.AI_MODEL;
  const price = MODEL_PRICES[model];
  // without a price the daily budget can't count the call (ADR6-5)
  if (!price) throw new Error(`AI_MODEL '${model}' has no price in MODEL_PRICES`);

  return {
    name: 'workers-ai',
    async suggestScores(request, previousError) {
      const messages = buildMessages(request, previousError);
      if (NO_THINK_MODELS.includes(model)) messages[1]!.content += '\n/no_think';
      const reply = (await AI.run(model, {
        messages,
        max_tokens: 2000,
        ...(JSON_MODE_MODELS.includes(model) && { response_format: { type: 'json_object' } }),
        ...(LOW_EFFORT_MODELS.includes(model) && { reasoning_effort: 'low' }),
      })) as Reply | undefined;

      // JSON mode answers with a parsed object; an empty chat answer fails the answer checks
      const text = reply?.choices
        ? (reply.choices[0]?.message?.content ?? '')
        : typeof reply?.response === 'object'
          ? JSON.stringify(reply.response)
          : reply?.response;
      const inputTokens = reply?.usage?.prompt_tokens;
      const outputTokens = reply?.usage?.completion_tokens;
      if (typeof text !== 'string' || inputTokens === undefined || outputTokens === undefined) {
        throw new Error(`Workers AI: ${model} sent no text or no token counts`);
      }
      const neurons = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
      return { raw: text, usage: { model, inputTokens, outputTokens, neurons } };
    },
  };
}
