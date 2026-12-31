import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import {
  createBrowserRouter,
  createRoutesFromElements,
  Link,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  useLocation,
  useRouteError,
} from 'react-router';
import { Alert } from '@/components/ui/alert';
import { AppFrame } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { setLocale } from '@/i18n';
import { ApiClientError, errorKey } from '@/lib/api';
import { DemoBanner } from '@/lib/DemoBanner';
import { keepOneUserAcrossTabs, useMe } from '@/lib/me';
import { usePageTitle } from '@/lib/pageTitle';
import { MembersPage } from '@/modules/accounts/MembersPage';
import { SignInPage } from '@/modules/accounts/SignInPage';
import { StudentHomePage } from '@/modules/accounts/StudentHomePage';
import { ResultsPage } from '@/modules/review/ResultsPage';
import { ExamsPage } from '@/modules/exams/ExamsPage';
import { ExamPage } from '@/modules/exams/ExamPage';
import { ExamPreviewPage } from '@/modules/exams/ExamPreviewPage';
import { ReviewLayout, ReviewPage } from '@/modules/review/ReviewPage';
import { StatisticsPage } from '@/modules/review/StatisticsPage';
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
    queries: {
      networkMode: 'always',
      refetchOnReconnect: true,
      // another try can't find what isn't there, or allow what is refused
      retry: (failures, error) =>
        !(error instanceof ApiClientError && [403, 404].includes(error.status)) && failures < 3,
    },
    mutations: { networkMode: 'always' },
  },
});

// A data router, so a page can stop the browser's Back while it saves (useBlocker in ExamPage).
const routes = createRoutesFromElements(
  <Route element={<Frame />}>
    {/* inside the frame; going to another page clears the error */}
    <Route errorElement={<PageError />}>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route element={<SignedInLayout />}>
        <Route index element={<HomePage />} />
        <Route path="exams/:examId">
          <Route path="results/:taskId?" element={<ResultsPage />} />
          <Route element={<ExamPage />}>
            <Route index element={<></>} />
            <Route path="preview" element={<ExamPreviewPage />} />
          </Route>
          <Route path="review" element={<ReviewLayout />}>
            <Route index element={<ReviewPage />} />
            <Route path=":submissionId" element={<SubmissionReviewPage />} />
          </Route>
          <Route path="students" element={<MembersPage />} />
          <Route path="statistics" element={<StatisticsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Route>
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
  // A column as tall as the window, so a page can fill what the Demo banner leaves (sign-in).
  return (
    <div className="flex min-h-svh flex-col">
      <DemoBanner />
      <UserLocale />
      <Outlet />
    </div>
  );
}

/** A link to a page that doesn't exist says so and keeps the URL, instead of quietly going home. */
function NotFoundPage() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const text = t('common.notFound', { path: pathname });
  usePageTitle(text);
  return (
    <main className="space-y-4 p-6">
      <div role="alert">
        <h1 className="text-xl font-bold">{text}</h1>
      </div>
      <Button asChild variant="secondary">
        <Link to="/">
          <ArrowLeftIcon aria-hidden="true" />
          {t('common.home')}
        </Link>
      </Button>
    </main>
  );
}

/** A page that throws shows its error instead of a blank app. The router logs it too. */
function PageError() {
  const { t } = useTranslation();
  const error = useRouteError();
  usePageTitle(t('errors.INTERNAL'));
  return (
    <main className="space-y-2 p-6">
      <Alert>
        <h1>{t('errors.INTERNAL')}</h1>
      </Alert>
      <p className="text-sm text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </p>
    </main>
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
  const [signedOut, setSignedOut] = useState(false);
  const { me, isLoading, error } = useMe();
  const { pathname, search } = useLocation();

  if (isLoading) return <p className="p-6 text-sm text-muted-foreground">{t('common.loading')}</p>;
  // Without an answer we don't know the user is signed out, so the error shows instead of sign-in.
  if (!me && error)
    return (
      <div className="p-6">
        <Alert>{t(errorKey(error))}</Alert>
      </div>
    );
  if (!me) {
    // The sign-in page sends the user back here afterwards (auth.start's returnTo), but not after a
    // sign-out: the next user may be someone else (#157).
    const here = pathname + search;
    const to =
      signedOut || here === '/' ? '/sign-in' : `/sign-in?returnTo=${encodeURIComponent(here)}`;
    return <Navigate to={to} replace />;
  }

  return (
    <AppFrame me={me} onSignedOut={() => setSignedOut(true)}>
      <Outlet />
    </AppFrame>
  );
}
