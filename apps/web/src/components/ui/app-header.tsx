import type { Me } from '@codemark/contracts';
import { hashKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { UserCircleIcon } from '@phosphor-icons/react/dist/csr/UserCircle';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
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
  end: HTMLElement | null;
} | null>(null);

/** A page with unsaved work puts its question here: sign-out waits for it and stops when it answers false. */
const SignOutGuardContext = createContext<RefObject<(() => Promise<boolean>) | null> | null>(null);

/**
 * Asks before the user signs out: `guard` returns true to go on (the page has asked and saved what
 * it needed), false to stay. Sign-out reloads the page, so the router's blocker never sees it.
 */
export function useSignOutGuard(guard: () => Promise<boolean>) {
  const slot = useContext(SignOutGuardContext);
  if (!slot) throw new Error('useSignOutGuard needs an AppFrame above it'); // G21
  useEffect(() => {
    slot.current = guard;
    return () => {
      slot.current = null;
    };
  });
}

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
  // Opening another page removes the link that was pressed, and the focus with it: it goes to the
  // new page then. Not on the first page, which starts at its top.
  const { pathname } = useLocation();
  const page = useRef<HTMLElement>(null);
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (document.activeElement === document.body) page.current?.focus({ preventScroll: true });
  }, [pathname]);
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const signOutGuard = useRef<(() => Promise<boolean>) | null>(null);
  // true while a page's guard asks and saves: a second click would ask and save again
  const [asking, setAsking] = useState(false);
  const [guardError, setGuardError] = useState<unknown>(null);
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
    <HeaderSlotsContext.Provider value={{ title, actions, end }}>
      <SignOutGuardContext.Provider value={signOutGuard}>
        {/* Under lg the back link and title get their own row: beside the buttons they shrank to
            nothing and lay under the user's name. */}
        <header className="flex items-center gap-3 border-b bg-card px-4 py-2 max-lg:flex-wrap max-sm:gap-2 sm:min-h-15 sm:gap-4 sm:px-6 lg:py-0">
          <Logo />
          <div
            ref={setTitle}
            className="flex min-w-0 flex-1 items-center gap-3 empty:hidden max-lg:order-last max-lg:basis-full"
          />
          <div ref={setActions} className="flex items-center gap-3 empty:hidden" />
          {/* one box: it wraps as a whole and stays on the right, next to sign-out */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:gap-4">
            <UserLabel me={me} />
            <LanguageSwitch />
            <div ref={setEnd} className="flex items-center gap-3 empty:hidden" />
            <Button
              variant="secondary"
              size="sm"
              className="leading-4"
              disabled={signOut.isPending || asking}
              onClick={async () => {
                setGuardError(null);
                setAsking(true);
                try {
                  if (signOutGuard.current && !(await signOutGuard.current())) return;
                  signOut.mutate();
                } catch (error) {
                  setGuardError(error); // G21: a guard that throws is shown, not swallowed
                } finally {
                  setAsking(false);
                }
              }}
            >
              <SignOutIcon aria-hidden="true" />
              <span className="max-sm:sr-only">{t('common.signOut')}</span>
            </Button>
          </div>
        </header>
        {(signOut.isError || guardError !== null) && (
          <Alert className="mx-4 mt-3 w-auto sm:mx-6">
            {t(errorKey(signOut.error ?? guardError))}
          </Alert>
        )}
        <main ref={page} tabIndex={-1} className="p-4 outline-none sm:p-6">
          {children}
        </main>
      </SignOutGuardContext.Provider>
    </HeaderSlotsContext.Provider>
  );
}

/** Puts a page's back link (to `back`), title and buttons into the header of `AppFrame`. */
export function HeaderSlot({
  back,
  title,
  actions,
  endActions,
}: {
  back?: string;
  title?: ReactNode;
  actions?: ReactNode;
  /** Buttons on the right, next to sign-out. */
  endActions?: ReactNode;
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
      {endActions && slots.end && createPortal(endActions, slots.end)}
    </>
  );
}
