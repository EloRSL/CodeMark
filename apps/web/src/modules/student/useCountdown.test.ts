// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown } from './useCountdown';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useCountdown', () => {
  it('uses the server clock offset', () => {
    const { result } = renderHook(() => useCountdown('2026-12-01T10:00:10.000Z', 3000, vi.fn()));

    expect(result.current).toBe(7000);
  });

  it('counts down to zero and calls onZero only once', () => {
    const onZero = vi.fn();

    const { result } = renderHook(() => useCountdown('2026-12-01T10:00:02.000Z', 0, onZero));

    expect(result.current).toBe(2000);

    act(() => vi.advanceTimersByTime(1000));

    expect(result.current).toBe(1000);
    expect(onZero).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1000));

    expect(result.current).toBe(0);
    expect(onZero).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(5000));

    expect(result.current).toBe(0);
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('calls onZero again after the deadline changes', () => {
    const onZero = vi.fn();

    const { result, rerender } = renderHook(({ closesAt }) => useCountdown(closesAt, 0, onZero), {
      initialProps: {
        closesAt: '2026-12-01T10:00:02.000Z',
      },
    });

    act(() => vi.advanceTimersByTime(2000));

    expect(onZero).toHaveBeenCalledTimes(1);

    rerender({ closesAt: '2026-12-01T10:00:05.000Z' });

    expect(result.current).toBe(3000);

    act(() => vi.advanceTimersByTime(3000));

    expect(result.current).toBe(0);
    expect(onZero).toHaveBeenCalledTimes(2);
  });

  it('does not call a new onZero for a deadline it has reported', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ onZero }) => useCountdown('2026-12-01T10:00:00.000Z', 0, onZero),
      { initialProps: { onZero: first } },
    );
    rerender({ onZero: second });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('returns null when the exam has no closing time', () => {
    const onZero = vi.fn();

    const { result } = renderHook(() => useCountdown(null, 0, onZero));

    expect(result.current).toBeNull();
    expect(onZero).not.toHaveBeenCalled();
  });

  it('clears the interval when unmounted', () => {
    const { unmount } = renderHook(() => useCountdown('2026-12-01T10:00:10.000Z', 0, vi.fn()));

    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('notifies again when a removed deadline returns', () => {
    const onZero = vi.fn();
    const deadline = '2026-12-01T10:00:00.000Z';

    const { rerender } = renderHook(
      ({ closesAt }: { closesAt: string | null }) => useCountdown(closesAt, 0, onZero),
      { initialProps: { closesAt: deadline as string | null } },
    );

    expect(onZero).toHaveBeenCalledTimes(1);

    rerender({ closesAt: null });
    expect(onZero).toHaveBeenCalledTimes(1);

    rerender({ closesAt: deadline });
    expect(onZero).toHaveBeenCalledTimes(2);
  });
});
