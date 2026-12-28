import { z } from 'zod';
import { boundedText } from './common';
import { Language } from './examContent';
import { LIMITS } from './limits';

export const RunResult = z.object({
  stdout: boundedText(LIMITS.storedOutputBytes),
  stderr: boundedText(LIMITS.storedOutputBytes),
  // -1 timed out; browser: 0 finished, 1 uncaught exception or crash, n for SystemExit(n).
  // Sandbox: actual process exit code, including crashes and OS exit-code truncation.
  exitCode: z.number(),
  timedOut: z.boolean(),
  durationMs: z.number().min(0), // from the start of this input, without interpreter startup
});
export type RunResult = z.infer<typeof RunResult>;

export interface Runner {
  /** Runs code once per input, in order, each with a fresh globals dict, an empty working folder and an empty /tmp. One RunResult per input. */
  run(
    code: string,
    inputs: string[],
    timeLimitMs: number,
    language?: Language,
  ): Promise<RunResult[]>;
}

/** Page to runner iframe. */
export const RunnerRequest = z.object({
  type: z.literal('run'),
  requestId: z.string().min(1).max(100), // unique per request
  code: boundedText(LIMITS.codeBytes),
  language: Language.optional(),
  inputs: z.array(z.string()).max(LIMITS.runnerInputsPerRequest),
  timeLimitMs: z.number().int().min(LIMITS.timeLimitMs.min).max(LIMITS.timeLimitMs.max),
});
export type RunnerRequest = z.infer<typeof RunnerRequest>;

/** Runner iframe to page. */
export const RunnerResponse = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), pyodideVersion: z.string() }),
  z.object({ type: z.literal('result'), requestId: z.string(), results: z.array(RunResult) }),
  z.object({
    type: z.literal('error'),
    requestId: z.string().nullable(),
    code: z.enum(['BAD_REQUEST', 'RUNNER_CRASHED']),
    message: z.string(),
  }),
]);
export type RunnerResponse = z.infer<typeof RunnerResponse>;
