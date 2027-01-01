import { ErrorCode, OAuthProvider, safeReturnTo, type DemoUser } from '@codemark/contracts';
import { DEMO_USERS } from '@codemark/core';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/csr/GithubLogo';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Logo } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';
import { ME_QUERY_KEY, useMe } from '@/lib/me';
import { usePageTitle } from '@/lib/pageTitle';
import { LanguageSwitch } from './LanguageSwitch';
import { SignInDemo } from './SignInDemo';

/** auth.callback's ?error= (api.md #2), with clearer texts for the two a user can cause. */
function callbackErrorKey(code: ErrorCode) {
  if (code === 'BAD_REQUEST') return 'accounts.signIn.expired';
  if (code === 'FORBIDDEN') return 'accounts.signIn.noVerifiedEmail';
  return `errors.${code}` as const;
}

/** Frame A1 is 1440 x 680; the page grows with the window up to a third, so the browser's own zoom still works on big screens (#177). */
const MAX_ZOOM = 1.33;
export function pageZoom(width: number, height: number) {
  return Math.min(MAX_ZOOM, Math.max(1, Math.min(width / 1440, height / 680)));
}

/** Google's mark in its own colours, as its rules for sign-in buttons ask; Phosphor has only an outline. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

const MARK = {
  google: <GoogleMark />,
  github: <GithubLogoIcon weight="fill" aria-hidden="true" />,
} satisfies Record<OAuthProvider, ReactNode>;

/**
 * The sign-in page (Figma A1): Google and GitHub, the demo accounts while VITE_DEMO_MODE is
 * "true", and from 1024 px the demo of an exam on the right.
 */
export function SignInPage() {
  const { t } = useTranslation();
  usePageTitle(t('accounts.signIn.title'));
  const { me, isLoading, error } = useMe();
  const [params] = useSearchParams();
  const callbackError = ErrorCode.safeParse(params.get('error'));
  const returnTo = safeReturnTo(params.get('returnTo') ?? undefined);
  const queryClient = useQueryClient();
  // From 1440 x 680 px up the whole page grows with the window, so it looks like frame A1 on any screen.
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const update = () => setZoom(pageZoom(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const signIn = useMutation({
    mutationFn: (user: DemoUser) => api('auth.demo', { body: { user } }),
    onSuccess: (signedIn) => queryClient.setQueryData(ME_QUERY_KEY, signedIn),
  });

  if (isLoading) return null;
  if (me) return <Navigate to={returnTo} replace />;
  // Without LanguageSwitch: its own useMe() would refetch the failed query on mount, in a loop.
  if (error)
    return (
      <div className="p-6">
        <Alert>{t(errorKey(error))}</Alert>
      </div>
    );

  return (
    <main className="flex flex-1" style={{ zoom }}>
      <div className="flex w-full flex-col justify-between gap-10 bg-card px-6 pt-10 pb-8 sm:px-[120px] lg:w-[clamp(440px,44.44vw,640px)] lg:shrink-0 lg:px-[clamp(48px,calc(17.3vw_-_129px),120px)]">
        <div className="flex w-full max-w-[400px] items-center justify-between gap-4 max-lg:mx-auto">
          {/* Not to "/": that would forget the page the user came for. */}
          <Logo to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`} />
          <LanguageSwitch segmented />
        </div>
        <div className="flex w-full max-w-[400px] flex-col gap-3 max-lg:mx-auto">
          <h1 className="text-[28px] leading-tight font-bold">{t('accounts.signIn.title')}</h1>
          {callbackError.success && <Alert>{t(callbackErrorKey(callbackError.data))}</Alert>}
          {/* Full page loads: auth.start answers with a redirect to the provider. */}
          {OAuthProvider.options.map((provider) => (
            <Button key={provider} asChild variant="outline" className="h-[46px] w-full">
              <a href={`/api/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`}>
                {MARK[provider]}
                {t(`accounts.signIn.${provider}`)}
              </a>
            </Button>
          ))}
          {import.meta.env.VITE_DEMO_MODE === 'true' && (
            <section aria-labelledby="demo-accounts" className="flex flex-col gap-3 pt-3">
              <h2
                id="demo-accounts"
                className="text-sm leading-[1.2] font-semibold text-muted-foreground"
              >
                {t('accounts.signIn.demoHeading')}
              </h2>
              <ul className="divide-y overflow-hidden rounded-[10px] border">
                {(Object.keys(DEMO_USERS) as DemoUser[]).map((key) => (
                  <li key={key}>
                    <button
                      type="button"
                      aria-label={t('accounts.signIn.demoAs', { name: DEMO_USERS[key].name })}
                      className="flex w-full items-center gap-2 px-3.5 py-[11px] text-left outline-none hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:text-disabled-foreground max-sm:min-h-11"
                      disabled={signIn.isPending}
                      onClick={() => signIn.mutate(key)}
                    >
                      <span className="text-sm leading-[17px] font-semibold">
                        {DEMO_USERS[key].name}
                      </span>
                      <span className="flex-1 text-xs text-muted-foreground">
                        {t(`accounts.signIn.demoRoles.${key}`)}
                      </span>
                      <CaretRightIcon
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {signIn.isError && <Alert>{t(errorKey(signIn.error))}</Alert>}
        </div>
        {/* A page of its own (apps/web/privacy.html), not a route. Google needs it before anyone can sign in. */}
        <a
          href="/privacy.html"
          className="w-fit rounded-sm text-xs max-lg:mx-auto text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-sm:py-3.5"
        >
          {t('accounts.signIn.privacy')}
        </a>
      </div>
      {/* 640 of 1440 for the form and the rest for the demo, as in frame A1; from 1024 px both shrink */}
      <div className="hidden min-w-0 flex-1 bg-background lg:flex">
        <SignInDemo />
      </div>
    </main>
  );
}
