import type { ExamForProfessor, UpdateSettingsBody } from '@codemark/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useExamStatus } from '@/lib/status';
import { formatLjubljanaDateTime, parseLjubljanaDateTime } from './dateTime';
import { settingsFormOf, type SettingsForm } from './settingsForm';

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The settings form of the exam, its two saves (the form, and Close now) and the server's time.
 * The form lives here, not in the section: the section unmounts while the Tasks tab shows.
 */
export function useExamSettings({
  examId,
  professor,
}: {
  examId: string;
  professor: ExamForProfessor | null;
}) {
  const client = useQueryClient();
  const { serverOffsetMs, status } = useExamStatus(examId);
  const [form, setForm] = useState<SettingsForm | null>(null);
  // What the server had when the form last took its values, to tell a field the professor changed
  // from one that only waits for the server's new value.
  const lastServerForm = useRef<SettingsForm | null>(null);
  const pendingSave = useRef<Promise<unknown>>(Promise.resolve());

  /** The server's now. Null until the first exams.status answer: the browser's clock may be wrong. */
  const serverNow = status ? Date.now() + serverOffsetMs : null;

  const initialize = (exam: ExamForProfessor) => {
    lastServerForm.current = settingsFormOf(exam);
    setForm(lastServerForm.current);
  };

  // Another tab or a close by the clock changed the exam: a field the professor hasn't touched takes
  // the server's value, or the form would stay "changed" and Back would ask for no reason. Once the
  // exam is released the server refuses new settings, so those fields follow it whatever was typed.
  useEffect(() => {
    if (!professor || !lastServerForm.current) return;
    const previous = lastServerForm.current;
    const next = settingsFormOf(professor);
    lastServerForm.current = next;
    const released = professor.exam.state === 'released';
    setForm((current) => {
      if (!current) return current;
      const taken = { ...current };
      for (const key of Object.keys(next) as (keyof SettingsForm)[]) {
        const locked = released && ['scale', 'thresholds', 'autocomplete'].includes(key);
        if (locked || sameValue(current[key], previous[key]))
          (taken as Record<string, unknown>)[key] = next[key];
      }
      return sameValue(taken, current) ? current : taken;
    });
  }, [professor]);

  const saved = professor ? settingsFormOf(professor) : null;
  // The form's key order never changes, so comparing JSON compares every field.
  const changed = form !== null && saved !== null && !sameValue(form, saved);

  const update = useMutation({
    mutationKey: ['exam', examId], // pending until the reload in onSuccess is done
    mutationFn: (values: SettingsForm) => {
      if (!professor || !saved) throw new Error('Professor exam data is unavailable');
      const body: UpdateSettingsBody = {};
      if (values.title !== saved.title) body.title = values.title;
      if (values.opensAt !== saved.opensAt) body.opensAt = parseLjubljanaDateTime(values.opensAt);
      if (values.closesAt !== saved.closesAt && values.closesAt) {
        body.closesAt = parseLjubljanaDateTime(values.closesAt);
      }
      if (
        values.scale !== saved.scale ||
        !sameValue(values.thresholds, saved.thresholds) ||
        values.autocomplete !== saved.autocomplete
      ) {
        body.settings = {
          scale: values.scale,
          thresholds: values.thresholds,
          autocomplete: values.autocomplete,
        };
      }
      return api('exams.updateSettings', { params: { examId }, body });
    },
    onSuccess: (summary, sent) => {
      // A past closing time is stored as now: show that, or the form stays "changed" after a save.
      // Not over a closing time typed while the save ran.
      const closesAt = summary.closesAt ? formatLjubljanaDateTime(summary.closesAt) : '';
      setForm((current) =>
        current && current.closesAt === sent.closesAt ? { ...current, closesAt } : current,
      );
      // 'all': the reload also runs when the professor has already left for a page without the exam.
      return client.invalidateQueries({ queryKey: ['exam', examId], refetchType: 'all' });
    },
  });

  const close = useMutation({
    mutationKey: ['exam', examId],
    mutationFn: (closesAt: string) =>
      api('exams.updateSettings', { params: { examId }, body: { closesAt } }),
    onSuccess: (summary, sent) => {
      const closesAt = summary.closesAt ? formatLjubljanaDateTime(summary.closesAt) : '';
      setForm((current) =>
        current && current.closesAt === formatLjubljanaDateTime(sent)
          ? { ...current, closesAt }
          : current,
      );
      return client.invalidateQueries({ queryKey: ['exam', examId], refetchType: 'all' });
    },
  });

  return {
    form,
    setForm,
    initialize,
    changed,
    serverNow,
    update,
    close,
    save: () => {
      if (!form) return;
      pendingSave.current = update.mutateAsync(form);
      pendingSave.current.catch(() => undefined); // the error shows from `update.error`
    },
    /** Close now, at the server's time: the server replaces only a past time with its own now. */
    closeNow: () => {
      if (serverNow === null) return;
      const instant = new Date(serverNow).toISOString();
      setForm((current) => current && { ...current, closesAt: formatLjubljanaDateTime(instant) });
      pendingSave.current = close.mutateAsync(instant);
      pendingSave.current.catch(() => undefined); // the error shows from `close.error`
    },
    /** Ends when the running settings save (or Close now) does, and fails when it fails. */
    waitForSave: () => pendingSave.current,
  };
}
