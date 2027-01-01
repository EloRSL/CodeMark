// @vitest-environment jsdom
import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';
import sl from '@/i18n/locales/sl.json';
import { ME_QUERY_KEY } from '@/lib/me';
import { App, queryClient } from './App';

const noNetwork = () => Promise.reject(new Error('no network'));

beforeEach(() => {
  queryClient.mount(); // as QueryClientProvider does: it listens for the browser going online
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // the caches log every failure
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/'); // createBrowserRouter reads the jsdom URL
  vi.unstubAllGlobals();
  queryClient.setQueryDefaults(ME_QUERY_KEY, {});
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
      retry: 1, // a retry too, since 'offlineFirst' would pause only the retries
      retryDelay: 0,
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

describe('App', () => {
  const offline = () => {
    onlineManager.setOnline(false);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    queryClient.setQueryDefaults(ME_QUERY_KEY, { retryDelay: 0 });
  };
  const networkError = [sl.common.networkError, en.common.networkError];
  const professor = {
    id: crypto.randomUUID(),
    email: 'rok@example.com',
    name: 'Prof. Rok Novak',
    role: 'professor',
    enrolmentNo: null,
    locale: 'sl',
    demo: true,
  };

  it("shows the network error instead of the sign-in page when the user doesn't load", async () => {
    offline();
    render(<App />);

    expect(networkError).toContain((await screen.findByRole('alert')).textContent);
    expect(window.location.pathname).toBe('/');
  });

  it('shows the network error on the sign-in page', async () => {
    window.history.replaceState(null, '', '/sign-in');
    offline();
    render(<App />);

    expect(networkError).toContain((await screen.findByRole('alert')).textContent);
  });

  it('says a page does not exist, keeps the URL and links home', async () => {
    window.history.replaceState(null, '', '/ni-strani');
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(sl.common.notFound.replace('{{path}}', '/ni-strani'));
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('heading', { level: 1 }).textContent).toBe(alert.textContent);
    expect(document.title).toBe(`${alert.textContent} · CodeMark`);
    expect(screen.getByRole('link', { name: sl.common.home }).getAttribute('href')).toBe('/');
    expect(window.location.pathname).toBe('/ni-strani');
  });

  it('keeps the header for a signed-in user on a page that does not exist', async () => {
    window.history.replaceState(null, '', '/ni-strani');
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json(professor)));
    render(<App />);
    expect(await screen.findByRole('button', { name: sl.common.signOut })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByRole('alert').textContent).toBe(
      sl.common.notFound.replace('{{path}}', '/ni-strani'),
    );
  });

  it('shows a page that crashes as an error, until the user goes to another page', async () => {
    // an answer without its list makes the exam list throw while it renders
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(Response.json(url === '/api/me' ? professor : {})),
    );
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(screen.getByText(/undefined/)).toBeTruthy(); // what went wrong, for a report
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('heading', { level: 1 }).textContent).toBe(sl.errors.INTERNAL);
    expect(document.title).toBe(`${sl.errors.INTERNAL} · CodeMark`);

    act(() => {
      window.history.pushState(null, '', '/ni-strani');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      sl.common.notFound.replace('{{path}}', '/ni-strani'),
    );
  });

  it('sends a signed-out user to the sign-in page, and back to their page afterwards', async () => {
    window.history.replaceState(null, '', '/exams/1/review?tab=2');
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'signed out' } },
          { status: 401 },
        ),
      ),
    );
    render(<App />);

    await vi.waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(window.location.search).toBe('?returnTo=%2Fexams%2F1%2Freview%3Ftab%3D2');
  });

  it('goes to the sign-in page after signing out, without the old page for the next user (#157)', async () => {
    window.history.replaceState(null, '', '/exams/1/review');
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        url.endsWith('/api/auth/logout')
          ? Response.json({ ok: true })
          : url.endsWith('/api/me')
            ? Response.json(professor)
            : Response.json({ items: [], nextCursor: null }),
      ),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: sl.common.signOut }));

    await vi.waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(window.location.search).toBe('');
  });

  it('keeps the page for the next sign-in when the session ends in another tab (#157)', async () => {
    window.history.replaceState(null, '', '/exams/1/review?tab=2');
    let signedIn = true;
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        !signedIn
          ? Response.json(
              { error: { code: 'UNAUTHENTICATED', message: 'signed out' } },
              { status: 401 },
            )
          : url.endsWith('/api/me')
            ? Response.json(professor)
            : Response.json({ items: [], nextCursor: null }),
      ),
    );
    render(<App />);
    await screen.findByRole('button', { name: sl.common.signOut });

    signedIn = false;
    const otherTab = new BroadcastChannel('codemark-me');
    otherTab.postMessage(null);
    otherTab.close();

    await vi.waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(window.location.search).toBe('?returnTo=%2Fexams%2F1%2Freview%3Ftab%3D2');
  });

  it("checks its user again when another tab's user changes (#122)", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(
        Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'signed out' } },
          { status: 401 },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const meGets = () => fetch.mock.calls.filter(([url]) => url.endsWith('/api/me')).length;
    render(<App />);
    await vi.waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(meGets()).toBe(1);

    const otherTab = new BroadcastChannel('codemark-me');
    otherTab.postMessage(null);
    otherTab.close();
    await vi.waitFor(() => expect(meGets()).toBe(2));
  });
});
