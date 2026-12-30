import { ErrorCode, OAuthProvider, safeReturnTo, type DemoUser } from '@codemark/contracts';
import { DEMO_USERS } from '@codemark/core';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/csr/GithubLogo';
import { GoogleLogoIcon } from '@phosphor-icons/react/dist/csr/GoogleLogo';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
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

const PROVIDER = {
  google: { Icon: GoogleLogoIcon, variant: 'default' },
  github: { Icon: GithubLogoIcon, variant: 'outline' },
} as const satisfies Record<OAuthProvider, object>;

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
        <div className="flex max-w-[400px] items-center justify-between gap-4">
          {/* Not to "/": that would forget the page the user came for. */}
          <Logo to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`} />
          <LanguageSwitch segmented />
        </div>
        <div className="flex max-w-[400px] flex-col gap-3">
          <h1 className="text-[32px] leading-tight font-bold">{t('accounts.signIn.title')}</h1>
          <p className="text-sm leading-[1.2] text-muted-foreground">
            {t('accounts.signIn.intro')}
          </p>
          {callbackError.success && <Alert>{t(callbackErrorKey(callbackError.data))}</Alert>}
          {/* Full page loads: auth.start answers with a redirect to the provider. */}
          {OAuthProvider.options.map((provider) => {
            const { Icon, variant } = PROVIDER[provider];
            return (
              <Button key={provider} asChild variant={variant} className="h-[46px] w-full">
                <a href={`/api/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`}>
                  <Icon aria-hidden="true" />
                  {t(`accounts.signIn.${provider}`)}
                </a>
              </Button>
            );
          })}
          {import.meta.env.VITE_DEMO_MODE === 'true' && (
            <section aria-labelledby="demo-accounts" className="flex flex-col gap-3 pt-3">
              <h2
                id="demo-accounts"
                className="text-[13px] leading-[1.2] font-semibold text-muted-foreground"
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
          className="w-fit rounded-sm text-xs text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-sm:py-3.5"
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
