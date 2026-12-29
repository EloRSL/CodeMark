import type { Runner, RunResult } from '@codemark/contracts';
import { commandFor } from './languages';
import { withContainer } from './lifecycle';
import { podman } from './podman';

/**
 * The clock also counts how long Podman takes to pass on the start signal and to report the end.
 * The browser runner has no such time, so a program that needs almost its whole limit gets this
 * much more: a student must not lose points for our server.
 */
export const PODMAN_MS = 500;

export function createRunner(image: string): Runner {
  return {
    async run(code, inputs, timeLimitMs, language = 'python') {
      const command = commandFor[language](code);
      const results: RunResult[] = [];

      for (const input of inputs) {
        const result = await withContainer(
          image,
          async (name): Promise<RunResult> => {
            const execution = await podman(
              ['start', '--attach', '--interactive', name],
              input,
              timeLimitMs + PODMAN_MS,
              true,
            );

            if (
              execution.timedOut ||
              (execution.durationMs !== undefined && execution.durationMs > timeLimitMs + PODMAN_MS)
            ) {
              return {
                stdout: '',
                stderr: '',
                exitCode: -1,
                timedOut: true,
                durationMs: timeLimitMs,
              };
            }

            const inspected = await podman([
              'inspect',
              '--format',
              '{{.State.Status}} {{.State.ExitCode}}',
              name,
            ]);

            if (inspected.timedOut || inspected.exitCode !== 0) {
              throw new Error('Container inspection failed');
            }

            const state = /^exited (\d+)$/.exec(inspected.stdout.trim());

            if (!state) {
              throw new Error('Container did not finish normally');
            }

            const exitCode = Number(state[1]);

            if (execution.exitCode !== exitCode) {
              throw new Error('Container execution status mismatch');
            }

            if (execution.durationMs === undefined) {
              throw new Error('Missing sandbox execution duration');
            }

            return {
              stdout: execution.stdout,
              stderr: execution.stderr,
              exitCode,
              timedOut: false,
              durationMs: Math.min(execution.durationMs, timeLimitMs),
            };
          },
          command,
        );

        results.push(result);
      }

      return results;
    },
  };
}
