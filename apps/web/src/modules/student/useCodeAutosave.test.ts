// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetSavedCode, loadSavedCode, savedCodeKey, useCodeAutosave } from './useCodeAutosave';

const key = savedCodeKey('exam', 'task', 'ana');

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useCodeAutosave', () => {
  it('saves what was typed every 5 seconds, only for its own exam, task and user', () => {
    const { result, rerender } = renderHook(({ code }) => useCodeAutosave(key, code), {
      initialProps: { code: undefined as string | undefined },
    });
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBeUndefined();

    rerender({ code: 'print(1)' });
    act(() => vi.advanceTimersByTime(4999));
    expect(loadSavedCode(key)).toBeUndefined();
    act(() => vi.advanceTimersByTime(1));
    expect(loadSavedCode(key)).toBe('print(1)');
    expect(result.current).toBe(Date.now());
    expect(loadSavedCode(savedCodeKey('other', 'task', 'ana'))).toBeUndefined();
    expect(loadSavedCode(savedCodeKey('exam', 'other', 'ana'))).toBeUndefined();
    expect(loadSavedCode(savedCodeKey('exam', 'task', 'bor'))).toBeUndefined();
  });

  it('saves at once when the task goes away', () => {
    const { unmount } = renderHook(() => useCodeAutosave(key, 'print(2)'));
    unmount();
    expect(loadSavedCode(key)).toBe('print(2)');
  });

  it('says that a full storage could not take the code', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const full = new DOMException('full', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw full;
    });
    const { result } = renderHook(() => useCodeAutosave(key, 'print(3)'));
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe('failed');
    expect(logged).toHaveBeenCalledWith(full);
  });

  it('logs a storage that cannot be read and gives no code', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const denied = new DOMException('denied', 'SecurityError');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw denied;
    });
    expect(loadSavedCode(key)).toBeUndefined();
    expect(logged).toHaveBeenCalledWith(denied);
  });

  it('keeps the time of the last save while the code stays the same', () => {
    const { result } = renderHook(() => useCodeAutosave(key, 'print(4)'));
    act(() => vi.advanceTimersByTime(5000));
    const first = result.current;
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe(first);
  });

  it("leaves another tab's newer code alone until something is typed here", () => {
    const { rerender } = renderHook(({ code }) => useCodeAutosave(key, code), {
      initialProps: { code: 'older' },
    });
    act(() => vi.advanceTimersByTime(5000));
    localStorage.setItem(key, 'newer, from another tab');
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBe('newer, from another tab');
    rerender({ code: 'typed here again' });
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBe('typed here again');
  });

  it("leaves another tab's newer code alone also when both had typed the same", () => {
    localStorage.setItem(key, 'the same');
    renderHook(() => useCodeAutosave(key, 'the same'));
    act(() => vi.advanceTimersByTime(5000));
    localStorage.setItem(key, 'newer, from another tab');
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBe('newer, from another tab');
  });

  it('saves when the page goes away, and stops once the task is gone', () => {
    const { rerender, unmount } = renderHook(({ code }) => useCodeAutosave(key, code), {
      initialProps: { code: 'print(5)' },
    });
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(loadSavedCode(key)).toBe('print(5)');

    rerender({ code: 'print(6)' });
    unmount();
    localStorage.clear();
    window.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(5000);
    expect(loadSavedCode(key)).toBeUndefined();
  });

  it('saves under the new key after the task changes', () => {
    const other = savedCodeKey('exam', 'other', 'ana');
    const { rerender } = renderHook(({ at }) => useCodeAutosave(at, 'print(7)'), {
      initialProps: { at: key },
    });
    rerender({ at: other });
    localStorage.clear();
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(other)).toBe('print(7)');
    expect(loadSavedCode(key)).toBeUndefined();
  });

  it('stops saying the code could not be saved once the stored copy is what the editor holds', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(key, 'print(1)');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { result, rerender } = renderHook(({ code }) => useCodeAutosave(key, code), {
      initialProps: { code: 'print(2)' },
    });
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe('failed');

    setItem.mockRestore();
    rerender({ code: 'print(1)' }); // undone back to the stored copy
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe(Date.now());
  });

  it('logs a blocked storage once, not on every read', async () => {
    vi.resetModules(); // the flag is per page load, and an earlier test may have set it
    const fresh = await import('./useCodeAutosave');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(fresh.loadSavedCode(key)).toBeUndefined();
    expect(fresh.loadSavedCode(key)).toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('forgets the code it is told to', () => {
    const other = savedCodeKey('exam', 'task', 'bor');
    localStorage.setItem(key, 'print(1)');
    localStorage.setItem(other, 'print(2)');
    forgetSavedCode([key]);
    expect(loadSavedCode(key)).toBeUndefined();
    expect(loadSavedCode(other)).toBe('print(2)');
  });

  it('logs a blocked storage it cannot forget the code in', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const denied = new DOMException('denied', 'SecurityError');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw denied;
    });
    forgetSavedCode([key]);
    expect(logged).toHaveBeenCalledWith(denied);
  });

  it.each([
    ['forgets the code of another task', savedCodeKey('exam', 'other', 'ana'), null],
    ['saves other code for this task', key, 'print(0)'],
  ])('goes on saving when another tab %s', (_, changedKey, newValue) => {
    renderHook(() => useCodeAutosave(key, 'print(1)'));
    window.dispatchEvent(new StorageEvent('storage', { key: changedKey, newValue }));
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBe('print(1)');
  });

  it('does not write back code that another tab forgot, as after finishing there', () => {
    const { unmount } = renderHook(() => useCodeAutosave(key, 'print(1)'));
    act(() => vi.advanceTimersByTime(5000));
    expect(loadSavedCode(key)).toBe('print(1)');

    localStorage.removeItem(key); // the other tab; the browser tells this one with a storage event
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }));
    act(() => vi.advanceTimersByTime(5000));
    window.dispatchEvent(new Event('pagehide'));
    unmount();
    expect(loadSavedCode(key)).toBeUndefined();
  });
});
