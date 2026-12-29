import { LIMITS, type Language, type Runner, type SandboxSubmitBody } from '@codemark/contracts';
import { PermanentApiError, RejectedBatchError, type createSandboxApi } from './api';
import { runBatch } from './batch';
import { ContainerCleanupError } from './lifecycle';
import { describeError } from './errors';

type SandboxApi = ReturnType<typeof createSandboxApi>;

export function createPoller(api: SandboxApi, runner: Runner, languages: Language[]) {
  let pending: SandboxSubmitBody | null = null;

  return async function poll(): Promise<number> {
    try {
      if (pending === null) {
        const batch = await api.next(languages);

        if (batch.examId === null) {
          return LIMITS.sandboxPollMs;
        }

        pending = await runBatch(runner, batch);
      }

      if (pending !== null) {
        await api.submit(pending);
        pending = null;
      }

      return 0;
    } catch (error) {
      if (error instanceof RejectedBatchError) {
        console.error(
          `Sandbox batch of exam ${pending?.examId} rejected; discarding: ${error.message}`,
        );
        pending = null;
        return 0;
      }

      if (error instanceof PermanentApiError || error instanceof ContainerCleanupError) {
        throw error;
      }

      console.error(`Sandbox API request failed; retrying: ${describeError(error)}`);
      return LIMITS.sandboxPollMs;
    }
  };
}
