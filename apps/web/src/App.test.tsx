// @vitest-environment jsdom
import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from './App';

const noNetwork = () => Promise.reject(new Error('no network'));

beforeEach(() => {
  queryClient.mount(); // as QueryClientProvider does: it listens for the browser going online
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // the caches log every failure
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.unmount();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('queryClient', () => {
  it('fails a request while the browser is offline instead of pausing it (G21)', async () => {
    onlineManager.setOnline(false);
    const query = new QueryObserver(queryClient, {
      queryKey: ['offline'],
      queryFn: noNetwork,
      retry: false,
    });
    const unsubscribe = query.subscribe(() => undefined);
    await vi.waitFor(() => expect(query.getCurrentResult().error?.message).toBe('no network'));
    unsubscribe();

    const mutation = new MutationObserver(queryClient, { mutationFn: noNetwork });
    const outcome = mutation.mutate().then(
      () => 'done',
      (error: Error) => error.message,
    );
    await vi.waitFor(() => expect(mutation.getCurrentResult().status).toBe('error'));
    expect(await outcome).toBe('no network');
  });

  it('refetches when the browser is back online', async () => {
    const queryFn = vi.fn(() => Promise.resolve(1));
    const query = new QueryObserver(queryClient, { queryKey: ['reconnect'], queryFn });
    const unsubscribe = query.subscribe(() => undefined);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    unsubscribe();
  });
});
