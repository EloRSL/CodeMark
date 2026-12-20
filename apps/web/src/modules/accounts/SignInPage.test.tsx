// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setLocale } from '@/i18n';
import en from '@/i18n/locales/en.json';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { SignInPage } from './SignInPage';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  setLocale('sl');
});

function renderAt(url: string) {
  const client = new QueryClient();
  client.setQueryData(ME_QUERY_KEY, null); // signed out, without asking the API
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <SignInPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

describe('SignInPage', () => {
  it.each([
    ['/sign-in?returnTo=%2Fexams%2F1%3Ftab%3D2', '%2Fexams%2F1%3Ftab%3D2'],
    ['/sign-in', '%2F'],
    ['/sign-in?returnTo=%2F%2Fevil.example', '%2F'], // safeReturnTo keeps it on our site
  ])('%s starts both sign-ins with returnTo=%s', (url, returnTo) => {
    renderAt(url);
    expect(href(sl.accounts.signIn.google)).toBe(`/api/auth/google/start?returnTo=${returnTo}`);
    expect(href(sl.accounts.signIn.github)).toBe(`/api/auth/github/start?returnTo=${returnTo}`);
  });

  it('links to the privacy page', () => {
    renderAt('/sign-in');
    expect(href(sl.accounts.signIn.privacy)).toBe('/privacy.html');
  });

  it("shows the callback's error", () => {
    renderAt('/sign-in?error=FORBIDDEN');
    expect(screen.getByRole('alert').textContent).toBe(sl.accounts.signIn.noVerifiedEmail);
  });

  it('lists each demo account with its role, and names the account on its button', () => {
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    renderAt('/sign-in');
    const { demoRoles } = sl.accounts.signIn;
    expect(
      screen
        .getAllByRole('button', { name: /^Prijava kot / })
        .map((row) => [row.getAttribute('aria-label'), row.textContent]),
    ).toEqual([
      ['Prijava kot Demo Professor', `Demo Professor${demoRoles.professor}`],
      ['Prijava kot Ana Novak', `Ana Novak${demoRoles.student1}`],
      ['Prijava kot Bor Kranjc', `Bor Kranjc${demoRoles.student2}`],
      ['Prijava kot Cvetka Zupan', `Cvetka Zupan${demoRoles.student3}`],
    ]);
  });

  it('shows why a demo sign-in failed under the accounts (G21)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    vi.mocked(api).mockRejectedValue(new ApiClientError('DEMO_DISABLED', 403, 'off'));
    renderAt('/sign-in');
    fireEvent.click(
      screen.getByRole('button', {
        name: sl.accounts.signIn.demoAs.replace('{{name}}', 'Demo Professor'),
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.DEMO_DISABLED);
    expect(api).toHaveBeenCalledWith('auth.demo', { body: { user: 'professor' } });
  });

  it('has no demo accounts outside demo mode', () => {
    vi.stubEnv('VITE_DEMO_MODE', 'false');
    renderAt('/sign-in');
    expect(screen.queryByRole('heading', { name: sl.accounts.signIn.demoHeading })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Prijava kot / })).toBeNull();
  });

  it('keeps the page to return to when the logo is clicked', () => {
    renderAt('/sign-in?returnTo=/exams/1?tab=2');
    fireEvent.click(screen.getByRole('link', { name: 'CodeMark' }));
    expect(href(sl.accounts.signIn.google)).toBe(
      '/api/auth/google/start?returnTo=%2Fexams%2F1%3Ftab%3D2',
    );
  });

  it('grows with the window from 1440 px up, and never shrinks below it', () => {
    const width = window.innerWidth;
    onTestFinished(() => void (window.innerWidth = width));
    window.innerWidth = 375;
    renderAt('/sign-in');
    const zoom = () => screen.getByRole('main').style.zoom;
    expect(zoom()).toBe('1');
    window.innerWidth = 2880;
    fireEvent(window, new Event('resize'));
    expect(zoom()).toBe('2');
  });

  it('switches to English, without saving it for anyone', async () => {
    renderAt('/sign-in');
    fireEvent.click(screen.getByRole('button', { name: `EN ${sl.common.locales.en}` }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en.accounts.signIn.title);
    expect(
      screen
        .getByRole('button', { name: `EN ${en.common.locales.en}` })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    const languages = within(screen.getByRole('group', { name: en.common.language }));
    expect(languages.getAllByRole('button').map((button) => button.textContent)).toEqual([
      `${en.common.locales.sl}SL`,
      `${en.common.locales.en}EN`,
    ]);
    await act(() => new Promise((resolve) => setTimeout(resolve))); // a save would have been sent by now
    expect(api).not.toHaveBeenCalled();
  });
});
