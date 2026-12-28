import type { Runner, RunResult } from '@codemark/contracts';
import { commandFor } from './languages';
import { withContainer } from './lifecycle';
import { podman } from './podman';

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
              timeLimitMs,
              true,
            );

            if (
              execution.timedOut ||
              (execution.durationMs !== undefined && execution.durationMs > timeLimitMs)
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
              durationMs: execution.durationMs,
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
