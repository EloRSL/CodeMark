import { LIMITS, type Receipt } from '@codemark/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, NetworkError, ApiClientError } from '../../lib/api';
import { submitCode } from './submitCode';

vi.mock('../../lib/api', { spy: true });
const submitApi = vi.mocked(api<'submissions.create'>);

const examId = crypto.randomUUID();
const taskId = crypto.randomUUID();
const code = 'print(42)';

const receipt: Receipt = {
  submissionId: crypto.randomUUID(),
  taskId,
  version: 1,
  sha256: 'a'.repeat(64),
  arrivedAt: '2026-12-08T15:00:00.000Z',
  late: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('submitCode', () => {
  it('submits the code and returns the receipt', async () => {
    submitApi.mockResolvedValueOnce(receipt);

    const result = await submitCode(examId, taskId, 1, code);

    expect(result).toEqual(receipt);
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('submissions.create', {
      params: { examId, taskId },
      body: {
        code,
        version: 1,
        retryKey: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
      },
    });
  });

  it('creates a new retry key for each submission', async () => {
    submitApi.mockResolvedValue(receipt);

    await submitCode(examId, taskId, 1, code);
    await submitCode(examId, taskId, 1, code);

    const first = submitApi.mock.calls[0]?.[1].body;
    const second = submitApi.mock.calls[1]?.[1].body;

    expect(first).not.toEqual(second);
  });

  it('propagates API errors', async () => {
    const error = new ApiClientError('LIMIT_EXCEEDED', 422, 'Submission limit exceeded');

    submitApi.mockRejectedValueOnce(error);

    await expect(submitCode(examId, taskId, 1, code)).rejects.toBe(error);

    expect(api).toHaveBeenCalledTimes(1);
  });

  it('retries network errors with the same retry key', async () => {
    submitApi
      .mockRejectedValueOnce(new NetworkError('Connection lost'))
      .mockResolvedValueOnce(receipt);

    const onRetry = vi.fn();
    const pending = submitCode(examId, taskId, 1, code, onRetry);

    await vi.advanceTimersByTimeAsync(0);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1999);
    expect(api).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(await pending).toEqual(receipt);
    expect(api).toHaveBeenCalledTimes(2);
    expect(submitApi.mock.calls[0]).toEqual(submitApi.mock.calls[1]);
  });

  it('stops after the maximum number of retries', async () => {
    const error = new NetworkError('Connection lost');
    const onRetry = vi.fn();

    submitApi.mockRejectedValue(error);

    const assertion = expect(submitCode(examId, taskId, 1, code, onRetry)).rejects.toBe(error);

    await vi.runAllTimersAsync();
    await assertion;

    expect(api).toHaveBeenCalledTimes(LIMITS.submissionMaxRetries + 1);
    expect(onRetry).toHaveBeenCalledTimes(LIMITS.submissionMaxRetries);
  });

  it('accepts a successful final retry after the exact delays', async () => {
    for (let i = 0; i < LIMITS.submissionMaxRetries; i++) {
      submitApi.mockRejectedValueOnce(new NetworkError('Connection lost'));
    }

    submitApi.mockResolvedValueOnce(receipt);

    const onRetry = vi.fn();
    const pending = submitCode(examId, taskId, 1, code, onRetry);

    await vi.advanceTimersByTimeAsync(0);

    for (const [index, delay] of [2000, 5000, 10000].entries()) {
      expect(onRetry).toHaveBeenCalledTimes(index + 1);

      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(api).toHaveBeenCalledTimes(index + 1);

      await vi.advanceTimersByTimeAsync(1);
      expect(api).toHaveBeenCalledTimes(index + 2);
    }

    expect(await pending).toEqual(receipt);
    expect(api).toHaveBeenCalledTimes(4);
  });

  it('stops retrying when the server returns an API error', async () => {
    const error = new ApiClientError('LIMIT_EXCEEDED', 422, 'Submission limit exceeded');

    submitApi
      .mockRejectedValueOnce(new NetworkError('Connection lost'))
      .mockRejectedValueOnce(error);

    const assertion = expect(submitCode(examId, taskId, 1, code)).rejects.toBe(error);

    await vi.runAllTimersAsync();
    await assertion;

    expect(api).toHaveBeenCalledTimes(2);
  });
});
