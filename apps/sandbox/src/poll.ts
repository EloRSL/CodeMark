import { LIMITS, type Language, type Runner, type SandboxSubmitBody } from '@codemark/contracts';
import type { createSandboxApi } from './api';
import { runBatch } from './batch';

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
    } catch {
      console.error('Sandbox API request failed; retrying');
      return LIMITS.sandboxPollMs;
    }
  };
}
