// @vitest-environment jsdom
import { LIMITS, type ExamStatus, type Notice } from '@codemark/contracts';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from './api';
import { nextCursor, serverOffset, useExamStatus } from './status';

const T = Date.parse('2026-12-01T10:00:00.000Z');
const POLL = LIMITS.pollIntervalMs;
const notice = (id: number): Notice => ({
  id,
  kind: 'exam_closed',
  payload: {},
  createdAt: '2026-12-01T10:00:00.000Z',
});
const status = (latestNoticeId: number, ids: number[] = []): ExamStatus => ({
  serverTime: '2026-12-01T10:00:00.000Z',
  state: 'open',
  opensAt: '2026-12-01T09:00:00.000Z',
  closesAt: '2026-12-01T11:00:00.000Z',
  version: 1,
  notices: ids.map(notice),
  latestNoticeId,
});

describe('useExamStatus helpers', () => {
  it('measures the offset from the middle of the request', () => {
    const server = Date.parse('2026-12-01T10:00:00.000Z');
    expect(serverOffset('2026-12-01T10:00:00.000Z', server - 3000, server - 1000)).toBe(2000);
    expect(serverOffset('2026-12-01T10:00:00.000Z', server + 500, server + 1500)).toBe(-1000);
  });

  it('starts the cursor at latestNoticeId', () => {
    expect(nextCursor(null, status(7))).toBe(7);
    expect(nextCursor(null, status(0))).toBe(0);
  });

  it('advances to the newest notice received while a full page means more may follow', () => {
    const page = Array.from({ length: LIMITS.noticesPerPoll }, (_, i) => i + 1);
    expect(nextCursor(0, status(80, page))).toBe(LIMITS.noticesPerPoll);
  });

  it("skips to latestNoticeId after a shorter page, past other students' notices", () => {
    expect(nextCursor(7, status(12, [8, 9]))).toBe(12);
    expect(nextCursor(7, status(30))).toBe(30);
    expect(nextCursor(7, status(7))).toBe(7);
    // An older answer never moves the cursor back.
    expect(nextCursor(30, status(12))).toBe(30);
  });
});

// A fake exams.status (api.md #10): the notices in `served`, `latencyMs` of network time,
// and a server clock `skewMs` ahead of the browser, read halfway through the request.
let served: Notice[];
let latencyMs: number;
let skewMs: number;
let down: boolean; // fetch gets no answer while true
let refusal: { status: number; code: string } | null; // what the server answers instead, if any
// Fake timers give a 0 ms timer made during a tick 1 ms of delay, so a tick(0) would never
// run react-query's setTimeout(0) batches or a 0 ms sleep. Microtasks run inside every tick.
notifyManager.setScheduler(queueMicrotask);
const sleep = (ms: number) => (ms ? new Promise((resolve) => setTimeout(resolve, ms)) : null);
const fetchMock = vi.fn<typeof fetch>(async (input) => {
  const since = new URL(String(input), 'http://localhost').searchParams.get('since');
  if (down) throw new TypeError('Failed to fetch');
  if (refusal) {
    const error = { code: refusal.code, message: '' };
    return { ok: false, status: refusal.status, json: async () => ({ error }) } as Response;
  }
  await sleep(latencyMs / 2);
  const serverTime = new Date(Date.now() + skewMs).toISOString();
  await sleep(latencyMs / 2);
  const body: ExamStatus = {
    ...status(served.at(-1)?.id ?? 0),
    serverTime,
    notices: since === null ? [] : served.filter((n) => n.id > Number(since)).slice(0, 50),
  };
  // Not a real Response: reading its body stream doesn't finish inside fake-timer ticks.
  return { ok: true, status: 200, json: async () => body } as Response;
});
vi.stubGlobal('fetch', fetchMock);

let visibility: DocumentVisibilityState;
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(StrictMode, null, createElement(QueryClientProvider, { client }, children));

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const urls = () => fetchMock.mock.calls.map(([input]) => String(input));
const ids = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls.map(([n]) => (n as Notice).id);
const setVisibility = async (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  await tick(0);
};
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

async function mountStatus(onNotice?: (n: Notice) => void) {
  const hook = renderHook(() => useExamStatus('e1', { onNotice }), { wrapper });
  await tick(latencyMs); // the first answer
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  served = [];
  latencyMs = 0;
  skewMs = 0;
  down = false;
  refusal = null;
  visibility = 'visible';
  client = new QueryClient();
  fetchMock.mockClear();
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});

