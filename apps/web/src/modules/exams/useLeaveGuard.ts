import { endpoints, type ExamContent } from '@codemark/contracts';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { matchPath, useBlocker } from 'react-router';

/**
 * Every way of leaving the editor (its Back, Students and Review, the browser's Back, closing the
 * tab) asks about unsaved changes and saves the draft first; the preview is part of the page. While
 * a save runs, leaving also waits and saves again, for a change undone while that save ran.
 */
export function useLeaveGuard({
  examId,
  draft,
  initialized,
  draftChanged,
  settingsChanged,
  settingsSaving,
  waitForSettingsSave,
  saving,
  closed,
  persistDraft,
}: {
  examId: string;
  draft: ExamContent | null;
  initialized: boolean;
  draftChanged: boolean;
  settingsChanged: boolean;
  /** A settings save is running: leaving waits for it, and the question says it still completes. */
  settingsSaving: boolean;
  /** Ends when the running settings save does, and fails when it fails. */
  waitForSettingsSave: () => Promise<unknown>;
  saving: boolean;
  closed: boolean;
  persistDraft: (content: ExamContent) => Promise<void>;
}) {
  const { t } = useTranslation();
  // What the professor typed while a save ran, for the save that follows it.
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const blocker = useBlocker(
    ({ nextLocation }) =>
      (draftChanged || settingsChanged || saving || settingsSaving) &&
      !['/exams/:examId', '/exams/:examId/preview'].some(
        (path) => matchPath(path, nextLocation.pathname)?.params.examId === examId,
      ),
  );
  /** False when the professor is asked and says no. */
  const askToLeave = () => {
    const question = closed ? 'exams.unsavedChangesClosedConfirm' : 'exams.unsavedChangesConfirm';
    const note = settingsSaving ? ` ${t('exams.unsavedChangesSettingsSaving')}` : '';
    return !(draftChanged || settingsChanged) || window.confirm(`${t(question)}${note}`);
  };
  // No draft save once the exam closes: exams.saveDraft then answers EXAM_CLOSED. A failed save
  // keeps the professor here, with its error.
  const savesBeforeLeaving = async () => {
    if (settingsSaving) await waitForSettingsSave();
    if (!draft || closed) return;
    let saved = draft;
    await persistDraft(saved);
    while (latestDraft.current && latestDraft.current !== saved) {
      saved = latestDraft.current;
      await persistDraft(saved);
    }
  };
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!askToLeave()) return blocker.reset();
    void savesBeforeLeaving().then(blocker.proceed, blocker.reset);
  }, [blocker.state]); // only when a navigation is stopped, with the values it was stopped with

  useEffect(() => {
    if (!draft || !initialized) return;
    const draftJson = JSON.stringify(draft);
    const saveDraftPath = endpoints['exams.saveDraft'].path.replace(
      ':examId',
      encodeURIComponent(examId),
    );
    // A closing page can't show an error, so a failed save goes to the console (G21). The browser
    // refuses a keepalive body over 64 KiB: then only the save started by beforeunload can help, if
    // it finishes while the browser asks.
    const saveOnExit = () => {
      if (!draftChanged || closed) return;
      void fetch(`/api${saveDraftPath}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: draftJson,
        keepalive: true,
      }).then(
        (response) => {
          if (!response.ok) console.error('Saving the draft on leaving failed', response.status);
        },
        (error: unknown) => console.error('Saving the draft on leaving failed', error),
      );
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (draftChanged || settingsChanged) {
        event.preventDefault();
        event.returnValue = '';
      }
      // Saved while the browser asks: if the professor stays, the page shows how the save went.
      if (draftChanged && !closed) void persistDraft(draft).catch(() => undefined);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', saveOnExit);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', saveOnExit);
    };
  }, [draft, examId, initialized, draftChanged, settingsChanged, closed, persistDraft]);
  return { askToLeave, savesBeforeLeaving };
}
