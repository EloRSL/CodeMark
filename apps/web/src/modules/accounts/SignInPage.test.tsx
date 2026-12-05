// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { ME_QUERY_KEY } from '@/lib/me';
import { SignInPage } from './SignInPage';

afterEach(cleanup);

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
});
