import {
  endpoints,
  LIMITS,
  SandboxBatch,
  SandboxSubmitBody,
  RecheckSubmitResponse,
} from '@codemark/contracts';

export class PermanentApiError extends Error {}

export function createSandboxApi(origin: string, secret: string) {
  async function request(
    key: 'sandbox.next' | 'sandbox.submit',
    body?: SandboxSubmitBody,
  ): Promise<unknown> {
    const { method, path } = endpoints[key];

    const response = await fetch(new URL(`/api${path}`, origin), {
      method,
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(LIMITS.requestMs),
      redirect: 'error',
    });

    if (!response.ok) {
      const status = response.status;
      const message = `${key}: HTTP ${status}`;

      if (status === 408 || status === 429 || status >= 500) {
        throw new Error(message);
      }

      throw new PermanentApiError(message);
    }

    try {
      return await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new PermanentApiError(`${key}: Invalid JSON response`);
      }

      throw error;
    }
  }

  return {
    async next(): Promise<SandboxBatch> {
      const result = SandboxBatch.safeParse(await request('sandbox.next'));

      if (!result.success) {
        throw new PermanentApiError('sandbox.next: Invalid response');
      }

      return result.data;
    },

    async submit(body: SandboxSubmitBody): Promise<RecheckSubmitResponse> {
      const payload = SandboxSubmitBody.safeParse(body);

      if (!payload.success) {
        throw new PermanentApiError('sandbox.submit: Invalid request body');
      }

      const result = RecheckSubmitResponse.safeParse(await request('sandbox.submit', payload.data));

      if (!result.success) {
        throw new PermanentApiError('sandbox.submit: Invalid response');
      }

      return result.data;
    },
  };
}
