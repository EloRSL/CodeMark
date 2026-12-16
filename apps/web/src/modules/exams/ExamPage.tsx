import type { ExamContent, ExamDetail, Task, UpdateSettingsBody } from '@codemark/contracts';
import { endpoints, LIMITS } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useMatch, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { api, ApiClientError, errorKey, NetworkError } from '@/lib/api';
import { formatLjubljanaDateTime, parseLjubljanaDateTime } from './dateTime';
import { ExamSettingsSection, settingsFormOf, type SettingsForm } from './ExamSettingsSection';
import { ExamVersionsSection } from './ExamVersionsSection';
import { TaskEditor, type TimeUnit } from './TaskEditor';
import { StudentExamPage } from '@/modules/student/StudentExamPage';

function defaultTask(title: string): Task {
  return {
    id: crypto.randomUUID(),
    title,
    instructions: '',
    tips: '',
    starterCode: '',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [
      {
        id: crypto.randomUUID(),
        name: 'Correctness',
        description: '',
        maxPoints: 1,
        kind: 'ai',
      },
    ],
    tests: [],
  };
}

export function ExamPage() {
  const { examId = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });
  // All state lives here, not in the sections: the editor unmounts while the preview shows.
  const [draft, setDraft] = useState<ExamContent | null>(null);
  const isPreviewRoute = useMatch('/exams/:examId/preview') !== null;
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [settingsForm, setSettingsForm] = useState<SettingsForm | null>(null);
  const [timeUnit, setTimeUnit] = useState<TimeUnit>('milliseconds');
  const initializedExamId = useRef<string | null>(null);
  const savedDraftJson = useRef<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [savedDraftJsonForFeedback, setSavedDraftJsonForFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (detail.data?.role === 'professor' && initializedExamId.current !== examId) {
      initializedExamId.current = examId;
      savedDraftJson.current = JSON.stringify(detail.data.draft);
      setSavedDraftJsonForFeedback(savedDraftJson.current);
      setDraft(detail.data.draft);
      setActiveTaskId(detail.data.draft.tasks[0]?.id ?? null);
      setSettingsForm(settingsFormOf(detail.data));
    }
  }, [detail.data, examId]);

  // Released here or in another tab: the server refuses new settings, and their fields are locked.
  useEffect(() => {
    if (detail.data?.role !== 'professor' || detail.data.exam.state !== 'released') return;
    const { scale, thresholds, autocomplete } = settingsFormOf(detail.data);
    setSettingsForm((form) => form && { ...form, scale, thresholds, autocomplete });
  }, [detail.data]);

  const state = detail.data?.exam.state;
  const closed = state === 'closed' || state === 'released';
  const save = useMutation({
    mutationFn: (content: ExamContent) =>
      api('exams.saveDraft', { params: { examId }, body: content }),
    // The exam closed while this page was open: reload it, so leaving no longer tries to save.
    onError: (error) => {
      if (!closed && error instanceof ApiClientError && error.code === 'EXAM_CLOSED')
        void client.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });
  const publish = useMutation({
    mutationFn: () => api('exams.publish', { params: { examId } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const version = useMutation({
    mutationFn: () => api('exams.newVersion', { params: { examId }, body: { note } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const updateTaskAdjustment = useMutation({
    mutationFn: (values: { taskId: string; removed: boolean; keepAsBonus: boolean }) =>
      api('exams.adjustTask', {
        params: { examId, taskId: values.taskId },
        body: { removed: values.removed, keepAsBonus: values.keepAsBonus },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const updateSettings = useMutation({
    mutationFn: (form: SettingsForm) => {
      if (detail.data?.role !== 'professor') throw new Error('Professor exam data is unavailable');
      const saved = settingsFormOf(detail.data);
      const body: UpdateSettingsBody = {};
      if (form.title !== saved.title) body.title = form.title;
      if (form.opensAt !== saved.opensAt) body.opensAt = parseLjubljanaDateTime(form.opensAt);
      if (form.closesAt !== saved.closesAt && form.closesAt) {
        body.closesAt = parseLjubljanaDateTime(form.closesAt);
      }
      if (
        form.scale !== saved.scale ||
        JSON.stringify(form.thresholds) !== JSON.stringify(saved.thresholds) ||
        form.autocomplete !== saved.autocomplete
      ) {
        body.settings = {
          scale: form.scale,
          thresholds: form.thresholds,
          autocomplete: form.autocomplete,
        };
      }
      return api('exams.updateSettings', { params: { examId }, body });
    },
    onSuccess: (summary, sent) => {
      // A past closing time is stored as now: show that, or the form stays "changed" after a save.
      // Not over a closing time typed while the save ran.
      const closesAt = summary.closesAt ? formatLjubljanaDateTime(summary.closesAt) : '';
      setSettingsForm(
        (form) => form && (form.closesAt === sent.closesAt ? { ...form, closesAt } : form),
      );
      return client.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });
  const closeNow = useMutation({
    mutationFn: (closesAt: string) =>
      api('exams.updateSettings', { params: { examId }, body: { closesAt } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const persistDraft = useCallback(
    (content: ExamContent) => {
      const contentJson = JSON.stringify(content);
      const operation = saveQueue.current.then(async () => {
        if (savedDraftJson.current === contentJson) return;
        await save.mutateAsync(content);
        savedDraftJson.current = contentJson;
        setSavedDraftJsonForFeedback(contentJson);
        const refreshError = client.getQueryState(['exam', examId])?.error;
        // An exams.get still running may have read the draft before this save, and after a failed one
        // the rest of the exam may be old. Start it again before setQueryData clears its error.
        void client.refetchQueries({
          queryKey: ['exam', examId],
          predicate: ({ state }) => state.fetchStatus === 'fetching' || state.status === 'error',
        });
        if (
          refreshError &&
          !(refreshError instanceof NetworkError) &&
          !(refreshError instanceof ApiClientError && refreshError.status >= 500)
        ) {
          return;
        }
        // The page fills its draft from this cache when it opens again.
        client.setQueryData<ExamDetail>(['exam', examId], (cached) =>
          cached?.role === 'professor' ? { ...cached, draft: content } : cached,
        );
      });
      saveQueue.current = operation.catch(() => undefined);
      return operation;
    },
    [client, examId, save.mutateAsync],
  );

  useEffect(() => {
    if (!draft || isPreviewRoute || initializedExamId.current !== examId) return;
    if (JSON.stringify(draft) === savedDraftJson.current) return;
    const timer = window.setTimeout(() => {
      void persistDraft(draft).catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [draft, examId, isPreviewRoute, persistDraft]);

  useEffect(() => {
    if (!draft || initializedExamId.current !== examId) return;
    const draftJson = JSON.stringify(draft);
    const professorDetail = detail.data?.role === 'professor' ? detail.data : null;
    const settingsChanged =
      settingsForm !== null &&
      professorDetail !== null &&
      JSON.stringify(settingsForm) !== JSON.stringify(settingsFormOf(professorDetail));
    const draftChanged = draftJson !== savedDraftJson.current;
    const saveDraftPath = endpoints['exams.saveDraft'].path.replace(
      ':examId',
      encodeURIComponent(examId),
    );
    const saveOnExit = () => {
      if (!draftChanged) return;
      void fetch(`/api${saveDraftPath}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: draftJson,
        keepalive: true,
      }).catch(() => undefined);
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (draftChanged || settingsChanged) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', saveOnExit);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', saveOnExit);
    };
  }, [draft, examId, settingsForm, detail.data]);

  if (detail.isLoading) return <p>{t('common.loading')}</p>;

  const transientError =
    detail.error instanceof NetworkError ||
    (detail.error instanceof ApiClientError && detail.error.status >= 500);

  if (detail.data?.role === 'student') {
    const accessDenied = detail.isError && !transientError;

    return (
      <>
        {detail.isError && (
          <div role="alert" className="text-destructive">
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

  if (!detail.data || detail.data.role !== 'professor') return null;

  const professor = detail.data;
  if (isPreviewRoute)
    return (
      <>
        {detail.isError && (
          <p role="alert" className="text-destructive">
            {t(errorKey(detail.error))}
          </p>
        )}
        <Outlet context={draft} />
      </>
    );
  // The form's key order never changes, so comparing JSON compares every field.
  const settingsChanged =
    settingsForm !== null &&
    JSON.stringify(settingsForm) !== JSON.stringify(settingsFormOf(professor));
  const draftChanged = draft !== null && JSON.stringify(draft) !== savedDraftJson.current;
  const leaveTo = (path: string) => {
    const question = closed ? 'exams.unsavedChangesClosedConfirm' : 'exams.unsavedChangesConfirm';
    if ((settingsChanged || draftChanged) && !window.confirm(t(question))) return;
    // No draft save once the exam closes: exams.saveDraft then answers EXAM_CLOSED.
    if (draft && !closed) {
      void persistDraft(draft).then(
        () => navigate(path),
        () => undefined,
      );
      return;
    }
    navigate(path);
  };

  const publishDraft = () => {
    if (!draft) return;
    void persistDraft(draft).then(
      () => publish.mutate(),
      () => undefined,
    );
  };

  const publishVersion = () => {
    if (!draft) return;
    void persistDraft(draft).then(
      () => version.mutate(),
      () => undefined,
    );
  };

  const activeIndex = draft ? draft.tasks.findIndex((task) => task.id === activeTaskId) : -1;
  const activeTask = draft?.tasks[activeIndex];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {detail.isError && (
        <p role="alert" className="text-destructive">
          {t(errorKey(detail.error))}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => leaveTo('/')}>
            {t('exams.back')}
          </Button>
          <div>
            <h1 className="text-2xl font-semibold">{professor.exam.title}</h1>
            <p className="text-sm text-muted-foreground">
              {t('exams.joinCode')}: <code className="font-semibold">{professor.joinCode}</code>
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={!draft}
            onClick={() => {
              if (!draft) return;
              void persistDraft(draft).then(
                () => navigate('preview'),
                () => undefined,
              );
            }}
          >
            {t('exams.preview')}
          </Button>
          {professor.exam.state !== 'draft' && (
            <Button variant="outline" onClick={() => leaveTo('students')}>
              {t('accounts.members.open')}
            </Button>
          )}
          {closed && (
            <Button variant="outline" onClick={() => leaveTo('review')}>
              {t('review.open')}
            </Button>
          )}
          {professor.exam.state === 'draft' && (
            <Button onClick={publishDraft} disabled={publish.isPending || save.isPending}>
              {t('exams.publish')}
            </Button>
          )}
        </div>
      </div>
      {(publish.isError || version.isError || updateTaskAdjustment.isError) && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900"
        >
          {t(errorKey(publish.error ?? version.error ?? updateTaskAdjustment.error!))}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-6">
          {settingsForm && (
            <ExamSettingsSection
              exam={professor.exam}
              form={settingsForm}
              onFormChange={setSettingsForm}
              changed={settingsChanged}
              onSave={() => updateSettings.mutate(settingsForm)}
              onCloseNow={() => {
                const instant = new Date().toISOString();
                setSettingsForm({ ...settingsForm, closesAt: formatLjubljanaDateTime(instant) });
                closeNow.mutate(instant);
              }}
              saveFeedback={updateSettings}
              closeNowFeedback={closeNow}
            />
          )}
          {professor.exam.state !== 'draft' && (
            <ExamVersionsSection
              examId={examId}
              professor={professor}
              note={note}
              onNoteChange={setNote}
              newVersionDisabled={version.isPending || save.isPending}
              onNewVersion={publishVersion}
              onAdjustTask={(values) => updateTaskAdjustment.mutate(values)}
            />
          )}
          {draft && (
            <div className="space-y-4">
              {activeTask && (
                <TaskEditor
                  key={activeTask.id}
                  task={activeTask}
                  number={activeIndex + 1}
                  timeUnit={timeUnit}
                  onTimeUnitChange={setTimeUnit}
                  onChange={(task) =>
                    setDraft({
                      ...draft,
                      tasks: draft.tasks.map((item, i) => (i === activeIndex ? task : item)),
                    })
                  }
                  onRemove={() => {
                    const remaining = draft.tasks.filter((_, i) => i !== activeIndex);
                    setDraft({ ...draft, tasks: remaining });
                    setActiveTaskId(
                      remaining[Math.min(activeIndex, remaining.length - 1)]?.id ?? null,
                    );
                  }}
                />
              )}
              <Button
                onClick={() => {
                  void persistDraft(draft).catch(() => undefined);
                }}
                disabled={save.isPending}
              >
                {t('exams.saveDraft')}
              </Button>
              {save.isError && (
                <p
                  role="alert"
                  className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900"
                >
                  {t(errorKey(save.error))}
                </p>
              )}
              {save.isSuccess && JSON.stringify(draft) === savedDraftJsonForFeedback && (
                <p
                  role="status"
                  className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
                >
                  {t('exams.saveSuccess')}
                </p>
              )}
            </div>
          )}
        </div>
        {draft && (
          <aside className="space-y-3 rounded border p-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <h2 className="font-medium">{t('exams.tasks')}</h2>
            <div role="tablist" aria-label={t('exams.tasks')} className="space-y-2">
              {draft.tasks.map((task, taskIndex) => (
                <Button
                  key={task.id}
                  type="button"
                  role="tab"
                  aria-selected={task.id === activeTaskId}
                  variant={task.id === activeTaskId ? 'secondary' : 'outline'}
                  className="h-auto min-h-9 w-full justify-start whitespace-normal text-left"
                  onClick={() => setActiveTaskId(task.id)}
                >
                  {task.title || `${t('exams.task')} ${taskIndex + 1}`}
                </Button>
              ))}
            </div>
            {draft.tasks.length < LIMITS.tasksPerExam && (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  const task = defaultTask(
                    t('exams.defaultTaskTitle', { number: draft.tasks.length + 1 }),
                  );
                  setDraft({ ...draft, tasks: [...draft.tasks, task] });
                  setActiveTaskId(task.id);
                }}
              >
                {t('exams.addTask')}
              </Button>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
