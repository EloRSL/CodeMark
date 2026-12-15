import { LIMITS } from '@codemark/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiClientError, api, errorKey } from '@/lib/api';

const isDenied = (e: unknown) =>
  e instanceof ApiClientError && ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND'].includes(e.code);

/** The exam's grading queue and today's AI budget (grading.aiStatus), for its professor. */
export function AiStatusPanel({ examId }: { examId: string }) {
  const { t, i18n } = useTranslation();
  const {
    data: cached,
    error,
    errorUpdatedAt,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['grading.aiStatus', examId],
    queryFn: () => api('grading.aiStatus', { params: { examId } }),
    refetchInterval: LIMITS.pollIntervalMs,
    // a denial can't succeed on a retry, so it shows at once
    retry: (failures, e) => !isDenied(e) && failures < 3,
  });

  // A failed reload keeps the last status, but not once access is gone (an account switched in
  // another tab), and not after a later failure of another kind either: only a new answer shows it again.
  const deniedAt = useRef(0);
  if (isDenied(error)) deniedAt.current = errorUpdatedAt;
  const data = dataUpdatedAt > deniedAt.current ? cached : undefined;

  return (
    <section aria-labelledby="ai-status-title" className="rounded border p-4">
      <h2 id="ai-status-title" className="font-medium">
        {t('grading.title')}
      </h2>
      {/* a failed refetch keeps the last status on screen, under the error, unless access was denied */}
      {error && (
        <p role="alert" className="text-destructive">
          {t(errorKey(error))}
        </p>
      )}
      {data ? (
        <div className="mt-2 space-y-1 text-sm">
          <p>{t('grading.queued', { jobs: data.jobsQueued })}</p>
          {data.jobsFailed > 0 && <p>{t('grading.failed', { jobs: data.jobsFailed })}</p>}
          <p>
            {t('grading.neurons', {
              used: Math.floor(data.neuronsUsedToday), // never shows a full budget the job still has room in
              budget: data.dailyBudget,
            })}
          </p>
          {data.jobsQueued > 0 && (
            <p>
              {data.estimatedFinish
                ? t('grading.finish', {
                    time: new Date(data.estimatedFinish).toLocaleString(i18n.language, {
                      timeZone: 'Europe/Ljubljana',
                    }),
                  })
                : t('grading.noEstimate')}
            </p>
          )}
        </div>
      ) : (
        !error && <p className="mt-2 text-sm">{t('common.loading')}</p>
      )}
    </section>
  );
}
