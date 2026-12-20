// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    const ana = screen.getByRole('button', {
      name: sl.accounts.signIn.demoAs.replace('{{name}}', 'Ana Novak'),
    });
    expect(ana.textContent).toBe(`Ana Novak${sl.accounts.signIn.demoRoles.student1}`);
    expect(
      screen.getAllByRole('button', { name: /^Prijava kot / }).map((row) => row.textContent),
    ).toHaveLength(4);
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
  });

  it('switches to English', () => {
    renderAt('/sign-in');
    fireEvent.click(screen.getByRole('button', { name: `EN ${sl.common.locales.en}` }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en.accounts.signIn.title);
    expect(
      screen
        .getByRole('button', { name: `EN ${en.common.locales.en}` })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });
});
