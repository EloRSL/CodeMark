import { endpoints, type ExamContent } from '@codemark/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { matchPath, useBlocker } from 'react-router';
import { ME_QUERY_KEY } from '@/lib/me';

/**
 * Every way of leaving the editor (its Back, Students and Review, the browser's Back, closing the
 * tab) asks about unsaved changes and saves the draft first; the preview is part of the page. While
 * a save runs, leaving also waits and saves again, for a change undone while that save ran. It waits
 * for a running Publish, New version or change of a published task too.
 */
export function useLeaveGuard({
  examId,
  draft,
  initialized,
  draftChanged,
  settingsChanged,
  settingsEdits,
  settingsUnsaved,
  settingsSaving,
  waitForSettingsSave,
  saving,
  actionRunning,
  waitForAction,
  closed,
  persistDraft,
}: {
  examId: string;
  draft: ExamContent | null;
  initialized: boolean;
  draftChanged: boolean;
  settingsChanged: boolean;
  /** Counts the professor's changes of the settings form. */
  settingsEdits: RefObject<number>;
  /** Whether the form differs from what the server has now, not at the last render. */
  settingsUnsaved: () => boolean;
  /** A settings save is running: leaving waits for it, and the question says it still completes. */
  settingsSaving: boolean;
  /** Ends when the running settings save does, and fails when it fails. */
  waitForSettingsSave: () => Promise<unknown>;
  saving: boolean;
  /** Publish, New version or a change of a published task is running. */
  actionRunning: boolean;
  /** Ends when that one does, and fails when it fails. */
  waitForAction: () => Promise<unknown>;
  closed: boolean;
  persistDraft: (content: ExamContent) => Promise<void>;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  // What the professor typed while a save ran, for the save that follows it.
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const blocker = useBlocker(
    ({ nextLocation }) =>
      (draftChanged || settingsChanged || saving || settingsSaving || actionRunning) &&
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
  /**
   * Ends with true when the page may be left. A failed save rejects and keeps the professor here,
   * with its error. No draft save once the exam closes: exams.saveDraft then answers EXAM_CLOSED.
   */
  const savesBeforeLeaving = async () => {
    const editsAsked = settingsEdits.current;
    if (actionRunning) await waitForAction();
    // when it fails, the tasks are saved first
    const settingsSave = settingsSaving ? waitForSettingsSave() : null;
    await settingsSave?.catch(() => undefined);
    if (draft && !closed) {
      let saved = draft;
      await persistDraft(saved);
      while (latestDraft.current && latestDraft.current !== saved) {
        saved = latestDraft.current;
        await persistDraft(saved);
      }
    }
    await settingsSave;
    // Settings the question before the saves didn't know about: typed while they ran, or changed back
    // to the old value while that one was being replaced.
    const notAsked = !settingsChanged || settingsEdits.current !== editsAsked;
    return !(notAsked && settingsUnsaved()) || window.confirm(t('exams.unsavedChangesConfirm'));
  };
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!askToLeave()) return blocker.reset();
    void savesBeforeLeaving().then(
      (leave) => (leave ? blocker.proceed() : blocker.reset()),
      blocker.reset,
    );
  }, [blocker.state]); // only when a navigation is stopped, with the values it was stopped with

  useEffect(() => {
    if (!draft || !initialized) return;
    const draftJson = JSON.stringify(draft);
    const saveDraftPath = endpoints['exams.saveDraft'].path.replace(
      ':examId',
      encodeURIComponent(examId),
    );
    // A save still running holds an older draft, so a change undone meanwhile must be sent too.
    const draftUnsaved = (draftChanged || saving) && !closed;
    // A closing page can't show an error, so a failed save goes to the console (G21). The browser
    // refuses a keepalive body over 64 KiB: then only the save started by beforeunload can help, if
    // it finishes while the browser asks.
    const saveOnExit = () => {
      if (!draftUnsaved) return;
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
      if (client.getQueryData(ME_QUERY_KEY) === null) return; // signed out: the page has asked already
      if (draftChanged || settingsChanged || saving || settingsSaving || actionRunning) {
        event.preventDefault();
        event.returnValue = '';
      }
      // Saved while the browser asks: if the professor stays, the page shows how the save went.
      if (draftUnsaved) void persistDraft(draft).catch(() => undefined);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', saveOnExit);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', saveOnExit);
    };
  }, [
    draft,
    examId,
    initialized,
    draftChanged,
    settingsChanged,
    saving,
    settingsSaving,
    actionRunning,
    closed,
    persistDraft,
  ]);
  return { askToLeave, savesBeforeLeaving };
}
