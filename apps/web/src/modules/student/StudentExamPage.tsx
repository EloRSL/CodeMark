import type {
  ExamDetail,
  ExamForStudent,
  MySubmissionsResponse,
  Notice,
} from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { api, ApiClientError, errorKey, NetworkError } from '@/lib/api';
import { useExamStatus } from '@/lib/status';
import { StudentTaskPanel } from './StudentTaskPanel';
import { TaskNav } from './TaskNav';
import { useCountdown } from './useCountdown';
import { FinishedExam, FinishExam } from './FinishExam';
import type { TestRun } from './PublicTests';
import { useLateDecisions } from './useLateDecisions';
import { forgetSavedCode, loadSavedCode, savedCodeKey } from './useCodeAutosave';
import { formatExamDateTime } from '@/modules/exams/dateTime';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ME_QUERY_KEY, useMe } from '@/lib/me';
import { Link } from 'react-router';
import { cn } from 'cn';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  // 47:12 as in Figma A3; the hours show only when there are some
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return (hours > 0 ? [hours, minutes, seconds] : [minutes, seconds])
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export function StudentExamPage({
  detail,
  showStatusError = true,
  detailError = null,
}: {
  detail: ExamForStudent;
  showStatusError?: boolean;
  detailError?: Error | null;
}) {
  const { t, i18n } = useTranslation();
  const { exam, view, autocomplete } = detail;
  const queryClient = useQueryClient();
  const { me, error: identityError } = useMe();
  const [identityCheck, setIdentityCheck] = useState<'idle' | 'offline' | 'pending' | 'blocked'>(
    'idle',
  );
  const [taskChange, setTaskChange] = useState<{
    examId: string;
    notice: Extract<Notice, { kind: 'task_changed' }>;
  } | null>(null);

  const taskChangedNotice = taskChange?.examId === exam.id ? taskChange.notice : null;

  const { status, serverOffsetMs, error, refresh } = useExamStatus(exam.id, {
    onNotice: (notice) => {
      if (notice.kind === 'task_changed') {
        setTaskChange({ examId: exam.id, notice });
      }
      if (notice.kind === 'late_decision') {
        void queryClient.invalidateQueries({ queryKey: ['late-decisions', exam.id] });
      }
    },
  });
  // by user, exam and task, so nobody sees another's code
  const [codes, setCodes] = useState<Record<string, string>>({});
  // the last public test run of each task, only for the finish overview: nothing stores it
  const [testRuns, setTestRuns] = useState<Record<string, TestRun>>({});
  const [sending, setSending] = useState(0);
  // by storage key: a task whose code the browser couldn't save, shown once above every task (S14)
  const [saveFailed, setSaveFailed] = useState<Record<string, boolean>>({});
  const onSaveFailedChange = useCallback(
    (key: string, failed: boolean) =>
      setSaveFailed((all) => (Boolean(all[key]) === failed ? all : { ...all, [key]: failed })),
    [],
  );
  const [finished, setFinished] = useState<{ key: string; at: string } | null>(null);
  const statusFailed = useRef(false);
  const picker = useRef<HTMLButtonElement>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  // submissions that failed: shown above the task while the student is on another one
  const [failedTaskIds, setFailedTaskIds] = useState<string[]>([]);
  // submissions being sent again after a lost connection, shown the same way
  const [retryingTaskIds, setRetryingTaskIds] = useState<string[]>([]);

  useEffect(() => {
    if (error) {
      statusFailed.current = true;
      return;
    }

    if (!status) return;

    const recovered = statusFailed.current;
    statusFailed.current = false;

    if (recovered || status.state !== exam.state || status.version !== exam.currentVersion) {
      void queryClient.invalidateQueries({
        queryKey: ['exam', exam.id],
      });
    }
  }, [error, status, exam.state, exam.currentVersion, exam.id, queryClient]);

  const remainingMs = useCountdown(
    status?.state === 'open' || status?.state === 'closed' ? status.closesAt : null,
    serverOffsetMs,
    refresh,
  );
  const accessDenied = error instanceof ApiClientError && [401, 403, 404].includes(error.status);

  const detailAccessDenied =
    detailError !== null &&
    !(detailError instanceof NetworkError) &&
    !(detailError instanceof ApiClientError && detailError.status >= 500);
  const needsIdentityCheck = useRef(false);
  const recoveryError = error ?? detailError;

  useEffect(() => {
    if (recoveryError) {
      needsIdentityCheck.current = true;
      void queryClient.cancelQueries({
        queryKey: ['my-submissions', exam.id],
      });

      setIdentityCheck((previous) =>
        accessDenied || detailAccessDenied || previous === 'blocked' || previous === 'pending'
          ? 'blocked'
          : 'offline',
      );

      return;
    }

    if (!needsIdentityCheck.current || !status) return;

    let cancelled = false;

    setIdentityCheck('pending');

    void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }, { throwOnError: true }).then(
      () => {
        if (cancelled) return;
        needsIdentityCheck.current = false;
        setIdentityCheck('idle');
      },
      () => {
        if (!cancelled) setIdentityCheck('blocked');
      },
    );

    return () => {
      cancelled = true;
    };
  }, [accessDenied, detailAccessDenied, status, recoveryError, queryClient, exam.id]);
  const submissions = useQuery({
    queryKey: ['my-submissions', exam.id, me?.id],
    queryFn: () =>
      api('submissions.mine', {
        params: { examId: exam.id },
      }),
    enabled: Boolean(me) && !recoveryError && identityCheck === 'idle',
  });

  const hidden =
    accessDenied ||
    identityCheck === 'blocked' ||
    identityCheck === 'pending' ||
    (identityCheck === 'offline' && !recoveryError) ||
    !me;
  const tasks = view?.tasks ?? [];
  // by id, so a reordered version keeps the student on their task; set from the first load on,
  // also for a student who never used the navigation
  const first = tasks[0];
  if (first && !tasks.some((task) => task.id === selectedTaskId)) setSelectedTaskId(first.id);
  const index = Math.max(
    0,
    tasks.findIndex((task) => task.id === selectedTaskId),
  );
  const receiptOf = (taskId: string) =>
    submissions.data?.receipts.find((receipt) => receipt.taskId === taskId);
  // the newest receipt of each task; one of an older version may be submitted again (S24)
  const submittedIds = submissions.isSuccess
    ? new Set(tasks.filter((task) => receiptOf(task.id)).map((task) => task.id))
    : undefined;
  const changedIds = new Set(
    tasks
      .filter((task) => (receiptOf(task.id)?.version ?? exam.currentVersion) < exam.currentVersion)
      .map((task) => task.id),
  );
  const failedElsewhere = tasks.flatMap((task, i) =>
    failedTaskIds.includes(task.id) && i !== index ? [{ task, number: i + 1 }] : [],
  );
  const retryingElsewhere = tasks.flatMap((task, i) =>
    retryingTaskIds.includes(task.id) && i !== index ? [i + 1] : [],
  );

  const lateDecisions = useLateDecisions(
    exam.id,
    me?.id,
    Boolean(submissions.data?.receipts.some((receipt) => receipt.late)) &&
      !recoveryError &&
      identityCheck === 'idle',
  );
  const userKey = `${me?.id}:${exam.id}`;
  const storageKeyOf = (taskId: string) => savedCodeKey(exam.id, taskId, me?.id ?? '');
  // typed now, or saved in this browser before a reload
  const codeOf = (taskId: string) =>
    codes[`${userKey}:${taskId}`] ?? loadSavedCode(storageKeyOf(taskId));
  const finishedAt = detail.finishedAt ?? (finished?.key === userKey ? finished.at : null);
  // after the panels' last save, which runs when they go away with the finished page
  const keysToForget =
    finishedAt !== null && me ? tasks.map((task) => storageKeyOf(task.id)).join('\n') : '';
  useEffect(() => {
    if (keysToForget) forgetSavedCode(keysToForget.split('\n'));
  }, [keysToForget]);
  const state = status?.state ?? exam.state;
  const canFinish = state === 'open' && !exam.practice && finishedAt === null && view !== null;

  function showFinished(at: string) {
    setFinished({ key: userKey, at });
    queryClient.setQueryData<ExamDetail>(['exam', exam.id], (previous) =>
      previous?.role === 'student' ? { ...previous, finishedAt: at } : previous,
    );
  }

  const timeLeft = remainingMs !== null && (
    <div className={cn('ml-auto text-right', remainingMs ? 'text-foreground' : 'text-destructive')}>
      <p className="flex flex-wrap items-center justify-end gap-x-1.5">
        <span className="text-sm">{t('student.timeLeft')}</span>
        <span className="text-xl font-bold tabular-nums">{formatCountdown(remainingMs)}</span>
      </p>
      {remainingMs === 0 && <p className="text-sm">{t('student.timeIsUp')}</p>}
    </div>
  );

  // For a screen reader, which can't see the countdown: when it passes 10, 5 and 1 minutes and when
  // the time is up. The text changes only then, so it isn't read out every second.
  const mark =
    remainingMs === null || finishedAt !== null
      ? undefined
      : [0, 1, 5, 10].find((minutes) => remainingMs <= minutes * 60_000);

  return (
    <div
      className={cn(
        '-m-4 sm:-m-6',
        // the finished page is grey with white cards, as the other pages
        finishedAt !== null && view !== null ? 'flex-1 bg-background' : 'bg-card',
      )}
    >
      {accessDenied && showStatusError && (
        <Alert className="m-4 w-auto">{t(errorKey(error))}</Alert>
      )}
      {identityError && !accessDenied && (
        <Alert className="m-4 w-auto">{t(errorKey(identityError))}</Alert>
      )}

      {identityCheck === 'pending' && (
        <p className="p-4 text-sm text-muted-foreground">{t('common.loading')}</p>
      )}

      <div hidden={hidden}>
        {/* always here, also empty: a new element's text isn't always read out */}
        <p role="status" className="sr-only">
          {mark !== undefined &&
            (mark === 0 ? t('student.timeIsUp') : t('student.timeLeftUnder', { count: mark }))}
        </p>
        {/* not while hidden: the header is outside this div */}
        {!hidden && (
          <HeaderSlot
            back="/"
            title={exam.title}
            endActions={
              // both belong beside sign-out, and a released exam can't be finished; the clock
              // keeps one place, whatever the task's title
              status?.state === 'released' ? (
                <Button asChild size="sm">
                  <Link to="results">{t('results.open')}</Link>
                </Button>
              ) : (
                <>
                  {view !== null && finishedAt === null && timeLeft}
                  {canFinish && (
                    <FinishExam
                      examId={exam.id}
                      tasks={tasks.map((task) => {
                        const code = codeOf(task.id) ?? task.starterCode;
                        const run = testRuns[task.id];
                        return {
                          id: task.id,
                          title: task.title,
                          code,
                          receipt: receiptOf(task.id),
                          // null: the run is of other code or of an older task, or there was none
                          tests:
                            task.publicTests.length === 0
                              ? undefined
                              : run?.task === task && run.code === code
                                ? run
                                : null,
                        };
                      })}
                      // a submission on its way must arrive first, and the overview needs receipts
                      disabled={
                        sending > 0 ||
                        !submissions.isSuccess ||
                        Boolean(recoveryError) ||
                        identityCheck !== 'idle'
                      }
                      onFinished={showFinished}
                    />
                  )}
                </>
              )
            }
          />
        )}
        {Object.values(saveFailed).some(Boolean) && (
          <p
            role="alert"
            className="bg-warning-bg px-4 py-2.5 text-center text-sm font-semibold text-warning"
          >
            {t('student.saveFailed')}
          </p>
        )}
        {/* after finishing, nothing can be submitted, so the change is nothing to act on */}
        {taskChangedNotice && finishedAt === null && (
          <div role="status" className="bg-warning-bg px-4 py-2.5 text-center text-sm text-warning">
            {/* one line as in Figma A3; the note is the professor's own text, in their language */}
            <p className="font-semibold whitespace-pre-wrap">
              <span>{t('student.taskChanged')}</span> <span>{taskChangedNotice.payload.note}</span>
            </p>
          </div>
        )}
        {error && showStatusError && (
          <Alert className="m-4 w-auto">
            <p>{t(errorKey(error))}</p>
            <p>{t('student.statusOutdated')}</p>
          </Alert>
        )}
        {!status && !error && (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t('common.loading')}</p>
        )}
        {submissions.isError && !recoveryError && identityCheck === 'idle' && (
          <Alert className="m-4 w-auto">
            <p>{t(errorKey(submissions.error))}</p>
            <p>{t('student.submissionsUnavailable')}</p>
          </Alert>
        )}
        {lateDecisions.isError && (
          <Alert className="m-4 w-auto">
            <p>{t(errorKey(lateDecisions.error))}</p>
            <p>{t('student.lateDecision.unavailable')}</p>
          </Alert>
        )}
        {view === null ? (
          <div className="space-y-2 px-4 py-8 text-center">
            <p className="text-xl font-bold">
              {t('student.opensAt', {
                time: formatExamDateTime(status?.opensAt ?? exam.opensAt, i18n.language),
              })}
            </p>
            <p className="text-muted-foreground">{t('student.opensNote')}</p>
          </div>
        ) : finishedAt !== null ? (
          <FinishedExam
            finishedAt={finishedAt}
            tasks={
              submissions.isSuccess
                ? tasks.map((task) => ({
                    id: task.id,
                    title: task.title,
                    receipt: receiptOf(task.id),
                  }))
                : undefined
            }
            lateDecisions={lateDecisions.data}
          />
        ) : (
          <>
            {retryingElsewhere.map((number) => (
              <Alert key={number} variant="warning" role="status" className="m-4 w-auto">
                <p>{t('student.retryingElsewhere', { number })}</p>
              </Alert>
            ))}
            {failedElsewhere.map(({ task, number }) => (
              <Alert key={task.id} className="m-4 w-auto">
                <p>{t('student.submitFailedElsewhere', { number })}</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-2 w-fit"
                  onClick={() => {
                    setSelectedTaskId(task.id);
                    // the alert and this button go away with the switch
                    setTimeout(() => picker.current?.focus());
                  }}
                >
                  {t('student.openTask', { number })}
                </Button>
              </Alert>
            ))}
            <div className="relative">
              {/* one navigation for every panel, so a switch keeps the keyboard focus on it */}
              <div className="lg:absolute lg:top-0 lg:left-0 lg:w-[540px] lg:border-r">
                <TaskNav
                  tasks={tasks}
                  index={index}
                  submittedIds={submittedIds}
                  changedIds={changedIds}
                  onSelect={setSelectedTaskId}
                  pickerRef={picker}
                />
              </div>
              {/* every panel stays mounted, so a switch keeps the code and a running submission */}
              {tasks.map((task, i) => {
                const next = tasks[i + 1];
                const codeKey = `${userKey}:${task.id}`;
                const receipt = receiptOf(task.id);
                return (
                  <div key={codeKey} hidden={i !== index}>
                    <StudentTaskPanel
                      task={task}
                      autocomplete={autocomplete}
                      examId={exam.id}
                      version={exam.currentVersion}
                      closesAt={status?.closesAt ?? exam.closesAt}
                      timeIsUp={remainingMs === 0}
                      submissionDisabled={
                        Boolean(recoveryError) || identityCheck !== 'idle' || !me || i !== index
                      }
                      offScreen={hidden || i !== index}
                      previousReceipt={receipt}
                      lateDecision={
                        receipt &&
                        lateDecisions.data &&
                        (lateDecisions.data[receipt.submissionId] ?? 'pending')
                      }
                      editedCode={codeOf(task.id)}
                      typedCode={codes[codeKey]}
                      storageKey={storageKeyOf(task.id)}
                      practice={exam.practice}
                      onSaveFailedChange={onSaveFailedChange}
                      onCodeChange={(code) => setCodes((all) => ({ ...all, [codeKey]: code }))}
                      onTested={(run) => setTestRuns((all) => ({ ...all, [task.id]: run }))}
                      onSubmittingChange={(submitting) =>
                        setSending((count) => count + (submitting ? 1 : -1))
                      }
                      onRetryingChange={(retrying) => {
                        setRetryingTaskIds((ids) =>
                          retrying ? [...ids, task.id] : ids.filter((id) => id !== task.id),
                        );
                        // an earlier failure of this task is over: this submission is on its way
                        if (retrying) setFailedTaskIds((ids) => ids.filter((id) => id !== task.id));
                      }}
                      onExamClosed={() =>
                        void queryClient.invalidateQueries({ queryKey: ['exam', exam.id] })
                      }
                      onNext={
                        next &&
                        (() => {
                          setSelectedTaskId(next.id);
                          // once the receipt dialog, which holds the focus, is gone
                          setTimeout(() => picker.current?.focus());
                        })
                      }
                      onFailed={() =>
                        setFailedTaskIds((ids) => (ids.includes(task.id) ? ids : [...ids, task.id]))
                      }
                      onSubmitted={(receipt) => {
                        setFailedTaskIds((ids) => ids.filter((id) => id !== task.id));
                        queryClient.setQueryData<MySubmissionsResponse>(
                          ['my-submissions', exam.id, me?.id],
                          (previous) => ({
                            receipts: [
                              receipt,
                              ...(previous?.receipts.filter(
                                (item) => item.submissionId !== receipt.submissionId,
                              ) ?? []),
                            ],
                          }),
                        );

                        void queryClient.invalidateQueries({
                          queryKey: ['my-submissions', exam.id, me?.id],
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </>
        )}
        {view === null && timeLeft}
      </div>
    </div>
  );
}
