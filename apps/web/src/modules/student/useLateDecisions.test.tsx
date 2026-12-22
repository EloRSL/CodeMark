// @vitest-environment jsdom
import { LIMITS, type Notice } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useLateDecisions } from './useLateDecisions';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));

afterEach(cleanup);

const decision = (id: number, submissionId: string): Notice => ({
  id,
  createdAt: '2026-12-22T10:00:00.000Z',
  kind: 'late_decision',
  payload: { submissionId, taskId: 'task', decision: 'accepted' },
});

describe('useLateDecisions (S31)', () => {
  it('reads past a full page of notices', async () => {
    const full = Array.from({ length: LIMITS.noticesPerPoll }, (_, i) => decision(i + 1, `s${i}`));
    vi.mocked(api)
      .mockResolvedValueOnce({ notices: full } as never)
      .mockResolvedValueOnce({ notices: [decision(full.length + 1, 'last')] } as never);
    const client = new QueryClient();
    const { result } = renderHook(() => useLateDecisions('exam', 'user', true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() => expect(result.current.data?.last).toBe('accepted'));
    // the key the page invalidates when a new decision arrives
    expect(client.getQueryData(['late-decisions', 'exam', 'user'])).toEqual(result.current.data);
    expect(api).toHaveBeenLastCalledWith('exams.status', {
      params: { examId: 'exam' },
      query: { since: full.length },
    });
  });
});
