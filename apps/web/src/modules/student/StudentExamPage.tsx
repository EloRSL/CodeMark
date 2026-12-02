import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { api, errorKey } from '@/lib/api';
import { useExamStatus } from '@/lib/status';
import { StudentTaskPanel } from './StudentTaskPanel';
import { useCountdown } from './useCountdown';

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

export function StudentExamPage() {
  const { examId = '' } = useParams();
  const { t, i18n } = useTranslation();

  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });

  const { status, serverOffsetMs, error, refresh } = useExamStatus(examId);

  const remainingMs = useCountdown(
    status?.state === 'open' || status?.state === 'closed' ? status.closesAt : null,
    serverOffsetMs,
    refresh,
  );

  if (detail.isError) {
    return (
      <p role="alert" className="text-destructive">
        {t(errorKey(detail.error))}
      </p>
    );
  }

  if (detail.isLoading || !detail.data) {
    return <p>{t('common.loading')}</p>;
  }

  if (detail.data.role !== 'student') {
    return (
      <p role="alert" className="text-destructive">
        {t('errors.FORBIDDEN')}
      </p>
    );
  }

  const { exam, view, autocomplete } = detail.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{exam.title}</h1>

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

      {error && (
        <div role="alert" className="text-destructive">
          <p>{t(errorKey(error))}</p>
          <p>{t('student.statusOutdated')}</p>
        </div>
      )}

      {!status && !error && <p>{t('common.loading')}</p>}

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
          <StudentTaskPanel key={`${exam.id}:${task.id}`} task={task} autocomplete={autocomplete} />
        ))
      )}
    </div>
  );
}
