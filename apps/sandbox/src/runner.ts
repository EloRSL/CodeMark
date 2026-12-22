import type { Runner, RunResult } from '@codemark/contracts';
import { performance } from 'node:perf_hooks';
import { withContainer } from './lifecycle';
import { podman } from './podman';

export function createRunner(image: string): Runner {
  return {
    async run(code, inputs, timeLimitMs) {
      const results: RunResult[] = [];

      for (const input of inputs) {
        const result = await withContainer(
          image,
          async (name): Promise<RunResult> => {
            const started = performance.now();

            const execution = await podman(
              ['start', '--attach', '--interactive', name],
              input,
              timeLimitMs,
            );

            const durationMs = performance.now() - started;

            if (execution.timedOut) {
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

            return {
              stdout: execution.stdout,
              stderr: execution.stderr,
              exitCode,
              timedOut: false,
              durationMs,
            };
          },
          code,
        );

        results.push(result);
      }

      return results;
    },
  };
}
