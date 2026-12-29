import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSandboxApi, PermanentApiError, RejectedBatchError } from './api';

const origin = 'https://example.test';
const secret = 'test-secret';
const api = createSandboxApi(origin, secret);

const examId = '00000000-0000-4000-8000-000000000001';
const submissionId = '00000000-0000-4000-8000-000000000002';
const testId = '00000000-0000-4000-8000-000000000003';

describe('Sandbox API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches the next batch with bearer authentication', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ examId: null, items: [] }));

    vi.stubGlobal('fetch', fetchMock);

    expect(await api.next(['python', 'sql'])).toEqual({
      examId: null,
      items: [],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('/api/sandbox/recheck?languages=python,sql', origin),
      expect.objectContaining({
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secret}`,
        },
        redirect: 'error',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('submits checked outputs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        stored: 1,
        gradingJobsQueued: 1,
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    const body = {
      examId,
      results: [
        {
          submissionId,
          version: 1,
          outputs: [
            {
              testId,
              stdout: 'ok\n',
              stderr: '',
              exitCode: 0,
              timedOut: false,
              durationMs: 10,
            },
          ],
        },
      ],
    };

    expect(await api.submit(body)).toEqual({
      stored: 1,
      gradingJobsQueued: 1,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('/api/sandbox/recheck', origin),
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: expect.any(String),
        redirect: 'error',
      }),
    );

    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual(body);
  });

  it.each([400, 401, 403, 404, 409, 422])(
    'treats HTTP %i as a permanent API error',
    async (status) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));

      await expect(api.next(['python'])).rejects.toBeInstanceOf(PermanentApiError);
    },
  );

  it.each([408, 429, 500, 502, 503, 504])('allows retrying HTTP %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));

    await expect(api.next(['python'])).rejects.toThrow(`HTTP ${status}`);
    await expect(api.next(['python'])).rejects.not.toBeInstanceOf(PermanentApiError);
  });

  it('treats invalid API responses as permanent errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ invalid: true })));

    await expect(api.next(['python'])).rejects.toBeInstanceOf(PermanentApiError);
  });

  it('treats malformed JSON as a permanent error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not JSON')));

    await expect(api.next(['python'])).rejects.toBeInstanceOf(PermanentApiError);
  });

  it('allows retrying an interrupted response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockRejectedValue(new TypeError('Connection lost')),
      }),
    );

    await expect(api.next(['python'])).rejects.toThrow('Response body could not be read');
    await expect(api.next(['python'])).rejects.not.toBeInstanceOf(PermanentApiError);
  });

  it('rejects network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')));

    await expect(api.next(['python'])).rejects.toThrow('Network request failed');
  });

  it('names the code of a network failure', async () => {
    const cause = Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed', { cause })));

    await expect(api.next(['python'])).rejects.toThrow(
      'sandbox.next: Network request failed (ENOTFOUND)',
    );
  });

  it.each([400, 404, 409, 401])('classifies submit HTTP %i correctly', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));

    const body = {
      examId,
      results: [
        {
          submissionId,
          version: 1,
          outputs: [
            {
              testId,
              stdout: 'ok\n',
              stderr: '',
              exitCode: 0,
              timedOut: false,
              durationMs: 10,
            },
          ],
        },
      ],
    };

    await expect(api.submit(body)).rejects.toBeInstanceOf(
      status === 401 ? PermanentApiError : RejectedBatchError,
    );
  });

  it('does not expose sensitive details from network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(
        new Error(`Authorization: Bearer ${secret}`, {
          cause: new Error('Sensitive request data'),
        }),
      ),
    );

    const request = api.next(['python']);

    await expect(request).rejects.toThrow(/^sandbox\.next: Network request failed$/);
    await expect(request).rejects.not.toHaveProperty('cause');
  });

  it('does not expose sensitive details from response errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockRejectedValue(new TypeError('Sensitive student data')),
      }),
    );

    const request = api.next(['python']);

    await expect(request).rejects.toThrow('sandbox.next: Response body could not be read');
    await expect(request).rejects.not.toHaveProperty('cause');
  });

  it('does not submit an empty result batch', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(api.submit({ examId, results: [] })).rejects.toBeInstanceOf(PermanentApiError);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
