import { ApiErrorBody, LIMITS, Me, type OAuthProvider } from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { createDb } from '../../db/client';
import { oauthAccounts, users } from '../../db/schema';
import { clock } from '../../platform/clock';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-03T10:00:00.000Z');

afterEach(() => {
  vi.restoreAllMocks();
  clock.set(null);
});

const base64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

type Answers = {
  google?: Record<string, unknown>; // the ID token's claims
  user?: unknown; // GitHub GET /user
  emails?: unknown; // GitHub GET /user/emails
  tokenStatus?: number; // the token endpoint's status, 200 when unset
  userStatus?: number; // GitHub GET /user's status, 200 when unset
};

/** Answers the token and API requests as Google and GitHub would. */
function fakeProviders(answers: Answers) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input); // leaves the body unread
    const status = answers.tokenStatus ?? 200;
    if (url === 'https://oauth2.googleapis.com/token') {
      const idToken = `${base64url({ alg: 'RS256' })}.${base64url(answers.google)}.c2ln`;
      return Response.json(
        { access_token: 'g', token_type: 'Bearer', id_token: idToken },
        { status },
      );
    }
    if (url === 'https://github.com/login/oauth/access_token') {
      return Response.json({ access_token: 'gh', token_type: 'bearer' }, { status });
    }
    if (url === 'https://api.github.com/user') {
      return Response.json(answers.user, { status: answers.userStatus ?? 200 });
    }
    if (url === 'https://api.github.com/user/emails') return Response.json(answers.emails);
    throw new Error(`The test has no answer for ${url}`);
  });
}

const start = (provider: string, returnTo = '/', workerEnv: Env = env) =>
  app.request(
    `/api/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`,
    {},
    workerEnv,
  );

/** The cookie's name, value (decoded) and attributes, in any order. */
function parseCookie(header: string) {
  const [pair = '', ...attributes] = header.split('; ');
  const [name = '', value = ''] = pair.split('=');
  return { name, value: decodeURIComponent(value), attributes: attributes.sort() };
}

/**
 * auth.start, then the callback the provider sends back. `change` edits that callback; `{state}`
 * in its query becomes the state auth.start sent.
 */
async function signIn(
  provider: OAuthProvider,
  change: {
    workerEnv?: Env;
    returnTo?: string;
    query?: string;
    cookie?: string;
    ray?: string;
  } = {},
) {
  const started = await start(provider, change.returnTo);
  const state = new URL(started.headers.get('Location')!).searchParams.get('state')!;
  const cookie = change.cookie ?? started.headers.get('Set-Cookie')!.split(';')[0]!;
  const query = (change.query ?? 'code=the-code&state={state}').replace('{state}', state);
  const headers: Record<string, string> = { Cookie: cookie };
  if (change.ray) headers['cf-ray'] = change.ray;
  const res = await app.request(
    `/api/auth/${provider}/callback?${query}`,
    { headers },
    change.workerEnv ?? env,
  );
  const cookies = res.headers.getSetCookie().map(parseCookie);
  const session = cookies.find((c) => c.name === '__Host-session');
  return { res, location: res.headers.get('Location'), cookies, session };
}

async function me(session: { value: string } | undefined): Promise<Me> {
  const res = await app.request(
    '/api/me',
    { headers: { Cookie: `__Host-session=${session?.value}` } },
    env,
  );
  return Me.parse(await res.json());
}

const newEmail = () => `${crypto.randomUUID().slice(0, 8)}@example.com`;
const googleClaims = (email: string, more: Record<string, unknown> = {}) => ({
  sub: crypto.randomUUID(),
  email,
  email_verified: true,
  name: 'Ana Novak',
  ...more,
});
const githubAnswers = (email: string, user: Record<string, unknown> = {}) => ({
  user: { id: Math.floor(Math.random() * 1e9), login: 'ana-n', name: 'Ana Novak', ...user },
  emails: [
    { email: 'old@example.com', primary: false, verified: true },
    { email, primary: true, verified: true },
  ],
});

