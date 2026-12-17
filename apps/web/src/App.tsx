import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createBrowserRouter,
  createRoutesFromElements,
  Link,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  useLocation,
} from 'react-router';
import { Button } from '@/components/ui/button';
import { setLocale } from '@/i18n';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { DemoBanner } from '@/lib/DemoBanner';
import { keepOneUserAcrossTabs, ME_QUERY_KEY, useMe } from '@/lib/me';
import { LanguageSwitch } from '@/modules/accounts/LanguageSwitch';
import { MembersPage } from '@/modules/accounts/MembersPage';
import { SignInPage } from '@/modules/accounts/SignInPage';
import { StudentHomePage } from '@/modules/accounts/StudentHomePage';
import { ResultsPage } from '@/modules/review/ResultsPage';
import { ExamsPage } from '@/modules/exams/ExamsPage';
import { ExamPage } from '@/modules/exams/ExamPage';
import { ExamLayout } from '@/modules/exams/ExamLayout';
import { ExamPreviewPage } from '@/modules/exams/ExamPreviewPage';
import { ReviewLayout, ReviewPage } from '@/modules/review/ReviewPage';
import { SubmissionReviewPage } from '@/modules/review/SubmissionReviewPage';

/** Screens show only errors.<CODE>; the console gets the rest, so a failed request can be traced (G21). */
function logError(source: unknown, error: Error) {
  const fields =
    error instanceof ApiClientError
      ? [{ code: error.code, status: error.status, details: error.details }]
      : [];
  console.error(source, error, ...fields);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => logError(query.queryKey, error) }),
  mutationCache: new MutationCache({ onError: (error) => logError('mutation', error) }),
  // By default react-query pauses requests without an error while the browser says it's offline.
  // 'always' sends them, so they fail with a NetworkError the page shows (G21); it also turns off
  // the refetch on reconnect, so that is turned back on.
  defaultOptions: {
    queries: { networkMode: 'always', refetchOnReconnect: true },
    mutations: { networkMode: 'always' },
  },
});

// A data router, so a page can stop the browser's Back while it saves (useBlocker in ExamPage).
const routes = createRoutesFromElements(
  <Route element={<Frame />}>
    <Route path="/sign-in" element={<SignInPage />} />
    <Route element={<SignedInLayout />}>
      <Route index element={<HomePage />} />
      <Route path="exams/:examId" element={<ExamLayout />}>
        <Route path="results" element={<ResultsPage />} />
        <Route element={<ExamPage />}>
          <Route index element={<></>} />
          <Route path="preview" element={<ExamPreviewPage />} />
        </Route>
        <Route path="review" element={<ReviewLayout />}>
          <Route index element={<ReviewPage />} />
          <Route path=":submissionId" element={<SubmissionReviewPage />} />
        </Route>
        <Route path="students" element={<MembersPage />} />
      </Route>
    </Route>
    <Route path="*" element={<NotFoundPage />} />
  </Route>,
);

/** The app shell: providers, the Demo banner on every page, and the routes. */
export function App() {
  useEffect(() => keepOneUserAcrossTabs(queryClient, () => window.location.reload()), []);
  const [router] = useState(() => createBrowserRouter(routes)); // reads the URL when the app starts
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

function Frame() {
  return (
    <>
      <DemoBanner />
      <UserLocale />
      <PageErrorBoundary>
        <Outlet />
      </PageErrorBoundary>
    </>
  );
}

/** A link to a page that doesn't exist says so and keeps the URL, instead of quietly going home. */
function NotFoundPage() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <div className="space-y-2 p-6">
      <p role="alert">{t('common.notFound', { path: pathname })}</p>
      <Link className="text-blue-700 underline" to="/">
        {t('common.home')}
      </Link>
    </div>
  );
}

/** Going to another page clears the error, so the back button works after a crash. */
function PageErrorBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary resetKey={useLocation().pathname}>{children}</ErrorBoundary>;
}

/**
 * A page that throws while rendering shows the error instead of a blank app. React already logs
 * the caught error (createRoot's default onCaughtError).
 */
class ErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(previous: { resetKey: string }) {
    if (this.state.error && previous.resetKey !== this.props.resetKey)
      this.setState({ error: null });
  }

  render() {
    if (this.state.error) return <PageError error={this.state.error} />;
    return this.props.children;
  }
}

function PageError({ error }: { error: Error }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="space-y-2 p-6">
      <p className="text-destructive">{t('errors.INTERNAL')}</p>
      <p className="text-sm text-muted-foreground">{error.message}</p>
    </div>
  );
}

function HomePage() {
  const { me } = useMe();
  if (!me) return null;
  return me.role === 'professor' ? <ExamsPage /> : <StudentHomePage me={me} />;
}

/** Signed in, the interface follows the account's saved language. */
function UserLocale() {
  const locale = useMe().me?.locale;
  useEffect(() => {
    if (locale) setLocale(locale);
  }, [locale]);
  return null;
}

function SignedInLayout() {
  const { t } = useTranslation();
  const { me, isLoading, error } = useMe();
  const { pathname, search } = useLocation();
  const client = useQueryClient();
  const signOut = useMutation({
    mutationFn: () => api('auth.logout', {}),
    onSuccess: () => {
      client.clear(); // drop everything cached for this user
      client.setQueryData(ME_QUERY_KEY, null);
      window.location.reload();
    },
  });

  if (isLoading) return <p className="p-6">{t('common.loading')}</p>;
  // Without an answer we don't know the user is signed out, so the error shows instead of sign-in.
  if (!me && error)
    return (
      <p role="alert" className="p-6 text-destructive">
        {t(errorKey(error))}
      </p>
    );
  if (!me) {
    // The sign-in page sends the user back here afterwards (auth.start's returnTo).
    const here = pathname + search;
    const to = here === '/' ? '/sign-in' : `/sign-in?returnTo=${encodeURIComponent(here)}`;
    return <Navigate to={to} replace />;
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3">
        <span className="font-semibold">{t('common.appName')}</span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted-foreground">{me.name}</span>
          <LanguageSwitch />
          <Button
            variant="outline"
            size="sm"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            {t('common.signOut')}
          </Button>
        </div>
      </header>
      {signOut.isError && (
        <p role="alert" className="px-6 pt-3 text-sm text-destructive">
          {t(errorKey(signOut.error))}
        </p>
      )}
      <main className="p-6">
        <Outlet />
      </main>
    </>
  );
}
