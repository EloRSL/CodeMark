import { LIMITS } from '@codemark/contracts';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { formatExamDateTime } from '@/modules/exams/dateTime';

const isDenied = (e: unknown) =>
  e instanceof ApiClientError && ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND'].includes(e.code);

// When each exam's status was last denied. Per client, so it outlives the panel: the cached status
// does too, and a panel that mounts again must not show it.
const deniedAt = new WeakMap<QueryClient, Map<string, number>>();

/** The exam's grading queue and today's AI budget (grading.aiStatus), for its professor. */
export function AiStatusPanel({
  examId,
  onProgress,
}: {
  examId: string;
  /** Gradings ended since the last answer, so there are new suggestions; `last`: none is waiting. */
  onProgress?: (last: boolean) => void;
}) {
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
  const client = useQueryClient();
  const denials = deniedAt.get(client) ?? deniedAt.set(client, new Map()).get(client)!;
  if (isDenied(error)) denials.set(examId, errorUpdatedAt);
  const data = dataUpdatedAt > (denials.get(examId) ?? 0) ? cached : undefined;

  const jobs = data && `${data.jobsQueued} ${data.jobsFailed}`;
  const lastJobs = useRef(jobs);
  useEffect(() => {
    if (jobs === undefined || jobs === lastJobs.current) return;
    if (lastJobs.current !== undefined) onProgress?.(data?.jobsQueued === 0);
    lastJobs.current = jobs;
  }, [jobs, onProgress]);

  // nothing waiting and nothing failed: one line instead of a card
  const quiet = !error && data?.jobsQueued === 0 && data.jobsFailed === 0;

  return (
    <section
      aria-labelledby="ai-status-title"
      className={
        quiet ? 'text-[13px] text-muted-foreground' : 'grow basis-80 rounded-xl border bg-card p-4'
      }
    >
      <h2 id="ai-status-title" className={quiet ? 'sr-only' : 'font-medium'}>
        {t('grading.title')}
      </h2>
      {/* a failed refetch keeps the last status on screen, under the error, unless access was denied */}
      {error && (
        <p role="alert" className="text-destructive">
          {t(errorKey(error))}
        </p>
      )}
      {data ? (
        <div className={quiet ? 'flex flex-wrap gap-x-4' : 'mt-2 space-y-1 text-sm'}>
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
                    time: formatExamDateTime(data.estimatedFinish, i18n.language),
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
