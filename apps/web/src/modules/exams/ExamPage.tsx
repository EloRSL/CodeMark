import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isClosed } from '@/lib/examState';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useMatch, useParams } from 'react-router';
import { HeaderSlot, useSignOutGuard } from '@/components/ui/app-header';
import { api, ApiClientError, errorKey, NetworkError } from '@/lib/api';
import { usePageTitle } from '@/lib/pageTitle';
import { StudentExamPage } from '@/modules/student/StudentExamPage';
import { ExamEditor, type ExamTab } from './ExamEditor';
import type { AdjustmentChange } from './ExamVersionsSection';
import type { TimeUnit } from './TaskEditor';
import { useDraftSaving } from './useDraftSaving';
import { useExamSettings } from './useExamSettings';
import { useLeaveGuard } from './useLeaveGuard';

export function ExamPage() {
  const { examId = '' } = useParams();
  const { t } = useTranslation();
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });
  const isPreviewRoute = useMatch('/exams/:examId/preview') !== null;
  const professorDetail = detail.data?.role === 'professor' ? detail.data : null;
  const state = detail.data?.exam.state;
  const closed = isClosed(state);
  // All state lives in these hooks, not in the sections: the editor unmounts while the preview shows.
  const drafting = useDraftSaving({ examId, autosave: !isPreviewRoute && !closed });
  const settings = useExamSettings({ examId, professor: professorDetail });
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Null until the professor picks one: a published exam opens on its overview.
  const [tab, setTab] = useState<ExamTab | null>(null);
  const [timeUnit, setTimeUnit] = useState<TimeUnit>('milliseconds');
  // A page opened again while a draft or settings save of this exam still runs (on the page closed
  // before) fills its form only after that save, or it would show and later save the old values.
  const savesRunning = useIsMutating({ mutationKey: ['exam', examId] });
  const { draft, initialize, initialized, persistDraft, draftChanged, save, saveError } = drafting;

  useEffect(() => {
    if (!professorDetail || savesRunning > 0) return;
    const { tasks } = professorDetail.draft;
    if (!initialized) {
      initialize(professorDetail);
      setActiveTaskId(tasks[0]?.id ?? null);
      settings.initialize(professorDetail);
      // set once: an exam that isn't open yet starts on its tasks, and stays there when it opens
      if (professorDetail.exam.state === 'scheduled') setTab('tasks');
    } else if (
      !drafting.edited &&
      (professorDetail.draftRev > (drafting.rev.current ?? 0) ||
        (closed && drafting.unsure && !detail.isError))
    ) {
      // Saved in another tab or by someone else, and nothing was changed here. Or no save can tell any
      // more which draft the server has, because the exam closed: this one is it,
      // unless the reload failed (a settings save marks the exam closed beside the old draft).
      initialize(professorDetail);
      setActiveTaskId((id) => (tasks.some((task) => task.id === id) ? id : (tasks[0]?.id ?? null)));
    }
  }, [
    professorDetail,
    savesRunning,
    initialized,
    drafting.edited,
    closed,
    drafting.unsure,
    detail.isError,
  ]);

  const publish = useMutation({
    mutationFn: () => api('exams.publish', { params: { examId } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const version = useMutation({
    mutationFn: (sent: string) =>
      api('exams.newVersion', { params: { examId }, body: { note: sent } }),
    onSuccess: (_, sent) => {
      setNote((current) => (current === sent ? '' : current)); // not a note typed meanwhile
      return client.invalidateQueries({ queryKey: ['exam', examId] });
    },
    // The exam closed while this page was open: reload it, so the page shows it as closed.
    onError: (error) => {
      if (error instanceof ApiClientError && error.code === 'EXAM_CLOSED')
        void client.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });
  const updateTaskAdjustment = useMutation({
    // with a criterionId, only that criterion of the task (S50)
    mutationFn: ({ taskId, criterionId, ...body }: AdjustmentChange): Promise<unknown> =>
      criterionId
        ? api('exams.adjustCriterion', { params: { examId, taskId, criterionId }, body })
        : api('exams.adjustTask', { params: { examId, taskId }, body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });

  // The last Publish, New version or change of a published task: leaving waits for it.
  // Running from the click, not from its request: Publish and New version save the draft first.
  const actions = useRef(new Set<Promise<unknown>>());
  const [actionsRunning, setActionsRunning] = useState(0);
  const run = (started: Promise<unknown>) => {
    actions.current.add(started);
    setActionsRunning(actions.current.size);
    // the error shows from its mutation, or from the draft save
    void started
      .catch(() => undefined)
      .finally(() => {
        actions.current.delete(started);
        setActionsRunning(actions.current.size);
      });
  };

  const leaveGuard = useLeaveGuard({
    examId,
    draft,
    initialized,
    draftChanged,
    settingsChanged: settings.changed,
    settingsEdits: settings.edits,
    settingsUnsaved: settings.unsaved,
    settingsSaving: settings.saving,
    waitForSettingsSave: settings.waitForSave,
    saving: save.isPending,
    actionRunning: actionsRunning > 0,
    waitForActions: () => Promise.all(actions.current),
    closed,
    conflict: drafting.conflict,
    persistDraft,
    draftRev: drafting.rev,
    closingDraft: drafting.closingDraft,
  });
  // Signing out reloads the page, so the router never sees it: the same question and saves come first.
  useSignOutGuard(async () => {
    if (!initialized) return true;
    if (!leaveGuard.askToLeave()) return false;
    try {
      return await leaveGuard.savesBeforeLeaving();
    } catch {
      // Without a session, or with a task the server refuses, no save works: signing out must.
      return window.confirm(t('exams.signOutUnsavedConfirm'));
    }
  });

  usePageTitle(isPreviewRoute && t('exams.preview'), detail.data?.exam.title);

  if (detail.isLoading) return <p>{t('common.loading')}</p>;

  const transientError =
    detail.error instanceof NetworkError ||
    (detail.error instanceof ApiClientError && detail.error.status >= 500);

  if (detail.data?.role === 'student') {
    const accessDenied = detail.isError && !transientError;

    return (
      <>
        {detail.isError && (
          <div role="alert" className="mb-4 text-destructive sm:mb-6">
            <p>{t(errorKey(detail.error))}</p>
            {transientError && <p>{t('student.statusOutdated')}</p>}
          </div>
        )}

        <div hidden={accessDenied}>
          <StudentExamPage
            detail={detail.data}
            showStatusError={!detail.isError}
            detailError={detail.error}
          />{' '}
        </div>
      </>
    );
  }

  if (detail.isError && (!detail.data || !transientError))
    return (
      <p role="alert" className="text-destructive">
        {t(errorKey(detail.error))}
      </p>
    );

  if (!professorDetail) return null;
  if (!draft && savesRunning > 0) return <p>{t('common.loading')}</p>;

  if (isPreviewRoute)
    return (
      <>
        {detail.isError && (
          <p role="alert" className="text-destructive">
            {t(errorKey(detail.error))}
          </p>
        )}
        {/* Leaving from the preview waits for the saves too; a failed one keeps the professor here. */}
        {[saveError, settings.update.error, settings.close.error].map(
          (error, index) =>
            error && (
              <p key={index} role="alert" className="text-destructive">
                {t(errorKey(error))}
              </p>
            ),
        )}
        <HeaderSlot
          back={`/exams/${encodeURIComponent(examId)}`}
          title={professorDetail.exam.title}
        />
        {/* the draft is null only until the effect above has filled it in */}
        <Outlet context={draft ?? professorDetail.draft} />
      </>
    );

  const publishDraft = () => {
    if (!draft) return;
    run(persistDraft(draft, true).then(() => publish.mutateAsync()));
  };

  const publishVersion = () => {
    if (!draft) return;
    run(persistDraft(draft, true).then(() => version.mutateAsync(note)));
  };

  const errors = [
    detail.isError ? detail.error : null,
    publish.error,
    version.error,
    updateTaskAdjustment.error,
    saveError,
    settings.update.error,
    settings.close.error,
    settings.statusError,
  ].filter((error): error is Error => error !== null);

  return (
    <ExamEditor
      examId={examId}
      professor={professorDetail}
      tab={tab ?? (professorDetail.exam.state === 'draft' ? 'tasks' : 'overview')}
      onTabChange={setTab}
      drafting={drafting}
      settings={settings}
      closed={closed}
      activeTaskId={activeTaskId}
      onActiveTaskChange={setActiveTaskId}
      timeUnit={timeUnit}
      onTimeUnitChange={setTimeUnit}
      note={note}
      onNoteChange={setNote}
      publishing={publish.isPending}
      versioning={version.isPending}
      adjusting={updateTaskAdjustment.isPending}
      errors={errors}
      onPublish={publishDraft}
      onNewVersion={publishVersion}
      onAdjustTask={(values) => run(updateTaskAdjustment.mutateAsync(values))}
    />
  );
}
