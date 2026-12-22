import { useEffect, useRef, useState } from 'react';

const SAVE_EVERY_MS = 5000; // S14

/**
 * The user is part of the key, so on a shared computer the next student doesn't get this code.
 */
export function savedCodeKey(examId: string, taskId: string, userId: string): string {
  return `exam:${examId}:task:${taskId}:${userId}`;
}

export function loadSavedCode(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch (error: unknown) {
    console.error(error); // the next save fails too, and the page says so (G21)
    return undefined;
  }
}

/**
 * Saves the typed code in the browser every 5 seconds, and when the page or the task goes away
 * (S14). Returns when it last saved, 'failed', or null before the first save.
 */
export function useCodeAutosave(key: string, code: string | undefined) {
  const [saved, setSaved] = useState<number | 'failed' | null>(null);
  const latest = useRef(code);
  useEffect(() => {
    latest.current = code;
  }, [code]);

  useEffect(() => {
    const save = () => {
      const value = latest.current;
      if (value === undefined) return; // nothing typed: keep what is stored
      try {
        if (localStorage.getItem(key) === value) return;
        localStorage.setItem(key, value);
        setSaved(Date.now());
      } catch (error: unknown) {
        console.error(error);
        setSaved('failed');
      }
    };
    const timer = setInterval(save, SAVE_EVERY_MS);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [key]);

  return saved;
}
