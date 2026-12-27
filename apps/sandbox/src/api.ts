import {
  endpoints,
  LIMITS,
  SandboxBatch,
  SandboxSubmitBody,
  RecheckSubmitResponse,
} from '@codemark/contracts';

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
      throw new Error(`${key}: HTTP ${response.status}`);
    }

    return response.json();
  }

  return {
    async next(): Promise<SandboxBatch> {
      return SandboxBatch.parse(await request('sandbox.next'));
    },

    async submit(body: SandboxSubmitBody): Promise<RecheckSubmitResponse> {
      return RecheckSubmitResponse.parse(
        await request('sandbox.submit', SandboxSubmitBody.parse(body)),
      );
    },
  };
}
