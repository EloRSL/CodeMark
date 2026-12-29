import {
  endpoints,
  type Language,
  LIMITS,
  SandboxBatch,
  SandboxSubmitBody,
  RecheckSubmitResponse,
} from '@codemark/contracts';

export class PermanentApiError extends Error {}
export class RejectedBatchError extends Error {}

export function createSandboxApi(origin: string, secret: string) {
  async function request(
    key: 'sandbox.next' | 'sandbox.submit',
    { query = '', body }: { query?: string; body?: SandboxSubmitBody },
  ): Promise<unknown> {
    const { method, path } = endpoints[key];

    let response: Response;

    try {
      response = await fetch(new URL(`/api${path}${query}`, origin), {
        method,
        headers: {
          Authorization: `Bearer ${secret}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(LIMITS.requestMs),
        redirect: 'error',
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Request timed out'
          : 'Network request failed';
      const cause = error instanceof Error ? error.cause : undefined;
      const code = cause instanceof Error && 'code' in cause ? ` (${String(cause.code)})` : '';

      // eslint-disable-next-line preserve-caught-error -- Do not expose sensitive request details.
      throw new Error(`${key}: ${reason}${code}`);
    }

    if (!response.ok) {
      const status = response.status;
      const message = `${key}: HTTP ${status}`;

      if (status === 408 || status === 429 || status >= 500) {
        throw new Error(message);
      }

      if (key === 'sandbox.submit' && [400, 404, 409].includes(status)) {
        throw new RejectedBatchError(message);
      }

      throw new PermanentApiError(message);
    }

    try {
      return await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new PermanentApiError(`${key}: Invalid JSON response`);
      }

      // eslint-disable-next-line preserve-caught-error -- Do not expose response contents.
      throw new Error(`${key}: Response body could not be read`);
    }
  }

  return {
    /** Asks only for submissions in these languages (S55). */
    async next(languages: Language[]): Promise<SandboxBatch> {
      const query = `?languages=${languages.join(',')}`;
      const result = SandboxBatch.safeParse(await request('sandbox.next', { query }));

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

      const result = RecheckSubmitResponse.safeParse(
        await request('sandbox.submit', { body: payload.data }),
      );

      if (!result.success) {
        throw new PermanentApiError('sandbox.submit: Invalid response');
      }

      return result.data;
    },
  };
}
