// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { setLocale } from '@/i18n';
import en from '@/i18n/locales/en.json';
import sl from '@/i18n/locales/sl.json';
import { DemoBanner } from './DemoBanner';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  setLocale('sl');
});

describe('DemoBanner', () => {
  it('says it is a demo, in both languages (D5)', () => {
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    const { unmount } = render(<DemoBanner />);
    expect(screen.getByRole('status').textContent).toBe(sl.common.demoBanner);
    unmount();

    setLocale('en');
    render(<DemoBanner />);
    expect(screen.getByRole('status').textContent).toBe(en.common.demoBanner);
  });

  it('shows nothing outside demo mode', () => {
    vi.stubEnv('VITE_DEMO_MODE', 'false');
    const { container } = render(<DemoBanner />);

    expect(container.innerHTML).toBe('');
  });
});