describe('auth.start', () => {
  it('sends Google sign-in with PKCE and the SEC-5 cookie for 10 minutes', async () => {
    const res = await start('google', '/exams/1');
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get('Location')!);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(`${env.APP_ORIGIN}/api/auth/google/callback`);

    const cookie = parseCookie(res.headers.get('Set-Cookie')!);
    expect(cookie.name).toBe('__Host-oauth');
    expect(cookie.attributes).toEqual(
      ['HttpOnly', 'Max-Age=600', 'Path=/', 'SameSite=Lax', 'Secure'].sort(),
    );
    const saved = JSON.parse(cookie.value);
    expect(saved).toEqual({
      state: url.searchParams.get('state'),
      codeVerifier: expect.any(String),
      returnTo: '/exams/1',
    });
  });

  it('sends GitHub sign-in without a verifier, and an unsafe returnTo becomes /', async () => {
    const res = await start('github', '//evil.example');
    const url = new URL(res.headers.get('Location')!);
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('scope')).toBe('read:user user:email');
    const saved = JSON.parse(parseCookie(res.headers.get('Set-Cookie')!).value);
    expect(saved).toMatchObject({ codeVerifier: null, returnTo: '/' });
  });

  it('answers 404 for an unknown provider', async () => {
    const res = await start('facebook');
    expect(res.status).toBe(404);
    expect(ApiErrorBody.parse(await res.json()).error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'No sign-in with facebook',
    });
  });

  it('fails loudly when a secret is not set, and logs which one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await start('github', '/', { ...env, GITHUB_CLIENT_SECRET: '' });
    expect(res.status).toBe(500);
    expect(ApiErrorBody.parse(await res.json()).error.code).toBe('INTERNAL');
    expect(log).toHaveBeenCalledWith(
      'GET /api/auth/github/start failed',
      expect.objectContaining({
        message: 'GITHUB_CLIENT_SECRET is not set (architecture.md section 5)',
      }),
    );
  });
});

