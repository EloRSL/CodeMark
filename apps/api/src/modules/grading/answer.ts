import type {
  AiProvider,
  AiUsage,
  CheckSummary,
  GradingAnswer,
  GradingRequest,
  Task,
} from '@codemark/contracts';
import { checkGradingAnswer, numberLines, runsPoints } from '@codemark/core';

// The request to the AI and what is done with its answer, for grading jobs, trial grading and the
// quality test. No database and no Worker imports: the quality test also runs this in Node.

export type Graded = { answer: GradingAnswer; flagged: string[] };

/** One call to the AI, as it is recorded. A failed call has no usage, only the Neurons it counts. */
export type AiCall = {
  attempt: number;
  latencyMs: number;
  error: string | null;
} & ({ status: 'error'; neurons: number } | { status: 'ok' | 'invalid'; usage: AiUsage });

/**
 * A call stopped by its time limit. Its usage is unknown, so it counts an upper estimate of its
 * Neurons (data-model.md, `ai_requests.neurons`): never too low, or the daily limits miss it.
 */
export class AiTimeLimitError extends Error {
  constructor(
    message: string,
    readonly neurons: number,
  ) {
    super(message);
  }
}
/** Workers AI temporarily unavailable because of capacity or quota. */
export class AiUnavailableError extends Error {
  constructor(cause: Error) {
    super(cause.message, { cause });
  }
}
/** What the AI gets to see of a task and the code: no test, and nothing personal (SEC-10). */
export function gradingRequest(
  task: Task,
  code: string,
  check: CheckSummary | null,
): GradingRequest {
  return {
    task: { title: task.title, instructions: task.instructions },
    criteria: task.criteria
      .filter((c) => c.kind === 'ai')
      .map(({ id, name, description, maxPoints }) => ({ id, name, description, maxPoints })),
    numberedCode: numberLines(code),
    check,
  };
}

/**
 * Asks for suggestions and checks the answer; a failed check gets one retry with its error
 * (ADR6-3). Null after two bad answers. Throws, after reporting the call, when the call fails.
 */
export async function askAi(
  provider: Pick<AiProvider, 'suggestScores'>,
  request: GradingRequest,
  code: string,
  onCall: (call: AiCall) => Promise<unknown>,
): Promise<Graded | null> {
  let previousError: string | undefined;
  for (const attempt of [1, 2]) {
    const started = performance.now();
    const latencyMs = () => Math.round(performance.now() - started);
    let reply: Awaited<ReturnType<AiProvider['suggestScores']>>;
    try {
      reply = await provider.suggestScores(request, previousError);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const neurons = error instanceof AiTimeLimitError ? error.neurons : 0;
      // a recording that fails too must not hide why the call failed
      await onCall({
        attempt,
        status: 'error',
        error: message,
        latencyMs: latencyMs(),
        neurons,
      }).catch((recordError: unknown) =>
        console.error('recording the failed AI call failed', recordError),
      );
      throw error;
    }
    const check = checkGradingAnswer(reply.raw, request, code);
    await onCall({
      attempt,
      status: check.ok ? 'ok' : 'invalid',
      error: check.ok ? null : check.error,
      latencyMs: latencyMs(),
      usage: reply.usage,
    });
    if (check.ok) return check;
    previousError = check.error;
  }
  return null;
}

/** The "runs" suggestion: points from the tests, plus the AI's smallTypo when none passed. */
export function runsSuggestion(input: {
  maxPoints: number;
  code: string;
  passed: number;
  total: number;
  graded: Graded | null;
}): { points: number; reason: string } {
  const { maxPoints, code, passed, total, graded } = input;
  // an empty program earns 0 (ADR3-5)
  const smallTypo = !!graded?.answer.runs.smallTypo && passed === 0 && code.trim() !== '';
  return {
    points: runsPoints({ maxPoints, passed, total, smallTypo }),
    reason: smallTypo ? graded.answer.runs.reason : '',
  };
}
