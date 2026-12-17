// @vitest-environment jsdom
import type { Me } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import en from '@/i18n/locales/en.json';
import sl from '@/i18n/locales/sl.json';
import { ApiClientError, api } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { setLocale } from '@/i18n';
import { AppFrame, HeaderSlot } from './app-header';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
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

function renderFrame(me: Me, children: React.ReactNode = <p>page</p>) {
  const client = new QueryClient();
  client.setQueryData(ME_QUERY_KEY, me); // LanguageSwitch reads the signed-in user
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AppFrame me={me}>{children}</AppFrame>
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
          <AppFrame me={professor}>
            <p>page</p>
          </AppFrame>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));

    await vi.waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeNull());
    expect(client.getQueryData(['exams'])).toBeUndefined();
    expect(client.getQueryData([...ME_QUERY_KEY, 'stats'])).toBeUndefined();
  });

  it('shows why signing out failed, where the user sees it (G21)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(api).mockRejectedValue(new ApiClientError('INTERNAL', 500, 'boom'));
    renderFrame(professor);

    fireEvent.click(screen.getByRole('button', { name: sl.common.signOut }));

    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
  });

  it('changes the language and saves it for the account (S5)', async () => {
    vi.mocked(api).mockResolvedValue({ ...professor, locale: 'en' } as never);
    renderFrame(professor);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.common.locales.en) }));

    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith('me.update', { body: { locale: 'en' } }),
    );
    expect(await screen.findByRole('button', { name: en.common.signOut })).toBeTruthy();
  });

  it('puts only buttons in the header when a page has no back link or title', () => {
    renderFrame(professor, <HeaderSlot actions={<button>Objavi</button>} />);

    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Objavi' })).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('shows what a page puts in the header slot: back link, title and buttons', () => {
    renderFrame(
      professor,
      <HeaderSlot
        back={{ to: '/', label: sl.common.back }}
        title="Izpit 1"
        actions={<button>Objavi</button>}
      />,
    );

    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('link', { name: sl.common.back }).getAttribute('href')).toBe('/');
    expect(header.getByText('Izpit 1')).toBeTruthy();
    expect(header.getByRole('button', { name: 'Objavi' })).toBeTruthy();
    expect(screen.getByRole('main').textContent).not.toContain('Izpit 1');
  });
});
