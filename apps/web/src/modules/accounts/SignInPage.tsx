import { ErrorCode, OAuthProvider, safeReturnTo, type DemoUser } from '@codemark/contracts';
import { DEMO_USERS } from '@codemark/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';
import { ME_QUERY_KEY, useMe } from '@/lib/me';
import { LanguageSwitch } from './LanguageSwitch';

/** auth.callback's ?error= (api.md #2), with clearer texts for the two a user can cause. */
function callbackErrorKey(code: ErrorCode) {
  if (code === 'BAD_REQUEST') return 'accounts.signIn.expired';
  if (code === 'FORBIDDEN') return 'accounts.signIn.noVerifiedEmail';
  return `errors.${code}` as const;
}

/** The sign-in page: Google and GitHub, and the demo buttons while VITE_DEMO_MODE is "true". */
export function SignInPage() {
  const { t } = useTranslation();
  const { me, isLoading, error } = useMe();
  const [params] = useSearchParams();
  const callbackError = ErrorCode.safeParse(params.get('error'));
  const returnTo = safeReturnTo(params.get('returnTo') ?? undefined);
  const queryClient = useQueryClient();
  const signIn = useMutation({
    mutationFn: (user: DemoUser) => api('auth.demo', { body: { user } }),
    onSuccess: (signedIn) => queryClient.setQueryData(ME_QUERY_KEY, signedIn),
  });

  if (isLoading) return null;
  if (me) return <Navigate to={returnTo} replace />;
  // Without LanguageSwitch: its own useMe() would refetch the failed query on mount, in a loop.
  if (error)
    return (
      <p role="alert" className="p-6 text-destructive">
        {t(errorKey(error))}
      </p>
    );

  return (
    <main className="mx-auto max-w-sm space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('accounts.signIn.title')}</h1>
        <LanguageSwitch />
      </div>
      {callbackError.success && (
        <p role="alert" className="text-sm text-destructive">
          {t(callbackErrorKey(callbackError.data))}
        </p>
      )}
      <div className="space-y-2">
        {/* Full page loads: auth.start answers with a redirect to the provider. */}
        {OAuthProvider.options.map((provider) => (
          <Button key={provider} asChild className="w-full">
            <a href={`/api/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`}>
              {t(`accounts.signIn.${provider}`)}
            </a>
          </Button>
        ))}
      </div>
      {import.meta.env.VITE_DEMO_MODE === 'true' && (
        <section aria-labelledby="demo-accounts" className="space-y-2">
          <h2 id="demo-accounts" className="text-sm font-medium text-muted-foreground">
            {t('accounts.signIn.demoHeading')}
          </h2>
          {(Object.keys(DEMO_USERS) as DemoUser[]).map((key) => (
            <Button
              key={key}
              variant="outline"
              className="w-full"
              disabled={signIn.isPending}
              onClick={() => signIn.mutate(key)}
            >
              {t('accounts.signIn.demoAs', { name: DEMO_USERS[key].name })}
            </Button>
          ))}
        </section>
      )}
      {signIn.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey(signIn.error))}
        </p>
      )}
      {/* A static file in public/, not a route. Google needs it before anyone can sign in. */}
      <a href="/privacy.html" className="block text-sm text-muted-foreground underline">
        {t('accounts.signIn.privacy')}
      </a>
    </main>
  );
}
