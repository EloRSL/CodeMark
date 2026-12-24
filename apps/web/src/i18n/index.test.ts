// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

/** The module as a newly loaded page has it. */
async function loadPage() {
  vi.resetModules();
  const { setLocale } = await import('./index');
  const { default: i18n } = await import('i18next');
  return { i18n, setLocale };
}

describe('the interface language', () => {
  it('is Slovene until the user chooses another, which the next page load keeps', async () => {
    const first = await loadPage();
    expect(first.i18n.language).toBe('sl');
    expect(document.documentElement.lang).toBe('sl');

    first.setLocale('en');
    expect(document.documentElement.lang).toBe('en'); // for screen readers

    const second = await loadPage();
    expect(second.i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('changes also when the browser blocks its storage', async () => {
    const { i18n, setLocale } = await loadPage();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    setLocale('en');
    expect(i18n.language).toBe('en');
  });

  it('shows a name as it is written, because React escapes it already', async () => {
    const { i18n } = await loadPage();
    expect(i18n.t('common.notFound', { path: '/a&b<c>' })).toContain('/a&b<c>');
  });
});
