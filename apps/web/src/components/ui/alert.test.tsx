// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { Alert, SavedAlert } from './alert';

afterEach(cleanup);

describe('Alert', () => {
  it('announces errors and warnings at once', () => {
    render(<Alert>Napaka</Alert>);
    render(<Alert variant="warning">Pozor</Alert>);

    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Napaka',
      'Pozor',
    ]);
  });

  it('announces a success politely, as a status', () => {
    render(<Alert variant="success">Shranjeno</Alert>);

    expect(screen.getByRole('status').textContent).toBe('Shranjeno');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('SavedAlert', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes itself after a few seconds', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<SavedAlert onClose={onClose}>Shranjeno</SavedAlert>);
    act(() => void vi.advanceTimersByTime(4999));
    expect(onClose).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with its x', () => {
    const onClose = vi.fn();
    render(<SavedAlert onClose={onClose}>Shranjeno</SavedAlert>);
    fireEvent.click(screen.getByRole('button', { name: sl.common.close }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
