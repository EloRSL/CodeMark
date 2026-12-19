import { LIMITS, OAuthProvider, safeReturnTo, type UserRole } from '@codemark/contracts';
import { decodeIdToken, generateCodeVerifier, generateState, GitHub, Google } from 'arctic';
import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { BatchItem } from '../../db/client';
import type { AppEnv } from '../../http/context';
import { ApiError } from '../../http/errors';
import { oauthAccounts, users } from './schema';
import { cookieFlags, createSession } from './service';

// SEC-5: the session cookie's flags, for 10 minutes.
const OAUTH_COOKIE = '__Host-oauth';
const OAUTH_COOKIE_SECONDS = 600;

type OAuthCookie = { state: string; codeVerifier: string | null; returnTo: string };
type Profile = { providerUserId: string; email: string; name: string };
type Secret =
  'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'GITHUB_CLIENT_ID' | 'GITHUB_CLIENT_SECRET';

/** api.md #1: the cookie, then a 302 to the provider's sign-in page. */
export function startSignIn(
  c: Context<AppEnv>,
  provider: string | undefined,
  returnTo: string,
): Response {
  const parsed = OAuthProvider.safeParse(provider);
  if (!parsed.success) throw new ApiError('NOT_FOUND', `No sign-in with ${provider}`);
  const state = generateState();
  let codeVerifier: string | null = null;
  let url: URL;
  if (parsed.data === 'google') {
    codeVerifier = generateCodeVerifier();
    url = google(c).createAuthorizationURL(state, codeVerifier, ['openid', 'email', 'profile']);
  } else {
    url = github(c).createAuthorizationURL(state, ['read:user', 'user:email']);
  }
  const cookie: OAuthCookie = { state, codeVerifier, returnTo };
  setCookie(c, OAUTH_COOKIE, JSON.stringify(cookie), {
    ...cookieFlags,
    maxAge: OAUTH_COOKIE_SECONDS,
  });
  return c.redirect(url.toString(), 302);
}

/** api.md #2: a 302 to returnTo with a session, or to /sign-in?error=<code> on any failure. */
export async function finishSignIn(
  c: Context<AppEnv>,
  provider: string | undefined,
): Promise<Response> {
  const cookie = getCookie(c, OAUTH_COOKIE);
  setCookie(c, OAUTH_COOKIE, '', { ...cookieFlags, maxAge: 0 }); // rule 1, whatever happens next
  try {
    const parsed = OAuthProvider.safeParse(provider);
    // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
    if (!parsed.success) throw new ApiError('NOT_FOUND', `No sign-in with ${provider}`);
    const saved = readCookie(cookie);
    const { state, code } = c.req.query();
    if (!state || state !== saved.state) {
      // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
      throw new ApiError('BAD_REQUEST', 'The sign-in state is missing or does not match');
    }
    // The provider sends no code when the user cancels on its page.
    // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
    if (!code) throw new ApiError('BAD_REQUEST', 'The provider sent no code');
    const profile =
      parsed.data === 'google'
        ? await googleProfile(c, code, saved.codeVerifier)
        : await githubProfile(c, code);
    await createSession(c, await signInUser(c, parsed.data, profile));
    return c.redirect(safeReturnTo(saved.returnTo), 302);
  } catch (error) {
    if (error instanceof ApiError) return c.redirect(`/sign-in?error=${error.code}`, 302);
    // G21: the page only says INTERNAL, so the cause goes to the log, as in onError.
    const ray = c.req.header('cf-ray');
    console.error(`${c.req.method} ${c.req.path} failed${ray ? ` (Ray ID ${ray})` : ''}`, error);
    return c.redirect('/sign-in?error=INTERNAL', 302);
  }
}

function readCookie(value: string | undefined): OAuthCookie {
  // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
  if (!value) throw new ApiError('BAD_REQUEST', 'The sign-in cookie is missing or expired');
  let cookie: unknown;
  try {
    // Stryker disable BlockStatement: an empty catch fails below as "not valid", the same BAD_REQUEST
    cookie = JSON.parse(value);
  } catch {
    // Stryker disable next-line StringLiteral,CallExpression: without it, it fails below as "not valid"; only the code is shown
    throw new ApiError('BAD_REQUEST', 'The sign-in cookie is not JSON');
  }
  // Stryker restore BlockStatement
  const { state, codeVerifier, returnTo } = (cookie ?? {}) as Record<string, unknown>;
  if (
    typeof state !== 'string' ||
    (codeVerifier !== null && typeof codeVerifier !== 'string') ||
    typeof returnTo !== 'string'
  ) {
    // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
    throw new ApiError('BAD_REQUEST', 'The sign-in cookie is not valid');
  }
  return { state, codeVerifier, returnTo };
}

