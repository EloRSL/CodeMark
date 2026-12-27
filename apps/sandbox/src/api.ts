import {
  endpoints,
  type Language,
  LIMITS,
  SandboxBatch,
  SandboxSubmitBody,
  RecheckSubmitResponse,
} from '@codemark/contracts';

export function createSandboxApi(origin: string, secret: string) {
  async function request(
    key: 'sandbox.next' | 'sandbox.submit',
    { query = '', body }: { query?: string; body?: SandboxSubmitBody },
  ): Promise<unknown> {
    const { method, path } = endpoints[key];

    const response = await fetch(new URL(`/api${path}${query}`, origin), {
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
      throw new Error(`${key}: HTTP ${response.status}`);
    }

    return response.json();
  }

  return {
    /** Asks only for submissions in these languages (S55). */
    async next(languages: Language[]): Promise<SandboxBatch> {
      const query = `?languages=${languages.join(',')}`;

      return SandboxBatch.parse(await request('sandbox.next', { query }));
    },

    async submit(body: SandboxSubmitBody): Promise<RecheckSubmitResponse> {
      return RecheckSubmitResponse.parse(
        await request('sandbox.submit', { body: SandboxSubmitBody.parse(body) }),
      );
    },
  };
}
