import { LIMITS, type Receipt, type SubmitBody } from '@codemark/contracts';
import { api, NetworkError } from '@/lib/api';

export async function submitCode(
  examId: string,
  taskId: string,
  version: number,
  code: string,
  onRetry?: () => void,
): Promise<Receipt> {
  const body: SubmitBody = {
    code,
    version,
    retryKey: crypto.randomUUID(),
  };

  let retries = 0;

  while (true) {
    try {
      return await api('submissions.create', {
        params: { examId, taskId },
        body,
      });
    } catch (error: unknown) {
      if (!(error instanceof NetworkError) || retries >= LIMITS.submissionMaxRetries) {
        throw error;
      }

      retries++;
      onRetry?.();

      await new Promise<void>((resolve) => {
        setTimeout(resolve, LIMITS.submissionRetryDelaysMs[retries - 1]);
      });
    }
  }
}
