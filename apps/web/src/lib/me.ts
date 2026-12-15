import type { Me } from '@codemark/contracts';
import { hashKey, useQuery, type QueryClient } from '@tanstack/react-query';
import { api, ApiClientError } from './api';

export const ME_QUERY_KEY = ['me'] as const;

/** me.get: the signed-in user, or null when signed out. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return await api('me.get', {});
  } catch (error) {
    if (error instanceof ApiClientError && error.code === 'UNAUTHENTICATED') return null;
    throw error;
  }
}

/**
 * Keeps this browser's tabs on one user (#122). The session cookie is shared, so a sign-in or
 * sign-out in one tab changes the user of all of them, while `me` below never reloads on its own.
 * A tab whose user changes, its first load included, asks the others to check; each asks the
 * server again and reloads when the cookie now belongs to someone else, which drops everything
 * cached and typed for the old user, as sign-out does. Returns the cleanup.
 */
export function keepOneUserAcrossTabs(client: QueryClient, reload: () => void): () => void {
  // Stryker disable next-line StringLiteral: every tab uses this name, so any one name works the same
  const channel = new BroadcastChannel('codemark-me');
  let seen: string | null | undefined; // undefined until this tab has its user
  const reloadOnce = () => {
    stop(); // this page is done: one reload, whatever else arrives meanwhile
    reload();
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.query.queryHash !== hashKey(ME_QUERY_KEY)) return;
    const id = (event.action.data as Me | null | undefined)?.id ?? null;
    if (id === seen) return;
    // A change set here (manual: sign-in, sign-out) is this tab's own. Any answer from the server
    // with another user means the cookie isn't this page's user anymore, whatever asked.
    if (seen !== undefined && !event.action.manual) return reloadOnce();
    seen = id;
    channel.postMessage(null);
  });
  // The message says only that some tab's user changed: the cookie, not the sender, says to whom.
  // Without an answer this tab can't tell whose page it shows, so it reloads, and the reloaded
  // page shows the error (G21).
  channel.onmessage = () =>
    void client
      .refetchQueries({ queryKey: ME_QUERY_KEY }, { throwOnError: true })
      .catch(reloadOnce);
  function stop() {
    unsubscribe();
    channel.close();
  }
  return stop;
}

/** The signed-in user, or null when signed out. Sign-in and sign-out set this query's data. */
export function useMe(): { me: Me | null; isLoading: boolean; error: Error | null } {
  const { data, isLoading, error } = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    staleTime: Infinity, // only sign-in, sign-out and me.update change it, and they set it
  });
  return { me: data ?? null, isLoading, error };
}
