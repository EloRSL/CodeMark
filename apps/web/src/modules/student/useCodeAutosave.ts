import { useEffect, useRef, useState } from 'react';

const SAVE_EVERY_MS = 5000; // S14

/**
 * The user is part of the key, so on a shared computer the next student's page doesn't load this
 * code. It stays readable in the browser until forgetSavedCode removes it.
 */
export function savedCodeKey(examId: string, taskId: string, userId: string): string {
  return `exam:${examId}:task:${taskId}:${userId}`;
}

let readFailureLogged = false; // the page reads on every render, the countdown's included

export function loadSavedCode(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch (error: unknown) {
    if (!readFailureLogged) console.error(error); // the next save fails too, and the page says so (G21)
    readFailureLogged = true;
    return undefined;
  }
}

/** Removes saved code that is no longer needed, as after finishing the exam (S53). */
export function forgetSavedCode(keys: readonly string[]) {
  try {
    for (const key of keys) localStorage.removeItem(key);
  } catch (error: unknown) {
    console.error(error); // blocked storage: nothing was saved there either
  }
}

/**
 * Saves the code typed in this tab in the browser every 5 seconds, and when the page or the task
 * goes away (S14). Each change once: another tab's newer code stays. Returns when it last saved,
 * 'failed', or null before the first save.
 */
export function useCodeAutosave(key: string, code: string | undefined) {
  const [saved, setSaved] = useState<number | 'failed' | null>(null);
  const latest = useRef(code);
  useEffect(() => {
    latest.current = code;
  }, [code]);

  useEffect(() => {
    // another tab removed it, as when the student finished there: don't write it back
    // shortcut: a save between the removal and its event, or a key this tab never wrote, still writes
    // it back; a 'finished' marker in storage would close that if the keys must go (#191 question)
    let forgotten = false;
    let written: string | undefined; // what this tab saved last
    const onStorage = (event: StorageEvent) => {
      if (event.key === key && event.newValue === null) forgotten = true;
    };
    const save = () => {
      const value = latest.current;
      if (value === undefined || forgotten) return; // nothing typed: keep what is stored
      try {
        if (localStorage.getItem(key) === value) {
          setSaved((last) => (last === 'failed' ? Date.now() : last)); // e.g. undone back to it
          written = value;
          return;
        }
        if (value === written) return; // saved already, so another tab changed it since
        localStorage.setItem(key, value);
        written = value;
        setSaved(Date.now());
      } catch (error: unknown) {
        console.error(error);
        setSaved('failed');
      }
    };
    const timer = setInterval(save, SAVE_EVERY_MS);
    window.addEventListener('pagehide', save);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('storage', onStorage);
      save();
    };
  }, [key]);

  return saved;
}
