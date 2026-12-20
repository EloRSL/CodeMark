// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { SignInDemo } from './SignInDemo';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * A browser at the 1440 px of the design that also prefers reduced motion, which the demo ignores
 * (lukaazman, 2026-12-20); jsdom has no Web Animations.
 */
function withMotion() {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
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
  it('is hidden from screen readers', () => {
    const { container } = render(<SignInDemo />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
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
    expect(text).toContain(`${sl.student.testInput}: Ana, na!`);
    expect(text).not.toContain('Preveri kodo');
    expect(text).not.toContain('je_palindrom(');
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

  it('types the program, runs the tests and submits, and stops its timers when it goes away', () => {
    vi.useFakeTimers();
    onTestFinished(withMotion());
    const { container, unmount } = render(<SignInDemo />);
    const code = () => container.querySelector('pre')!.textContent;
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    wait(1_800); // the reset: an empty editor, both buttons off
    expect(code()).toBe('1234');
    expect(container.textContent).toContain(sl.student.submit);

    wait(3_300); // typed
    expect(code()).toContain('print(cist == cist[::-1])');

    wait(1_000); // the tests are running
    expect(container.textContent).toContain(sl.student.runningPublicTests);

    wait(4_000); // submitted
    expect(container.textContent).toContain(sl.accounts.signIn.hero.submitted);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
