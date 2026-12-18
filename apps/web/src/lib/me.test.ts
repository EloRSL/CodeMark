import type { Me } from '@codemark/contracts';
import { hashKey, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiClientError } from './api';
import { fetchMe, keepOneUserAcrossTabs, ME_QUERY_KEY } from './me';

vi.mock('./api', { spy: true });

const user = (id: string, name: string): Me => ({
  id,
  email: `${name}@example.com`,
  name,
  role: 'student',
  enrolmentNo: null,
  locale: 'sl',
  demo: true,
});
const ana = user('00000000-0000-4000-8000-00000000000a', 'Ana');
const bor = user('00000000-0000-4000-8000-00000000000b', 'Bor');

// The session cookie every tab of the browser shares: me.get answers with its user, or 401.
let cookie: Me | null = null;
let serverDown = false;
const stops: (() => void)[] = [];
beforeEach(() => {
  vi.mocked(api).mockImplementation((() => {
    if (serverDown) return Promise.reject(new Error('no network'));
    if (!cookie) return Promise.reject(new ApiClientError('UNAUTHENTICATED', 401, 'Sign in first'));
    return Promise.resolve(cookie);
  }) as typeof api);
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  cookie = null;
  serverDown = false;
});

/** One browser tab: its own query client and channel, as after a page load. */
function openTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetches = vi.fn(fetchMe); // useMe's own queryFn
  client.setQueryDefaults(ME_QUERY_KEY, { queryFn: fetches });
  const reload = vi.fn();
  stops.push(keepOneUserAcrossTabs(client, reload));
  return {
    client,
    reload,
    fetches,
    /** The page loads its user, as useMe does. */
    load: () => client.fetchQuery<Me | null>({ queryKey: ME_QUERY_KEY }),
    signIn: (me: Me) => {
      cookie = me;
      client.setQueryData(ME_QUERY_KEY, me);
    },
    signOut: () => {
      cookie = null;
      client.removeQueries({ predicate: (q) => q.queryHash !== hashKey(ME_QUERY_KEY) }); // as AppFrame's sign-out does
      client.setQueryData(ME_QUERY_KEY, null);
    },
  };
}

describe('keepOneUserAcrossTabs', () => {
  it('reloads the other tabs when another user signs in, and not the tab that signed in', async () => {
    cookie = ana;
    const first = openTab();
    const second = openTab();
    await first.load();
    await second.load();

    second.signIn(bor);
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    expect(second.reload).not.toHaveBeenCalled();
  });

  it('reloads the other tabs on sign-out', async () => {
    cookie = ana;
    const first = openTab();
    const second = openTab();
    await first.load();
    await second.load();

    second.signOut();
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    expect(second.reload).not.toHaveBeenCalled();
  });

  it('reloads the other tabs when a new tab loads with another user (Google or GitHub sign-in)', async () => {
    cookie = ana;
    const first = openTab();
    await first.load();

    cookie = bor; // the sign-in page reloads the whole tab, so the app starts with Bor
    await openTab().load();
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
  });

  it('leaves the other tabs alone when the same user loads a tab or changes the language', async () => {
    cookie = ana;
    const first = openTab();
    await first.load();
    const second = openTab();
    await second.load();
    second.client.setQueryData(ME_QUERY_KEY, { ...ana, locale: 'en' }); // as me.update does

    // Messages arrive in order, so once Bor's sign-in reloads the first tab, the others arrived.
    second.signIn(bor);
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    expect(second.reload).not.toHaveBeenCalled();
  });

  it("checks the server, not the sender: a tab that signed in after another's message stays", async () => {
    cookie = ana;
    const first = openTab();
    const second = openTab();
    await first.load(); // its message to the second tab is still on its way
    second.signIn(bor);

    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    await second.client.refetchQueries({ queryKey: ME_QUERY_KEY }); // the check the message started
    expect(second.client.getQueryData(ME_QUERY_KEY)).toEqual(bor);
    expect(second.reload).not.toHaveBeenCalled();
  });

  it("doesn't reload a tab that hasn't loaded its user yet", async () => {
    cookie = ana;
    const loading = openTab();
    const watching = openTab();
    await watching.load();

    openTab().signIn(bor);
    await vi.waitFor(() => expect(watching.reload).toHaveBeenCalledTimes(1));
    expect(loading.reload).not.toHaveBeenCalled();
  });

  it('reloads a tab that cannot check, so the reloaded page shows the error (G21)', async () => {
    cookie = ana;
    const first = openTab();
    await first.load();

    const second = openTab();
    serverDown = true;
    second.signIn(bor);
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    expect(first.client.getQueryData(ME_QUERY_KEY)).toEqual(ana); // the check never answered
    expect(second.reload).not.toHaveBeenCalled();
  });

  it('looks only at the user, and reloads only the user', async () => {
    cookie = ana;
    const first = openTab();
    await first.load();
    // Other queries' answers with an id aren't the user, and don't count as one.
    const exams = vi.fn(() => [{ id: bor.id }]);
    await first.client.fetchQuery({ queryKey: ['exams'], queryFn: exams });
    await first.client.fetchQuery({ queryKey: ['me', 'stats'], queryFn: () => bor });
    expect(first.reload).not.toHaveBeenCalled();

    openTab().signIn(bor);
    await vi.waitFor(() => expect(first.reload).toHaveBeenCalledTimes(1));
    expect(exams).toHaveBeenCalledTimes(1); // the check asked only for the user
  });

  it('stops listening and telling once cleaned up', async () => {
    cookie = ana;
    const closed = openTab();
    await closed.load();
    stops.shift()!();
    const watching = openTab();
    await watching.load();

    closed.client.setQueryData(ME_QUERY_KEY, null); // a closed tab tells nobody to check
    openTab().signIn(bor);
    await vi.waitFor(() => expect(watching.reload).toHaveBeenCalledTimes(1));
    expect(watching.fetches).toHaveBeenCalledTimes(2); // its load, then Bor's sign-in
    // ...and checks nothing itself: it still has the user it set, not the cookie's Bor.
    expect(closed.client.getQueryData(ME_QUERY_KEY)).toBeNull();
    expect(closed.reload).not.toHaveBeenCalled();
  });
});

describe('fetchMe', () => {
  it('answers null only for a 401, and throws every other error', async () => {
    cookie = null;
    await expect(fetchMe()).resolves.toBeNull();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'Server error'));
    await expect(fetchMe()).rejects.toThrow('Server error');
  });
});
