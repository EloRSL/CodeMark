import type { Me } from '@codemark/contracts';
import { hashKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { UserCircleIcon } from '@phosphor-icons/react/dist/csr/UserCircle';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';
import { api, ApiClientError, errorKey } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { LanguageSwitch } from '@/modules/accounts/LanguageSwitch';

/** The two places in the header that a page fills: the title next to "Nazaj", and its buttons. */
const HeaderSlotsContext = createContext<{
  title: HTMLElement | null;
  actions: HTMLElement | null;
} | null>(null);

/** The CodeMark mark (`.claude/figma-plugin/logo/codemark-znak.svg`), in `currentColor` so the green is the `primary` token. Links to the home page, or to `to`. */
export function Logo({ to = '/' }: { to?: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to={to}
      className="flex items-center gap-2 rounded-lg text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <svg viewBox="0 0 256 256" className="size-7" aria-hidden="true">
        <path
          fill="currentColor"
          d="M192.2 219.7 A112 112 0 1 1 192.2 36.3 L170.4 67.4 A74 74 0 1 0 170.4 188.6 Z"
        />
        <path
          fill="currentColor"
          d="M72.7 137.3 L122.0 186.6 L239.3 69.3 L216.7 46.7 L122.0 141.4 L95.3 114.7 Z"
        />
      </svg>
      <span className="text-xl font-bold text-foreground">{t('common.appName')}</span>
    </Link>
  );
}

/** The professor's name in a pill; the student's with the enrolment number (S5, DESIGN.md section 5). On a phone only the icon shows. */
function UserLabel({ me }: { me: Me }) {
  const label = me.enrolmentNo ? `${me.name} (${me.enrolmentNo})` : me.name;
  return (
    <span
      className={cn(
        'flex items-center gap-1.5 text-sm',
        // professor: a pill (Figma A0); student: plain name, grey icon (Figma A5)
        me.role === 'professor'
          ? 'rounded-full bg-accent py-1.5 pr-2.5 pl-2 font-bold text-primary-hover max-sm:bg-transparent max-sm:p-0'
          : 'font-semibold text-foreground',
      )}
    >
      <UserCircleIcon
        aria-hidden="true"
        className={cn('size-5 shrink-0', me.role === 'student' && 'text-muted-foreground')}
      />
      <span className="max-sm:sr-only">{label}</span>
    </span>
  );
}

/**
 * The frame of every signed-in page: the header with the user, the language and sign-out, and
 * the page below it. A page puts its back link, title and buttons into the header with HeaderSlot.
 * `onSignedOut` runs just before the user is forgotten.
 */
export function AppFrame({
  me,
  onSignedOut,
  children,
}: {
  me: Me;
  onSignedOut: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const forgetUser = async () => {
    // a `me` request still running would bring the user back once it answers
    await client.cancelQueries({ queryKey: ME_QUERY_KEY, exact: true });
    // Drop every query of this user but keep the `me` query itself: its observer is in
    // SignedInLayout, above this component, and only a query it still watches tells it to go to
    // the sign-in page. (client.clear() would remove that query and leave the page signed in.)
    client.removeQueries({ predicate: (query) => query.queryHash !== hashKey(ME_QUERY_KEY) });
    onSignedOut();
    client.setQueryData(ME_QUERY_KEY, null);
    // A full page load stops pending submission retries from crossing user sessions (#122). Not
    // reload(): the address is still the old user's page here (#157).
    window.location.replace('/sign-in');
  };
  const signOut = useMutation({
    mutationFn: () => api('auth.logout', {}),
    onSuccess: forgetUser,
    // auth.logout needs a session: when it has expired, the user is signed out already
    onError: (error) =>
      error instanceof ApiClientError && error.code === 'UNAUTHENTICATED'
        ? forgetUser()
        : undefined,
  });

  return (
    <HeaderSlotsContext.Provider value={{ title, actions }}>
      <header className="flex items-center gap-3 border-b bg-card px-4 py-2 max-sm:flex-wrap max-sm:gap-2 sm:min-h-15 sm:gap-4 sm:px-6 sm:py-0">
        <Logo />
        <div
          ref={setTitle}
          className="flex min-w-0 flex-1 items-center gap-3 empty:hidden max-sm:order-last max-sm:basis-full"
        />
        <div ref={setActions} className="flex items-center gap-3 empty:hidden" />
        <div className="ml-auto" />
        <UserLabel me={me} />
        <LanguageSwitch />
        <Button
          variant="secondary"
          size="sm"
          className="leading-4"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          <SignOutIcon aria-hidden="true" />
          <span className="max-sm:sr-only">{t('common.signOut')}</span>
        </Button>
      </header>
      {signOut.isError && (
        <Alert className="mx-4 mt-3 w-auto sm:mx-6">{t(errorKey(signOut.error))}</Alert>
      )}
      <main className="p-4 sm:p-6">{children}</main>
    </HeaderSlotsContext.Provider>
  );
}

/** Puts a page's back link (to `back`), title and buttons into the header of `AppFrame`. */
export function HeaderSlot({
  back,
  title,
  actions,
}: {
  back?: string;
  title?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const slots = useContext(HeaderSlotsContext);
  // outside AppFrame the page's title and buttons would just be missing (G21)
  if (!slots) throw new Error('HeaderSlot needs an AppFrame above it');
  return (
    <>
      {slots.title &&
        createPortal(
          <>
            {back && (
              <Button asChild variant="ghost" size="sm">
                <Link to={back}>
                  <ArrowLeftIcon aria-hidden="true" />
                  {t('common.back')}
                </Link>
              </Button>
            )}
            {title && <h1 className="truncate text-sm font-semibold">{title}</h1>}
          </>,
          slots.title,
        )}
      {actions && slots.actions && createPortal(actions, slots.actions)}
    </>
  );
}
