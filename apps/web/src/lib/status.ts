import { LIMITS, type ExamStatus, type Notice } from '@codemark/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { api, ApiClientError } from './api';

type StatusData = { status: ExamStatus; serverOffsetMs: number; cursor: number };

/** Server time minus browser time, taking the request's midpoint as the moment the server answered. */
export function serverOffset(serverTime: string, sentAt: number, receivedAt: number): number {
  return Date.parse(serverTime) - (sentAt + receivedAt) / 2;
}

/**
 * The first answer starts at latestNoticeId. A full page advances to the newest notice received,
 * because more may follow; a shorter one had them all, so it skips to latestNoticeId, past other
 * students' notices the server would otherwise read again on every poll (CAP-8).
 */
export function nextCursor(cursor: number | null, status: ExamStatus): number {
  if (cursor === null) return status.latestNoticeId;
  if (status.notices.length < LIMITS.noticesPerPoll) return Math.max(cursor, status.latestNoticeId);
  return Math.max(cursor, status.notices.at(-1)?.id ?? cursor);
}

/** A denial, or an exam that is gone: asking again soon changes nothing. */
const isRefused = (error: Error) => error instanceof ApiClientError && error.status < 500;

/**
 * Polls exams.status every LIMITS.pollIntervalMs while the tab is visible (LIMITS.pollRetryMs
 * after a failed poll), at once when it becomes visible again (react-query's
 * refetchOnWindowFocus), and on refresh().
 */
export function useExamStatus(
  examId: string,
  options?: { onNotice?: (notice: Notice) => void; enabled?: boolean },
): { status: ExamStatus | null; serverOffsetMs: number; error: Error | null; refresh(): void } {
  const client = useQueryClient();
  const queryKey = ['exams.status', examId];
  // The last poll's error, also while the next one runs: react-query forgets it then without data.
  const failed = useRef<{ examId: string; error: Error } | null>(null);
  const {
    data,
    error: current,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async (): Promise<StatusData> => {
      const cursor = client.getQueryData<StatusData>(queryKey)?.cursor ?? null;
      const sentAt = Date.now();
      const status = await api('exams.status', {
        params: { examId },
        query: cursor === null ? {} : { since: cursor },
      });
      const serverOffsetMs = serverOffset(status.serverTime, sentAt, Date.now());
      return { status, serverOffsetMs, cursor: nextCursor(cursor, status) };
    },
    enabled: options?.enabled,
    // the next poll is the retry once one has failed: many open pages must not flood a server in trouble
    retry: (failures) => failures < 3 && failed.current === null,
    // react-query skips it while the tab is hidden; soon after a failed poll, as Submit waits for it
    refetchInterval: ({ state: { error } }) =>
      error && !isRefused(error) ? LIMITS.pollRetryMs : LIMITS.pollIntervalMs,
  });
  if (current) failed.current = { examId, error: current };
  else if (data || failed.current?.examId !== examId) failed.current = null;
  const error = failed.current?.error ?? null;

  const onNotice = useRef(options?.onNotice);
  useEffect(() => {
    onNotice.current = options?.onNotice;
  });

  // Notices already in the cache when this hook mounts went to whoever was listening then.
  const delivered = useRef<{ examId: string; cursor: number } | null>(null);
  useEffect(() => {
    if (!data) return;
    const from = delivered.current?.examId === examId ? delivered.current.cursor : null;
    delivered.current = { examId, cursor: data.cursor };
    if (from === null) return;
    for (const notice of data.status.notices) if (notice.id > from) onNotice.current?.(notice);
  }, [data, examId]);

  const refresh = useCallback(() => void refetch({ cancelRefetch: false }), [refetch]);
  // A failed poll keeps the last good status and sets error until a poll succeeds (G21).
  return {
    status: data?.status ?? null,
    serverOffsetMs: data?.serverOffsetMs ?? 0,
    error,
    refresh,
  };
}
