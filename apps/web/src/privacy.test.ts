// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import page from '../privacy.html?raw';

describe('the privacy page', () => {
  it('shows the saved language and remembers the one chosen', async () => {
    localStorage.setItem('locale', 'en');
    const parsed = new DOMParser().parseFromString(page, 'text/html');
    document.body.innerHTML = parsed.body.innerHTML;
    await import('./privacy');
    const button = (locale: string) =>
      document.querySelector<HTMLButtonElement>(`button[data-locale="${locale}"]`)!;

    expect(document.documentElement.lang).toBe('en');
    expect(button('en').getAttribute('aria-pressed')).toBe('true');
    button('sl').click();
    expect(document.documentElement.lang).toBe('sl');
    expect(localStorage.getItem('locale')).toBe('sl');
    expect(document.querySelectorAll('section[lang="sl"] li')).toHaveLength(
      document.querySelectorAll('section[lang="en"] li').length,
    );
  });
});
