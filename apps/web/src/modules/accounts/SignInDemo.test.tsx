// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setLocale } from '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { SignInDemo } from './SignInDemo';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setLocale('sl');
});

/** A browser at the 1440 px of the design that doesn't ask for reduced motion; jsdom has no Web Animations. */
function withMotion(reduced = false) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    // Tailwind's `lg` shows the demo
    matches:
      query === '(min-width: 64rem)' || (reduced && query === '(prefers-reduced-motion: reduce)'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('navigator', { ...navigator, webdriver: false });
  Object.defineProperty(Element.prototype, 'animate', { value: vi.fn(), configurable: true });
  return () => {
    Reflect.deleteProperty(Element.prototype, 'animate');
  };
}

describe('SignInDemo', () => {
  it('is hidden from screen readers, and from translators, which would crash the page', () => {
    const { container } = render(<SignInDemo />);
    const half = container.firstElementChild;
    expect(half?.getAttribute('translate')).toBe('no');
    expect(half?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows only the finished frame in an automated browser: tests as input and output, never a call (R3, R5)', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    vi.stubGlobal('navigator', { ...navigator, webdriver: true }); // the e2e browser
    const { container } = render(<SignInDemo />);
    const text = container.textContent;
    expect(text).toContain('Uspešni testi: 2 od 3');
    expect(text).toContain(sl.accounts.signIn.hero.submitted);
    expect(text).toContain(sl.student.runPublicTests);
    expect(container.querySelectorAll('li')[2]?.textContent).toBe(
      `${sl.student.testInput}: Ana, na!${sl.student.expectedOutput}: True${sl.student.actualOutput}: False`,
    );
    expect(text).not.toContain('Preveri kodo');
    expect(text).not.toContain('je_palindrom(');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows only the finished frame with reduced motion, and starts no timers (WCAG 2.2.2)', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion(true));
    const { container } = render(<SignInDemo />);
    expect(container.textContent).toContain(sl.accounts.signIn.hero.submitted);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts no timers below 1024 px, where it is hidden', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    render(<SignInDemo />);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts when the window grows to 1024 px, and stops when it shrinks again', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    const query = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', (q: string) =>
      q === '(min-width: 64rem)' ? query : { ...query, matches: false },
    );
    render(<SignInDemo />);
    const resize = (wide: boolean) => {
      query.matches = wide;
      act(() => query.addEventListener.mock.calls.forEach(([, changed]) => changed()));
    };
    resize(true);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    resize(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops a running test when the language changes', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    const { container } = render(<SignInDemo />);
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    wait(6_000);
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1);
    act(() => setLocale('en'));
    wait(2_000); // the new loop types again
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(0);
  });

  it('offers to stop only after one run, then shows the finished frame and can start again', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    const { container } = render(<SignInDemo />);
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const press = (name: string) => act(() => screen.getByRole('button', { name }).click());

    wait(11_000);
    expect(screen.queryByRole('button')).toBeNull();
    wait(3_000); // the second loop is typing
    // a translated label would crash the page when the icon in front of it changes
    expect(screen.getByRole('button').closest('[translate="no"]')).not.toBeNull();
    press(sl.accounts.signIn.hero.stop);
    expect(container.textContent).toContain(sl.accounts.signIn.hero.submitted);
    expect(vi.getTimerCount()).toBe(0);
    press(sl.accounts.signIn.hero.play);
    wait(2_500);
    expect(container.querySelector('pre')!.textContent).toBe('1niz = input()2# ods34');
  });

  it('types the program, runs the tests and submits, again and again, until it goes away', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    const { container, unmount } = render(<SignInDemo />);
    const code = () => container.querySelector('pre')!.textContent;
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    // a test without its result yet hides its outputs
    const waiting = () => container.querySelectorAll('li .opacity-0').length;

    wait(1_800); // the reset: an empty editor, both buttons off
    expect(code()).toBe('1234');
    expect(container.textContent).toContain(sl.student.submit);
    expect(waiting()).toBe(3);

    wait(700); // typing
    expect(code()).toBe('1niz = input()2# ods34');

    wait(2_600); // typed
    expect(code()).toContain('print(cist == cist[::-1])');

    wait(1_000); // the tests are running
    expect(container.textContent).toContain(sl.student.runningPublicTests);

    wait(4_000); // submitted
    expect(container.textContent).toContain(sl.accounts.signIn.hero.submitted);
    expect(container.textContent).toContain('Uspešni testi: 2 od 3');
    expect(waiting()).toBe(0);

    wait(3_300); // the second loop, with its timers still to come
    expect(code()).toBe('1234');

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
