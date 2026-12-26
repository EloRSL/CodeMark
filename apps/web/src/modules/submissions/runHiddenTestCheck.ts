import { LIMITS, type RecheckSubmitBody, type Runner } from '@codemark/contracts';
import { api } from '../../lib/api';
import { checkSubmission } from './checkSubmission';

export async function runHiddenTestCheck(
  examId: string,
  runner: Runner,
  signal: AbortSignal,
  onProgress: (done: number, total: number, sandbox: boolean) => void,
): Promise<void> {
  let done = 0;

  while (true) {
    signal.throwIfAborted();

    const batch = await api('recheck.next', {
      params: { examId },
    });

    signal.throwIfAborted();

    const total = done + batch.items.length + batch.remaining;

    onProgress(done, total, batch.sandbox);

    if (batch.sandbox) {
      // the server sandbox checks this exam now (api.md #24 rule 5); an abort ends the wait at once
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, LIMITS.pollIntervalMs);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
      });
      continue;
    }

    if (batch.items.length === 0) {
      if (batch.remaining !== 0) {
        throw new Error('Empty batch with remaining submissions');
      }

      return;
    }

    const results: RecheckSubmitBody['results'] = [];

    for (const item of batch.items) {
      signal.throwIfAborted();

      const outputs = await checkSubmission(runner, item, signal);

      results.push({
        submissionId: item.submissionId,
        version: item.version,
        outputs,
      });
    }

    signal.throwIfAborted();

    await api('recheck.submit', {
      params: { examId },
      body: { results },
    });

    signal.throwIfAborted();

    done += batch.items.length;

    onProgress(done, total, false);

    if (batch.remaining === 0) {
      return;
    }
  }
}
