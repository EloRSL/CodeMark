import type { ExamForStudent, MySubmissionsResponse, Notice } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { api, ApiClientError, errorKey, NetworkError } from '@/lib/api';
import { useExamStatus } from '@/lib/status';
import { StudentTaskPanel } from './StudentTaskPanel';
import { useCountdown } from './useCountdown';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ME_QUERY_KEY, useMe } from '@/lib/me';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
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
    },
  });
  const statusFailed = useRef(false);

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

  return (
    <>
      {accessDenied && showStatusError && (
        <p role="alert" className="text-destructive">
          {t(errorKey(error))}
        </p>
      )}
      {identityError && !accessDenied && (
        <p role="alert" className="text-destructive">
          {t(errorKey(identityError))}
        </p>
      )}

      {identityCheck === 'pending' && <p>{t('common.loading')}</p>}

      <div
        hidden={
          accessDenied ||
          identityCheck === 'blocked' ||
          identityCheck === 'pending' ||
          (identityCheck === 'offline' && !recoveryError) ||
          !me
        }
        className="mx-auto max-w-7xl space-y-6"
      >
        {' '}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">{exam.title}</h1>
          {status?.state === 'released' && (
            <Button asChild>
              <Link to="results">{t('results.open')}</Link>
            </Button>
          )}

          {remainingMs !== null && (
            <div className="rounded-lg border px-4 py-2">
              <p className="text-sm text-muted-foreground">{t('student.timeLeft')}</p>

              <p className="font-mono text-2xl font-semibold tabular-nums">
                {formatCountdown(remainingMs)}
              </p>

              {remainingMs === 0 && (
                <p className="text-sm text-destructive">{t('student.timeIsUp')}</p>
              )}
            </div>
          )}
        </header>
        {taskChangedNotice && (
          <div role="status" className="space-y-2 rounded-lg border p-4">
            <p className="font-semibold">{t('student.taskChanged')}</p>

            <p className="whitespace-pre-wrap">{taskChangedNotice.payload.note}</p>
          </div>
        )}
        {error && showStatusError && (
          <div role="alert" className="text-destructive">
            <p>{t(errorKey(error))}</p>
            <p>{t('student.statusOutdated')}</p>
          </div>
        )}
        {!status && !error && <p>{t('common.loading')}</p>}
        {submissions.isError && !recoveryError && identityCheck === 'idle' && (
          <div role="alert" className="text-destructive">
            <p>{t(errorKey(submissions.error))}</p>
            <p>{t('student.submissionsUnavailable')}</p>
          </div>
        )}
        {view === null ? (
          <p>
            {t('student.opensAt', {
              time: new Date(status?.opensAt ?? exam.opensAt).toLocaleString(i18n.language, {
                timeZone: 'Europe/Ljubljana',
              }),
            })}
          </p>
        ) : (
          view.tasks.map((task) => (
            <StudentTaskPanel
              key={`${me?.id}:${exam.id}:${task.id}`}
              task={task}
              autocomplete={autocomplete}
              examId={exam.id}
              version={exam.currentVersion}
              taskChangedVersion={taskChangedNotice?.payload.version}
              timeIsUp={remainingMs === 0}
              submissionDisabled={Boolean(recoveryError) || identityCheck !== 'idle' || !me}
              previousReceipt={submissions.data?.receipts.find(
                (receipt) => receipt.taskId === task.id,
              )}
              onSubmitted={(receipt) => {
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
          ))
        )}
      </div>
    </>
  );
}
