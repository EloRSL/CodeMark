// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSavedCode, savedCodeKey, useCodeAutosave } from './useCodeAutosave';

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
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { result } = renderHook(() => useCodeAutosave(key, 'print(3)'));
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe('failed');
  });
});
