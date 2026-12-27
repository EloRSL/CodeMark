import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSandboxApi } from './api';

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

  it('rejects unauthorized requests', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));

    await expect(api.next(['python'])).rejects.toThrow('HTTP 401');
  });

  it('rejects invalid API responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ invalid: true })));

    await expect(api.next(['python'])).rejects.toThrow();
  });

  it('rejects network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')));

    await expect(api.next(['python'])).rejects.toThrow('Network unavailable');
  });

  it('does not submit an empty result batch', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await expect(api.submit({ examId, results: [] })).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
