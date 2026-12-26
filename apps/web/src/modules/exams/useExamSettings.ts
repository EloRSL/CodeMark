import type {
  ExamDetail,
  ExamForProfessor,
  ExamSummary,
  UpdateSettingsBody,
} from '@codemark/contracts';
import { isClosed } from '@/lib/examState';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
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
  // Only for the professor: the student's page polls the status itself.
  const {
    serverOffsetMs,
    status,
    error: statusError,
  } = useExamStatus(examId, { enabled: professor !== null });
  const [form, setForm] = useState<SettingsForm | null>(null);
  // The form without waiting for a render, for the question after the saves of leaving.
  const latestForm = useRef<SettingsForm | null>(null);
  const putForm = (next: SettingsForm) => {
    latestForm.current = next;
    setForm(next);
  };
  // What the server had when the form last took its values, to tell a field the professor changed
  // from one that only waits for the server's new value.
  const lastServerForm = useRef<SettingsForm | null>(null);
  /** How many times the professor changed the form, for what was typed while leaving waited. */
  const edits = useRef(0);
  const pendingSave = useRef<Promise<unknown>>(Promise.resolve());

  /** The server's now. Null until the first exams.status answer: the browser's clock may be wrong. */
  const serverNow = status ? Date.now() + serverOffsetMs : null;

  const initialize = (exam: ExamForProfessor) => {
    lastServerForm.current = settingsFormOf(exam);
    putForm(lastServerForm.current);
  };

  // Another tab or a close by the clock changed the exam: a field the professor hasn't touched takes
  // the server's value, or the form would stay "changed" and Back would ask for no reason. A field the
  // server refuses in the exam's state follows it whatever was typed: the times no longer show, and an
  // unsaved one would make every later save fail.
  useEffect(() => {
    const current = latestForm.current;
    if (!professor || !lastServerForm.current || !current) return;
    const previous = lastServerForm.current;
    const next = settingsFormOf(professor);
    lastServerForm.current = next;
    const { state } = professor.exam;
    const locked = [
      ...(state === 'draft' || state === 'scheduled' ? [] : ['opensAt']),
      ...(isClosed(state) ? ['closesAt'] : []),
      ...(state === 'released' ? ['scale', 'thresholds', 'autocomplete'] : []),
    ];
    const taken = { ...current };
    for (const key of Object.keys(next) as (keyof SettingsForm)[]) {
      if (locked.includes(key) || sameValue(current[key], previous[key]))
        (taken as Record<string, unknown>)[key] = next[key];
    }
    if (!sameValue(taken, current)) putForm(taken);
    // Not on `professor`: a draft save changes it too, and its settings may be older than a save's.
  }, [professor?.exam, professor?.settings]);

  // The exam opened or closed by the clock while the page was open: load its new state.
  useEffect(() => {
    if (status?.state && professor && status.state !== professor.exam.state)
      void client.invalidateQueries({ queryKey: ['exam', examId] });
  }, [status?.state]);

  const saved = professor ? settingsFormOf(professor) : null;
  // The form's key order never changes, so comparing JSON compares every field.
  const changed = form !== null && saved !== null && !sameValue(form, saved);

  // The exam closed while this page was open: reload it, so the page shows it as closed.
  const reloadWhenClosed = (error: Error) => {
    if (error instanceof ApiClientError && error.code === 'EXAM_CLOSED')
      void client.invalidateQueries({ queryKey: ['exam', examId] });
  };

  // What the server stored, before the reload: if the reload fails, the form still compares with it.
  const store = (exam: ExamSummary, settings?: ExamForProfessor['settings']) =>
    client.setQueryData<ExamDetail>(['exam', examId], (cached) =>
      cached?.role === 'professor'
        ? { ...cached, exam, settings: settings ?? cached.settings }
        : cached,
    );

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
      // The server has these now: a field changed back while the save ran counts as changed.
      lastServerForm.current = { ...sent, closesAt };
      if (latestForm.current?.closesAt === sent.closesAt)
        putForm({ ...latestForm.current, closesAt });
      const { scale, thresholds, autocomplete } = sent;
      store(summary, { scale, thresholds, autocomplete });
      // 'all': the reload also runs when the professor has already left for a page without the exam.
      return client.invalidateQueries({ queryKey: ['exam', examId], refetchType: 'all' });
    },
    onError: reloadWhenClosed,
  });

  const close = useMutation({
    mutationKey: ['exam', examId],
    mutationFn: ({ closesAt }: { closesAt: string; shown: string }) =>
      api('exams.updateSettings', { params: { examId }, body: { closesAt } }),
    onSuccess: (summary, sent) => {
      const closesAt = summary.closesAt ? formatLjubljanaDateTime(summary.closesAt) : '';
      if (lastServerForm.current) lastServerForm.current = { ...lastServerForm.current, closesAt };
      // Only now, not at the click: after a failed Close now the next save would close the exam.
      if (latestForm.current?.closesAt === sent.shown) putForm({ ...latestForm.current, closesAt });
      store(summary);
      return client.invalidateQueries({ queryKey: ['exam', examId], refetchType: 'all' });
    },
    onError: reloadWhenClosed,
  });

  const send = (values: SettingsForm) => {
    close.reset(); // its message is about a closing time this save may change
    pendingSave.current = update.mutateAsync(values);
    pendingSave.current.catch(() => undefined); // the error shows from `update.error`
  };

  return {
    form,
    setForm: (next: SettingsForm) => {
      edits.current++;
      putForm(next);
    },
    edits,
    initialize,
    changed,
    /** `changed`, but right after a save too, before the page has rendered. */
    unsaved: () => !sameValue(latestForm.current, lastServerForm.current),
    serverNow,
    /** Why Close now can't be used: no exams.status answer yet, and the request failed. */
    statusError: status ? null : statusError,
    /** One save at a time: leaving waits for the last one only. */
    saving: update.isPending || close.isPending,
    update,
    close,
    save: () => {
      if (form) send(form);
    },
    /** Saves the closing time only: other unsaved settings stay in the form, unsaved. */
    saveClosingTime: () => {
      if (form && saved) send({ ...saved, closesAt: form.closesAt });
    },
    /** Close now, at the server's time: the server replaces only a past time with its own now. */
    closeNow: () => {
      if (serverNow === null || !form) return;
      update.reset();
      pendingSave.current = close.mutateAsync({
        closesAt: new Date(serverNow).toISOString(),
        shown: form.closesAt,
      });
      pendingSave.current.catch(() => undefined); // the error shows from `close.error`
    },
    /** Ends when the running settings save (or Close now) does, and fails when it fails. */
    waitForSave: () => pendingSave.current,
  };
}
