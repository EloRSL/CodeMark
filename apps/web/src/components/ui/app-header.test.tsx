// @vitest-environment jsdom
import type { Me } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import en from '@/i18n/locales/en.json';
import sl from '@/i18n/locales/sl.json';
import { ApiClientError, api } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { setLocale } from '@/i18n';
import { AppFrame, HeaderSlot, useSignOutGuard } from './app-header';

vi.mock('@/lib/api', { spy: true });

const replace = vi.fn();
const onSignedOut = vi.fn();

beforeEach(() => {
  vi.stubGlobal('location', { replace });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  setLocale('sl');
});

const professor: Me = {
  id: crypto.randomUUID(),
  email: 'rok@example.com',
  name: 'Prof. Rok Novak',
  role: 'professor',
  enrolmentNo: null,
  locale: 'sl',
  demo: true,
};
// Differs from `professor` in every field.
const student: Me = {
  id: crypto.randomUUID(),
  email: 'ana@example.com',
  name: 'Ana Horvat',
  role: 'student',
  enrolmentNo: '63210417',
  locale: 'en',
  demo: false,
};

function renderFrame(me: Me, children: React.ReactNode = <p>page</p>, client = new QueryClient()) {
  client.setQueryData(ME_QUERY_KEY, me); // LanguageSwitch reads the signed-in user
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AppFrame me={me} onSignedOut={onSignedOut}>
          {children}
        </AppFrame>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppFrame', () => {
  it("shows the professor's name and the page", () => {
    renderFrame(professor);

    expect(within(screen.getByRole('banner')).getByText('Prof. Rok Novak')).toBeTruthy();
    expect(screen.getByRole('main').textContent).toBe('page');
  });

  it("shows the student's name with the enrolment number, and only the name without one", () => {
    const { unmount } = renderFrame(student);
    expect(screen.getByText('Ana Horvat (63210417)')).toBeTruthy();
    unmount();

    renderFrame({ ...student, enrolmentNo: null });
    expect(screen.getByText('Ana Horvat')).toBeTruthy();
    expect(screen.queryByText(/\(/)).toBeNull();
  });

  it('takes the logo to the home page', () => {
    renderFrame(professor);

    const logo = within(screen.getByRole('banner')).getByRole('link', { name: 'CodeMark' });
    expect(logo.getAttribute('href')).toBe('/');
  });

  it('takes the focus to the page when opening another one left it nowhere', async () => {
    const client = new QueryClient();
    client.setQueryData(ME_QUERY_KEY, professor);
    const router = createMemoryRouter([
      {
        path: '*',
        element: (
          <QueryClientProvider client={client}>
            <AppFrame me={professor} onSignedOut={onSignedOut}>
              <p>page</p>
            </AppFrame>
          </QueryClientProvider>
        ),
      },
    ]);
    render(<RouterProvider router={router} />);
    expect(document.activeElement).toBe(document.body); // the first page starts at its top

    await act(() => router.navigate('/exams/1'));
    expect(document.activeElement).toBe(screen.getByRole('main'));

    // a link that is still there keeps it
    const logo = screen.getByRole('link', { name: 'CodeMark' });
    logo.focus();
    await act(() => router.navigate('/exams/2'));
    expect(document.activeElement).toBe(logo);
  });

  it('says each language of the switch in that language', () => {
    renderFrame(professor);
    const names = within(screen.getByRole('group', { name: sl.common.language }))
      .getAllByRole('button')
      .map((button) => [button.getAttribute('aria-label'), button.lang]);
    expect(names).toEqual([
      ['SL Slovenščina', 'sl'],
      ['EN English', 'en'],
    ]);
  });

  it('signs out once, and waits while it runs', async () => {
    vi.mocked(api).mockReturnValue(new Promise(() => undefined));
    renderFrame(professor);

    const button = screen.getByRole('button', { name: sl.common.signOut });
    fireEvent.click(button);
    await vi.waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(button);

    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('auth.logout', {});
  });

  it('after signing out, forgets the user and everything cached', async () => {
    vi.mocked(api).mockResolvedValue({} as never);
    const client = new QueryClient();
    client.setQueryData(ME_QUERY_KEY, professor);
    client.setQueryData(['exams'], ['old']);
    client.setQueryData([...ME_QUERY_KEY, 'stats'], ['old']); // a key that only starts like `me`
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AppFrame me={professor} onSignedOut={onSignedOut}>
            <p>page</p>
          </AppFrame>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));

    await vi.waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeNull());
    expect(client.getQueryData(['exams'])).toBeUndefined();
    expect(client.getQueryData([...ME_QUERY_KEY, 'stats'])).toBeUndefined();
    expect(onSignedOut).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sign-in');
  });

  it('shows why signing out failed, where the user sees it, and lets them try again (G21)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api).mockRejectedValue(new ApiClientError('INTERNAL', 500, 'boom'));
    const client = new QueryClient();
    renderFrame(professor, <p>page</p>, client);
    const button = screen.getByRole('button', { name: sl.common.signOut }) as HTMLButtonElement;

    fireEvent.click(button);

    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(client.getQueryData(ME_QUERY_KEY)).toEqual(professor);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    vi.mocked(api).mockResolvedValue({} as never);
    fireEvent.click(button);
    await vi.waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeNull());
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('signs out when the session has already expired, instead of failing on every click', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api).mockRejectedValue(new ApiClientError('UNAUTHENTICATED', 401, 'Sign in first'));
    const client = new QueryClient();
    client.setQueryData(['exams'], ['old']);
    renderFrame(professor, <p>page</p>, client);

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));

    await vi.waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeNull());
    expect(client.getQueryData(['exams'])).toBeUndefined();
    expect(onSignedOut).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/sign-in');
  });

  it('does not let a `me` request that was still running bring the user back', async () => {
    vi.mocked(api).mockResolvedValue({} as never);
    const client = new QueryClient();
    renderFrame(professor, <p>page</p>, client);
    let answer: (me: Me) => void = () => undefined;
    const running = client
      .fetchQuery({
        queryKey: ME_QUERY_KEY,
        queryFn: () => new Promise<Me>((resolve) => (answer = resolve)),
        staleTime: 0,
      })
      .catch(() => undefined); // cancelled by the sign-out

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));
    await vi.waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeNull());
    answer(professor);
    await running;

    expect(client.getQueryData(ME_QUERY_KEY)).toBeNull();
  });

  it('changes the language and saves it for the account (S5)', async () => {
    vi.mocked(api).mockResolvedValue({ ...professor, locale: 'en' } as never);
    renderFrame(professor);

    const pressed = () =>
      screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);
    expect(pressed()).toEqual(['SL']);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.common.locales.en) }));

    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith('me.update', { body: { locale: 'en' } }),
    );
    expect(await screen.findByRole('button', { name: en.common.signOut })).toBeTruthy();
    expect(pressed()).toEqual(['EN']);
  });

  it('shows why saving the language failed next to the switch, until the saved one is back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api).mockRejectedValue(new ApiClientError('INTERNAL', 500, 'boom'));
    renderFrame(professor);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.common.locales.en) }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(en.errors.INTERNAL); // the page has switched already
    expect(screen.getByRole('group', { name: en.common.language }).contains(alert)).toBe(true);

    // back to the language the account has: nothing to save, so nothing failed
    fireEvent.click(screen.getByRole('button', { name: new RegExp(sl.common.locales.sl) }));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('refuses to work outside AppFrame, where the title and buttons would be lost (G21)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // React reports the throw
    expect(() => render(<HeaderSlot title="Izpit 1" />)).toThrow(/AppFrame/);
  });

  it('puts only buttons in the header when a page has no back link or title', () => {
    renderFrame(professor, <HeaderSlot actions={<button>Objavi</button>} />);

    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Objavi' })).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('puts end buttons in the header before sign-out', () => {
    renderFrame(student, <HeaderSlot endActions={<button>Finish exam</button>} />);

    const buttons = within(screen.getByRole('banner')).getAllByRole('button');
    const finish = buttons.findIndex((button) => button.textContent === 'Finish exam');
    const signOut = buttons.indexOf(screen.getByRole('button', { name: sl.common.signOut }));
    expect(finish).toBeGreaterThan(-1);
    expect(finish).toBeLessThan(signOut);
  });

  it('shows what a page puts in the header slot: back link, title and buttons', () => {
    renderFrame(
      professor,
      <HeaderSlot back="/exams" title="Izpit 1" actions={<button>Objavi</button>} />,
    );

    const header = within(screen.getByRole('banner'));
    const back = header.getByRole('link', { name: sl.common.back });
    expect(back.getAttribute('href')).toBe('/exams');
    const title = header.getByRole('heading', { level: 1, name: 'Izpit 1' });
    // the title sits next to the back link, the buttons in their own place on the right
    expect(title.parentElement).toBe(back.parentElement);
    expect(title.parentElement!.contains(header.getByRole('button', { name: 'Objavi' }))).toBe(
      false,
    );
    expect(screen.getByRole('main').textContent).not.toContain('Izpit 1');
  });

  it('waits for the page before signing out, and stays when the page says no', async () => {
    vi.mocked(api).mockResolvedValue(undefined as never);
    let answer = false;
    const guard = vi.fn(async () => answer);
    function Page() {
      useSignOutGuard(guard);
      return null;
    }
    renderFrame(professor, <Page />);

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));
    await waitFor(() => expect(guard).toHaveBeenCalledTimes(1));
    expect(api).not.toHaveBeenCalled();

    answer = true;
    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('auth.logout', {}));
  });

  it('asks once while the guard is busy, and shows the error of a guard that throws (G21)', async () => {
    let finish: (value: boolean) => void = () => undefined;
    const guard = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    function Page() {
      useSignOutGuard(guard);
      return null;
    }
    renderFrame(professor, <Page />);
    const button = screen.getByRole('button', { name: sl.common.signOut });
    fireEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(button);
    expect(guard).toHaveBeenCalledTimes(1);
    finish(false);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));

    guard.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(api).not.toHaveBeenCalled();
  });

  it('refuses a sign-out guard outside AppFrame (G21)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Page() {
      useSignOutGuard(async () => true);
      return null;
    }
    expect(() => render(<Page />)).toThrow(/AppFrame/);
  });
});