describe('auth.callback', () => {
  it('does not sign in a user when the token arrives after the timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const email = newEmail();
      const claims = googleClaims(email);
      const fetch = fakeProviders({ google: claims });
      const original = fetch.getMockImplementation()!;

      let reached!: () => void;
      const waiting = new Promise<void>((resolve) => {
        reached = resolve;
      });

      let release!: () => void;
      const delayed = new Promise<void>((resolve) => {
        release = resolve;
      });

      fetch.mockImplementation(async (input, init) => {
        reached();
        await delayed;
        return original(input, init);
      });

      vi.spyOn(console, 'error').mockImplementation(() => {});

      const pending = signIn('google');

      await waiting;
      await vi.advanceTimersByTimeAsync(LIMITS.requestMs);

      const { location, session } = await pending;

      expect(location).toBe('/sign-in?error=INTERNAL');
      expect(session).toBeUndefined();

      // The provider finally answers, but sign-in has already failed.
      release();
      await vi.advanceTimersByTimeAsync(0);

      expect(await db.select().from(users).where(eq(users.email, email)).get()).toBeUndefined();

      expect(
        await db
          .select()
          .from(oauthAccounts)
          .where(eq(oauthAccounts.providerUserId, claims.sub))
          .get(),
      ).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the timeout when an OAuth secret is missing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { location, session } = await signIn('google', {
        workerEnv: { ...env, GOOGLE_CLIENT_SECRET: '' },
      });

      expect(location).toBe('/sign-in?error=INTERNAL');
      expect(session).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
      expect(log).toHaveBeenCalledWith(
        'GET /api/auth/google/callback failed',
        expect.objectContaining({
          message: 'GOOGLE_CLIENT_SECRET is not set (architecture.md section 5)',
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it.each<[OAuthProvider, string]>([
    ['google', 'https://oauth2.googleapis.com/token'],
    ['github', 'https://github.com/login/oauth/access_token'],
    ['github', 'https://api.github.com/user'],
    ['github', 'https://api.github.com/user/emails'],
  ])('times out when %s never answers at %s', async (provider, hangUrl) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const fetch = fakeProviders({
        google: googleClaims(newEmail()),
        ...githubAnswers(newEmail()),
      });

      const original = fetch.getMockImplementation()!;
      let requestSignal: AbortSignal | null | undefined;
      let reached!: () => void;
      const waiting = new Promise<void>((resolve) => {
        reached = resolve;
      });

      fetch.mockImplementation(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);

        if (url !== hangUrl) return original(input, init);

        const signal = input instanceof Request ? input.signal : init?.signal;
        requestSignal = signal;

        return new Promise<Response>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });

          reached();
        });
      });

      const log = vi.spyOn(console, 'error').mockImplementation(() => {});

      const pending = signIn(provider);

      await waiting;
      await vi.advanceTimersByTimeAsync(LIMITS.requestMs);

      const { location, session, cookies } = await pending;

      expect(location).toBe('/sign-in?error=INTERNAL');
      expect(session).toBeUndefined();
      if (hangUrl.startsWith('https://api.github.com/')) {
        expect(requestSignal?.aborted).toBe(true);
      }
      expect(cookies.find((c) => c.name === '__Host-oauth')?.attributes).toContain('Max-Age=0');
      expect(log).toHaveBeenCalledWith(
        `GET /api/auth/${provider}/callback failed`,
        expect.any(Error),
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it('creates a Google user as a student and returns to returnTo signed in', async () => {
    clock.set(T0);
    const email = newEmail();
    const claims = googleClaims(email.toUpperCase());
    const fetch = fakeProviders({ google: claims });
    const { location, cookies, session } = await signIn('google', { returnTo: '/exams/1' });

    expect(location).toBe('/exams/1');
    const oauthCookie = cookies.find((c) => c.name === '__Host-oauth');
    expect(oauthCookie?.attributes).toContain('Max-Age=0');
    expect(oauthCookie?.value).toBe('');
    const body = await (fetch.mock.calls[0]![0] as Request).formData();
    expect(body.get('code')).toBe('the-code');
    expect(body.get('code_verifier')).toEqual(expect.any(String));

    const user = await me(session);
    expect(user).toEqual({
      id: expect.any(String),
      email, // lowercase
      name: 'Ana Novak',
      role: 'student',
      enrolmentNo: null,
      locale: 'sl',
      demo: false,
    });
    const link = await db
      .select()
      .from(oauthAccounts)
      .where(and(eq(oauthAccounts.provider, 'google'), eq(oauthAccounts.userId, user.id)))
      .get();
    expect(link).toEqual({
      provider: 'google',
      providerUserId: claims.sub,
      userId: user.id,
      createdAt: T0,
    });
  });

  it('links GitHub to the user with the primary email and keeps their name', async () => {
    const email = newEmail();
    const id = crypto.randomUUID();
    await db
      .insert(users)
      .values({ id, email, name: 'Old', role: 'student', locale: 'en', createdAt: T0 });
    const fetch = fakeProviders(githubAnswers(email));

    const { location, session } = await signIn('github');
    expect(location).toBe('/');
    expect(await me(session)).toMatchObject({ id, email, name: 'Old', locale: 'en' });
    const userCall = fetch.mock.calls.find(([url]) => url === 'https://api.github.com/user');
    expect(userCall?.[1]?.headers).toEqual({
      Authorization: 'Bearer gh',
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CodeMark',
    });
  });

  const blankGoogleName = newEmail();
  it.each<[string, OAuthProvider, Answers, string]>([
    [
      'trims a Google name',
      'google',
      { google: googleClaims(newEmail(), { name: ' Ana Novak  ' }) },
      'Ana Novak',
    ],
    [
      'names a user by the email when the Google name is blank',
      'google',
      { google: googleClaims(blankGoogleName, { name: '   ' }) },
      blankGoogleName,
    ],
    [
      'trims a GitHub name',
      'github',
      githubAnswers(newEmail(), { name: ' Ana Novak  ' }),
      'Ana Novak',
    ],
    [
      'names a user by the login when the GitHub name is blank',
      'github',
      githubAnswers(newEmail(), { name: '   ' }),
      'ana-n',
    ],
  ])('%s', async (_, provider, answers, name) => {
    fakeProviders(answers);
    expect((await me((await signIn(provider)).session)).name).toBe(name);
  });

  it('finds a linked user by provider id even after the email changes', async () => {
    const answers = githubAnswers(newEmail());
    fakeProviders(answers);
    const first = await me((await signIn('github')).session);

    vi.restoreAllMocks();
    fakeProviders({ ...answers, emails: [{ email: newEmail(), primary: true, verified: true }] });
    expect((await me((await signIn('github')).session)).id).toBe(first.id);
  });

  it('a later sign-in with the same account keeps the first name', async () => {
    const claims = googleClaims(newEmail());
    fakeProviders({ google: claims });
    const first = await me((await signIn('google')).session);

    vi.restoreAllMocks();
    fakeProviders({ google: { ...claims, name: 'Ana N.' } });
    expect(await me((await signIn('google')).session)).toMatchObject({
      id: first.id,
      name: 'Ana Novak',
    });
  });

  it('PROFESSOR_EMAILS promotes a listed email and demotes it at the next sign-in', async () => {
    const email = newEmail();
    const claims = googleClaims(email);
    fakeProviders({ google: claims });
    const listed = { ...env, PROFESSOR_EMAILS: ` other@example.com, ${email.toUpperCase()} ` };

    expect((await me((await signIn('google', { workerEnv: listed })).session)).role).toBe(
      'professor',
    );
    expect((await me((await signIn('google')).session)).role).toBe('student');
  });

  it.each([
    ['the state does not match', { query: 'code=the-code&state=wrong' }],
    ['the state is missing', { query: 'code=the-code' }],
    [
      'the provider sent no code (the user cancelled)',
      { query: 'error=access_denied&state={state}' },
    ],
    ['the cookie is missing or expired', { cookie: 'other=1' }],
    ['the cookie is not JSON', { cookie: '__Host-oauth=not-json' }],
    ['the cookie is not ours', { cookie: '__Host-oauth=%7B%7D' }],
    [
      'the Google cookie has no code verifier (PKCE)',
      {
        query: 'code=the-code&state=s1',
        cookie: `__Host-oauth=${encodeURIComponent(JSON.stringify({ state: 's1', codeVerifier: null, returnTo: '/' }))}`,
      },
    ],
  ])('answers BAD_REQUEST when %s', async (_, change) => {
    const fetch = fakeProviders({});
    const { location, cookies, session } = await signIn('google', change);
    expect(location).toBe('/sign-in?error=BAD_REQUEST');
    expect(cookies.find((c) => c.name === '__Host-oauth')?.attributes).toContain('Max-Age=0');
    expect(session).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each<[string, OAuthProvider, Answers]>([
    [
      'Google email is not verified',
      'google',
      { google: googleClaims(newEmail(), { email_verified: false }) },
    ],
    [
      'GitHub has no primary verified email',
      'github',
      {
        ...githubAnswers('x@example.com'),
        emails: [{ email: 'x@example.com', primary: true, verified: false }],
      },
    ],
    [
      'GitHub primary verified email has no address',
      'github',
      { ...githubAnswers('x@example.com'), emails: [{ primary: true, verified: true }] },
    ],
  ])('answers FORBIDDEN when the %s', async (_, provider, answers) => {
    fakeProviders(answers);
    const { location, session } = await signIn(provider);
    expect(location).toBe('/sign-in?error=FORBIDDEN');
    expect(session).toBeUndefined();
  });

  it('answers INTERNAL and logs the cause with the Ray ID when the provider fails', async () => {
    fakeProviders({ tokenStatus: 503 });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { location, session } = await signIn('github', { ray: '8f2a1c3d4e5b6a7c-LJU' });
    expect(location).toBe('/sign-in?error=INTERNAL');
    expect(session).toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      'GET /api/auth/github/callback failed (Ray ID 8f2a1c3d4e5b6a7c-LJU)',
      expect.any(Error),
    );
  });

  it.each<[string, OAuthProvider, Answers, string]>([
    [
      "Google's ID token has no sub",
      'google',
      { google: googleClaims(newEmail(), { sub: undefined }) },
      "Google's ID token has no sub",
    ],
    [
      "GitHub's user ID is not a number",
      'github',
      githubAnswers(newEmail(), { id: '42' }),
      'GitHub /user has no id or login',
    ],
    [
      'GitHub /user/emails is not a list',
      'github',
      { ...githubAnswers(newEmail()), emails: { message: 'Not Found' } },
      'GitHub /user/emails is not a list',
    ],
    [
      'GitHub /user refuses the token',
      'github',
      { user: { message: 'Bad credentials' }, userStatus: 401 },
      'GitHub /user answered 401: {"message":"Bad credentials"}',
    ],
  ])('answers INTERNAL and logs why when %s', async (_, provider, answers, message) => {
    fakeProviders(answers);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { location, session } = await signIn(provider);
    expect(location).toBe('/sign-in?error=INTERNAL');
    expect(session).toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      `GET /api/auth/${provider}/callback failed`,
      expect.objectContaining({ message }),
    );
  });

  it('answers NOT_FOUND for an unknown provider', async () => {
    const res = await app.request('/api/auth/facebook/callback?code=c&state=s', {}, env);
    expect(res.headers.get('Location')).toBe('/sign-in?error=NOT_FOUND');
  });
});