async function withRequestTimeout<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('OAuth provider request timed out');
      reject(error);
      controller.abort(error);
    }, LIMITS.requestMs);
  });

  try {
    return await Promise.race([request(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Rules 2 to 4 for Google: the verified email from the ID token. */
async function googleProfile(
  c: Context<AppEnv>,
  code: string,
  codeVerifier: string | null,
): Promise<Profile> {
  // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
  if (!codeVerifier) throw new ApiError('BAD_REQUEST', 'The sign-in cookie has no code verifier');
  const tokens = await withRequestTimeout(() =>
    google(c).validateAuthorizationCode(code, codeVerifier),
  );
  // The token came straight from Google over TLS, so its signature needs no check (OIDC 3.1.3.7).
  const claims = decodeIdToken(tokens.idToken()) as Record<string, unknown>;
  if (typeof claims.sub !== 'string') throw new Error("Google's ID token has no sub");
  if (claims.email_verified !== true || typeof claims.email !== 'string') {
    // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
    throw new ApiError('FORBIDDEN', 'Google sent no verified email');
  }
  const email = claims.email.toLowerCase();
  const name = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : email;
  return { providerUserId: claims.sub, email, name };
}

/** Rules 2 to 4 for GitHub: the primary verified email from /user/emails. */
async function githubProfile(c: Context<AppEnv>, code: string): Promise<Profile> {
  const token = (
    await withRequestTimeout(() => github(c).validateAuthorizationCode(code))
  ).accessToken();
  const user = (await githubGet(token, '/user')) as Record<string, unknown>;
  if (typeof user.id !== 'number' || typeof user.login !== 'string') {
    throw new Error('GitHub /user has no id or login');
  }
  const emails = await githubGet(token, '/user/emails');
  if (!Array.isArray(emails)) throw new Error('GitHub /user/emails is not a list');
  const primary = (emails as Record<string, unknown>[]).find(
    (e) => e.primary === true && e.verified === true && typeof e.email === 'string',
  );
  // Stryker disable next-line StringLiteral: finishSignIn's redirect shows only the error code
  if (!primary) throw new ApiError('FORBIDDEN', 'GitHub sent no primary verified email');
  const name = typeof user.name === 'string' && user.name.trim() ? user.name.trim() : user.login;
  return { providerUserId: String(user.id), email: (primary.email as string).toLowerCase(), name };
}

async function githubGet(token: string, path: string): Promise<unknown> {
  return withRequestTimeout(async (signal) => {
    const res = await fetch(`https://api.github.com${path}`, {
      signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        // GitHub's API refuses requests without one.
        'User-Agent': 'CodeMark',
      },
    });
    if (!res.ok) throw new Error(`GitHub ${path} answered ${res.status}: ${await res.text()}`);
    return res.json();
  });
}

/** Rules 3 and 4: find or create the user, then set the role. The name is set only on creation. */
async function signInUser(
  c: Context<AppEnv>,
  provider: OAuthProvider,
  profile: Profile,
): Promise<string> {
  const db = c.get('db');
  const now = c.get('now');
  const role: UserRole = professorEmails(c.env.PROFESSOR_EMAILS).has(profile.email)
    ? 'professor'
    : 'student';
  const linked = await db
    .select({ userId: oauthAccounts.userId })
    .from(oauthAccounts)
    .where(
      and(
        eq(oauthAccounts.provider, provider),
        eq(oauthAccounts.providerUserId, profile.providerUserId),
      ),
    )
    .get();
  const userId =
    linked?.userId ??
    (await db.select({ id: users.id }).from(users).where(eq(users.email, profile.email)).get())?.id;

  const link = (id: string) =>
    db
      .insert(oauthAccounts)
      .values({ provider, providerUserId: profile.providerUserId, userId: id, createdAt: now });
  if (!userId) {
    const id = crypto.randomUUID();
    const { email, name } = profile;
    await db.batch([
      db.insert(users).values({ id, email, name, role, locale: 'sl', demo: false, createdAt: now }),
      link(id),
    ]);
    return id;
  }
  const update = db.update(users).set({ role }).where(eq(users.id, userId));
  const writes: [BatchItem, ...BatchItem[]] = linked ? [update] : [link(userId), update];
  await db.batch(writes);
  return userId;
}

/** architecture.md section 5: comma-separated, compared lowercase and trimmed. */
function professorEmails(list: string): Set<string> {
  return new Set(
    // Stryker disable next-line MethodExpression: an empty entry matches only an empty email, which no provider sends as verified
    list
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

const callbackUrl = (c: Context<AppEnv>, provider: OAuthProvider) =>
  `${c.env.APP_ORIGIN}/api/auth/${provider}/callback`;

function secret(c: Context<AppEnv>, name: Secret): string {
  const value = c.env[name];
  if (!value) throw new Error(`${name} is not set (architecture.md section 5)`);
  return value;
}

function google(c: Context<AppEnv>): Google {
  return new Google(
    secret(c, 'GOOGLE_CLIENT_ID'),
    secret(c, 'GOOGLE_CLIENT_SECRET'),
    callbackUrl(c, 'google'),
  );
}

function github(c: Context<AppEnv>): GitHub {
  return new GitHub(
    secret(c, 'GITHUB_CLIENT_ID'),
    secret(c, 'GITHUB_CLIENT_SECRET'),
    callbackUrl(c, 'github'),
  );
}
