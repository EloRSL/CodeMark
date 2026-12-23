// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import page from '../privacy.html?raw';

const button = (locale: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-locale="${locale}"]`)!;

const pressed = () => ['sl', 'en'].map((locale) => button(locale).getAttribute('aria-pressed'));

/** The page as the browser opens it, with this language saved from the app. */
async function open(saved: 'sl' | 'en') {
  localStorage.setItem('locale', saved);
  document.body.innerHTML = new DOMParser().parseFromString(page, 'text/html').body.innerHTML;
  await import('./privacy');
}

describe('the privacy page', () => {
  beforeEach(() => {
    vi.resetModules();
    delete document.documentElement.dataset.ready;
  });

  it.each([
    ['sl', ['true', 'false']],
    ['en', ['false', 'true']],
  ] as const)('opens in the saved language, %s', async (saved, state) => {
    await open(saved);

    expect(document.documentElement.lang).toBe(saved);
    expect(pressed()).toEqual(state);
    // the styles show one language only once the script has run
    expect(document.documentElement.dataset.ready).toBe('');
  });

  it('shows and remembers the language chosen', async () => {
    await open('en');

    button('sl').click();
    expect([document.documentElement.lang, localStorage.getItem('locale')]).toEqual(['sl', 'sl']);
    button('en').click();
    expect([document.documentElement.lang, localStorage.getItem('locale')]).toEqual(['en', 'en']);
    expect(pressed()).toEqual(['false', 'true']);
  });

  it('says the same in both languages, point by point', async () => {
    await open('sl');

    expect(document.querySelectorAll('section[lang="sl"] li')).toHaveLength(
      document.querySelectorAll('section[lang="en"] li').length,
    );
  });
});
