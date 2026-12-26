// @vitest-environment jsdom
import type { AiStatus } from '@codemark/contracts';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
import { AiStatusPanel } from './AiStatusPanel';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
    i18n: { language: 'en-GB' },
  }),
}));

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
  errorKey: () => 'errors.NOT_FOUND',
}));

afterEach(() => {
  cleanup();
  apiMock.mockReset();
});

const examId = '00000000-0000-4000-8000-000000000103';
const status: AiStatus = {
  jobsQueued: 3,
  jobsFailed: 1,
  neuronsUsedToday: 1234.6,
  dailyBudget: 9000,
  estimatedFinish: '2026-12-02T15:03:00.000Z',
};

function show(client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })) {
  render(
    <QueryClientProvider client={client}>
      <AiStatusPanel examId={examId} />
    </QueryClientProvider>,
  );
  return client;
}

describe('AiStatusPanel', () => {
  it('shows the jobs, the Neurons and the finish time in Ljubljana', async () => {
    apiMock.mockResolvedValue(status);
    show();

    expect(screen.getByText('common.loading')).toBeTruthy();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();
    expect(screen.getByText('grading.failed {"jobs":1}')).toBeTruthy();
    expect(screen.getByText('grading.neurons {"used":1234,"budget":9000}')).toBeTruthy();
    expect(screen.getByText('grading.finish {"time":"2 December 2026 16:03"}')).toBeTruthy();
    expect(apiMock).toHaveBeenCalledWith('grading.aiStatus', { params: { examId } });
  });

  it('says when there is no estimate for the queue yet', async () => {
    apiMock.mockResolvedValue({ ...status, estimatedFinish: null });
    show();
    expect(await screen.findByText('grading.noEstimate')).toBeTruthy();
  });

  it('shows no estimate and no failures when nothing waits', async () => {
    apiMock.mockResolvedValue({ ...status, jobsQueued: 0, jobsFailed: 0, estimatedFinish: null });
    show();
    expect(await screen.findByText('grading.queued {"jobs":0}')).toBeTruthy();
    expect(screen.queryByText(/grading\.(finish|noEstimate|failed)/)).toBeNull();
  });

  it('says when the queue moved, but not for the first answer or an equal one', async () => {
    apiMock.mockResolvedValue(status);
    const onProgress = vi.fn();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AiStatusPanel examId={examId} onProgress={onProgress} />
      </QueryClientProvider>,
    );
    const answer = (fields: Partial<AiStatus>) =>
      act(async () => {
        apiMock.mockResolvedValue({ ...status, ...fields });
        await client.invalidateQueries();
      });
    await screen.findByText('grading.queued {"jobs":3}');
    await answer({ neuronsUsedToday: 1300 });
    await screen.findByText(/"used":1300/);
    expect(onProgress).not.toHaveBeenCalled();
    await answer({ jobsQueued: 2 });
    await waitFor(() => expect(onProgress).toHaveBeenCalledTimes(1));
    await answer({ jobsQueued: 2, jobsFailed: 2 });
    await waitFor(() => expect(onProgress).toHaveBeenCalledTimes(2));
    expect(onProgress).toHaveBeenLastCalledWith(false);
    await answer({ jobsQueued: 0 });
    await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith(true)); // the last one ended
  });

  it('keeps the last status under the error when a reload fails, and clears it after a good one', async () => {
    apiMock.mockResolvedValueOnce(status).mockRejectedValueOnce(new Error('gone'));
    const client = show();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();

    await client.refetchQueries();
    expect((await screen.findByRole('alert')).textContent).toBe('errors.NOT_FOUND');
    expect(screen.getByText('grading.queued {"jobs":3}')).toBeTruthy();

    apiMock.mockResolvedValueOnce({ ...status, jobsQueued: 2 });
    await client.refetchQueries();
    expect(await screen.findByText('grading.queued {"jobs":2}')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['UNAUTHENTICATED', 401],
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
  ] as const)('hides the last status once a reload answers %s, at once', async (code, http) => {
    apiMock.mockResolvedValueOnce(status).mockRejectedValue(new ApiClientError(code, http, 'no'));
    const client = show();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();

    await client.refetchQueries();
    expect((await screen.findByRole('alert')).textContent).toBe('errors.NOT_FOUND');
    expect(screen.queryByText(/grading\.(queued|neurons)/)).toBeNull();
    expect(apiMock).toHaveBeenCalledTimes(2); // no retries
  });

  it('keeps the status hidden after a later failure of another kind, until a new answer', async () => {
    apiMock
      .mockResolvedValueOnce(status)
      .mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403, 'no'))
      .mockRejectedValue(new Error('offline'));
    const client = show();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();

    await client.refetchQueries();
    await client.refetchQueries();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/grading\.(queued|neurons)/)).toBeNull();

    apiMock.mockReset().mockResolvedValue({ ...status, jobsQueued: 2 });
    await client.refetchQueries();
    expect(await screen.findByText('grading.queued {"jobs":2}')).toBeTruthy();
  });

  it('keeps the status hidden when the panel mounts again on the same client', async () => {
    apiMock
      .mockResolvedValueOnce(status)
      .mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403, 'no'))
      .mockRejectedValue(new Error('offline'));
    const client = show();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();
    await client.refetchQueries();
    await client.refetchQueries();
    expect(screen.queryByText(/grading\.(queued|neurons)/)).toBeNull();

    // the professor opens a submission and comes back to the queue
    cleanup();
    show(client);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/grading\.(queued|neurons)/)).toBeNull();
  });

  it('keeps the last status when a reload fails with a server error', async () => {
    apiMock
      .mockResolvedValueOnce(status)
      .mockRejectedValue(new ApiClientError('INTERNAL', 500, 'down'));
    const client = show();
    expect(await screen.findByText('grading.queued {"jobs":3}')).toBeTruthy();

    await client.refetchQueries();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('grading.queued {"jobs":3}')).toBeTruthy();
  });

  it('shows the translated error', async () => {
    apiMock.mockRejectedValue(new Error('gone'));
    show();
    expect((await screen.findByRole('alert')).textContent).toBe('errors.NOT_FOUND');
  });
});