describe('useExamStatus', () => {
  it('asks without since first, then polls every pollIntervalMs from the cursor', async () => {
    served = [notice(1), notice(2)];
    const { result } = await mountStatus();
    expect(urls()).toEqual(['/api/exams/e1/status']);
    expect(result.current.status?.latestNoticeId).toBe(2);
    await tick(POLL - 1);
    expect(urls()).toHaveLength(1);
    await tick(1);
    expect(urls()).toEqual(['/api/exams/e1/status', '/api/exams/e1/status?since=2']);
  });

  it('asks nothing while it is not enabled', async () => {
    const hook = renderHook(({ enabled }) => useExamStatus('e1', { enabled }), {
      wrapper,
      initialProps: { enabled: false },
    });
    await tick(2 * POLL);
    expect(urls()).toHaveLength(0);
    hook.rerender({ enabled: true });
    await tick(0);
    expect(urls()).toHaveLength(1);
  });

  it('pauses while the tab is hidden and polls at once when it is visible again', async () => {
    await mountStatus();
    await setVisibility('hidden');
    await tick(3 * POLL);
    expect(urls()).toHaveLength(1);
    await setVisibility('visible');
    expect(urls()).toHaveLength(2);
  });

  it('asks again soon after a failed poll, because Submit waits for a good one', async () => {
    const { result } = await mountStatus();
    down = true;
    await tick(POLL + 7000); // the poll, and react-query's three retries after 1, 2 and 4 s
    expect(result.current.error).toBeInstanceOf(NetworkError);
    down = false;
    await tick(LIMITS.pollRetryMs);
    expect(result.current.error).toBeNull();
    const polls = urls().length;
    await tick(POLL - 1); // and then as rarely as before
    expect(urls()).toHaveLength(polls);
  });

  it('sends one request per poll while the server is down, not each with its retries', async () => {
    await mountStatus();
    down = true;
    await tick(POLL + 7000);
    const before = urls().length;
    await tick(6 * LIMITS.pollRetryMs);
    expect(urls()).toHaveLength(before + 6);
  });

  it('asks no sooner after a denial, which no retry changes', async () => {
    const { result } = await mountStatus();
    refusal = { status: 401, code: 'UNAUTHENTICATED' };
    await tick(POLL + 7000);
    expect(result.current.error).toMatchObject({ status: 401 });
    const before = urls().length;
    await tick(POLL - 1);
    expect(urls()).toHaveLength(before);
  });

  it('asks again soon after an error of the server', async () => {
    const { result } = await mountStatus();
    refusal = { status: 500, code: 'INTERNAL' };
    await tick(POLL + 7000);
    expect(result.current.error).toMatchObject({ status: 500 });
    refusal = null;
    await tick(LIMITS.pollRetryMs);
    expect(result.current.error).toBeNull();
  });

  it('keeps the error of a first poll while the next one runs, so the page stays', async () => {
    down = true;
    const { result } = await mountStatus();
    await tick(7000);
    expect(result.current.error).toBeInstanceOf(NetworkError);
    latencyMs = 4000;
    down = false;
    await tick(LIMITS.pollRetryMs + 1000); // the next poll is on its way
    expect(result.current.status).toBeNull();
    expect(result.current.error).toBeInstanceOf(NetworkError);
    await tick(3000);
    expect(result.current.status).not.toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('refresh() polls now and reuses a poll that is already running', async () => {
    latencyMs = 1000;
    const { result } = await mountStatus();
    act(() => result.current.refresh());
    act(() => result.current.refresh());
    expect(urls()).toHaveLength(2);
    await tick(latencyMs);
    while (urls().length < 3) await tick(100); // the next interval poll starts
    act(() => result.current.refresh());
    expect(urls()).toHaveLength(3);
  });

  it('gives every mounted hook each new notice once, in order', async () => {
    served = [notice(1)];
    const first = vi.fn();
    const second = vi.fn();
    renderHook(
      () => [useExamStatus('e1', { onNotice: first }), useExamStatus('e1', { onNotice: second })],
      { wrapper },
    );
    await tick(0);
    served.push(notice(2), notice(3));
    await tick(POLL);
    await tick(POLL);
    served.push(notice(4));
    await tick(POLL);
    expect(ids(first)).toEqual([2, 3, 4]);
    expect(ids(second)).toEqual([2, 3, 4]);
    expect(urls()).toHaveLength(4); // the two hooks share one poll

    // A hook mounted later gets only what arrives after it mounts.
    const later = vi.fn();
    renderHook(() => useExamStatus('e1', { onNotice: later }), { wrapper });
    await tick(0);
    served.push(notice(5));
    await tick(POLL);
    expect(ids(later)).toEqual([5]);
    expect(ids(first)).toEqual([2, 3, 4, 5]);
  });

  it('gives a notice to the newest onNotice, and only once when the server repeats it', async () => {
    const old = vi.fn();
    const newest = vi.fn();
    const { rerender } = renderHook(({ onNotice }) => useExamStatus('e1', { onNotice }), {
      wrapper,
      initialProps: { onNotice: old },
    });
    await tick(0);
    rerender({ onNotice: newest });
    served = [notice(1)];
    await tick(POLL);
    const repeated = { ...status(2, [1, 2]) };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => repeated,
    } as Response);
    await tick(POLL);
    expect(ids(newest)).toEqual([1, 2]);
    expect(old).not.toHaveBeenCalled();
  });

  it('reads more than 50 new notices over two polls without skipping any', async () => {
    const onNotice = vi.fn();
    await mountStatus(onNotice);
    served = range(1, 60).map(notice);
    await tick(POLL);
    expect(ids(onNotice)).toEqual(range(1, 50));
    await tick(POLL);
    expect(ids(onNotice)).toEqual(range(1, 60));
    expect(urls().slice(1)).toEqual([
      '/api/exams/e1/status?since=0',
      '/api/exams/e1/status?since=50',
    ]);
  });

  it('measures serverOffsetMs from the middle of the request', async () => {
    latencyMs = 2000;
    skewMs = 5000;
    const hook = renderHook(() => useExamStatus('e1'), { wrapper });
    expect(hook.result.current).toMatchObject({ status: null, serverOffsetMs: 0 });
    await tick(latencyMs);
    expect(hook.result.current.serverOffsetMs).toBe(5000);
  });

  it('keeps the last status and reports a failing poll until one succeeds', async () => {
    served = [notice(1)];
    const { result } = await mountStatus();
    expect(result.current.error).toBeNull();
    down = true;
    await tick(POLL);
    await tick(7000); // react-query's three retries, after 1, 2 and 4 seconds
    expect(result.current.error).toBeInstanceOf(NetworkError);
    expect(result.current.status?.latestNoticeId).toBe(1);
    down = false;
    act(() => result.current.refresh());
    await tick(0);
    expect(result.current.error).toBeNull();
  });
});
