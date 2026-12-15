import { type ExamForProfessor, ReviewFilter } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useOutletContext, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { AiStatusPanel } from '@/modules/grading';
import { HiddenTestCheck } from '@/modules/submissions/HiddenTestCheck';

/** The location state a queue link passes on, so "Next" steps through the page it came from. */
export type QueueState = { queue: string[] };

/** The counts api.md #32 puts in RELEASE_NOT_READY's details, or null for any other error. */
function notReadyCounts(error: unknown): { notChecked: number; notConfirmed: number } | null {
  if (!(error instanceof ApiClientError) || error.code !== 'RELEASE_NOT_READY') return null;
  const details = error.details as { notChecked?: unknown; notConfirmed?: unknown } | undefined;
  const { notChecked, notConfirmed } = details ?? {};
  return typeof notChecked === 'number' && typeof notConfirmed === 'number'
    ? { notChecked, notConfirmed }
    : null;
}

/**
 * The frame of the review screen, around the queue and each submission: the hidden-test check
 * runs at its top while the professor is anywhere on the screen (flows.md, after-exam step 2).
 */
export function ReviewLayout() {
  const { examId = '' } = useParams();
  const { t } = useTranslation();
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });

  // A failed refetch keeps the old data, so the screen and the running check stay.
  const detailError = detail.isError && (
    <p role="alert" className="mx-auto max-w-7xl text-destructive">
      {t(errorKey(detail.error))}
    </p>
  );
  if (!detail.data) return detailError || <p>{t('common.loading')}</p>;
  if (detail.data.role !== 'professor')
    return (
      <p role="alert" className="text-destructive">
        {t('errors.FORBIDDEN')}
      </p>
    );
  const state = detail.data.exam.state;

  return (
    <div className="space-y-6">
      {detailError}
      {(state === 'closed' || state === 'released') && (
        <div className="mx-auto max-w-7xl">
          <HiddenTestCheck
            examId={examId}
            // The check stores results and queues grading jobs, so the queue, a submission's check
            // and the AI status change.
            onDone={() => {
              void client.invalidateQueries({ queryKey: ['review.queue', examId] });
              void client.invalidateQueries({ queryKey: ['review.submission'] });
              void client.invalidateQueries({ queryKey: ['grading.aiStatus', examId] });
            }}
          />
        </div>
      )}
      <Outlet context={detail.data} />
    </div>
  );
}

/** The review screen (S32, S34, S36): the queue of counted submissions and the release. */
export function ReviewPage() {
  const { examId = '' } = useParams();
  const exam = useOutletContext<ExamForProfessor>();
  // Another exam starts again from its first page, so no cursor goes to the wrong exam.
  return <ReviewQueue key={examId} examId={examId} exam={exam} />;
}

function ReviewQueue({ examId, exam }: { examId: string; exam: ExamForProfessor }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const [filter, setFilter] = useState<ReviewFilter>('needs-review');
  // The cursor of each page so far; the last one is the page shown (undefined: the first page).
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];

  const state = exam.exam.state;
  const reviewable = state === 'closed' || state === 'released';

  const queue = useQuery({
    queryKey: ['review.queue', examId, filter, cursor],
    queryFn: () => api('review.queue', { params: { examId }, query: { filter, cursor } }),
    enabled: reviewable,
  });

  const release = useMutation({
    mutationFn: () => api('review.release', { params: { examId } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });

  const taskTitle = new Map(exam.finalVersionTasks.map((task) => [task.id, task.title]));
  const items = queue.data?.items ?? [];
  const notReady = notReadyCounts(release.error);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" asChild>
            <Link to={`/exams/${examId}`}>{t('review.backToExam')}</Link>
          </Button>
          <h1 className="text-2xl font-semibold">
            {t('review.title')}: {exam.exam.title}
          </h1>
        </div>
        {state === 'closed' && (
          <Button
            disabled={release.isPending}
            onClick={() => {
              if (window.confirm(t('review.releaseConfirm'))) release.mutate();
            }}
          >
            {t('review.release')}
          </Button>
        )}
      </div>

      <AiStatusPanel examId={examId} />

      {release.isSuccess && (
        <p role="status">
          {t('review.releasedAt', {
            time: new Date(release.data.releasedAt).toLocaleString(i18n.language, {
              timeZone: 'Europe/Ljubljana',
            }),
          })}
        </p>
      )}
      {state === 'released' && !release.isSuccess && <p role="status">{t('review.released')}</p>}
      {release.isError && (
        <p role="alert" className="text-destructive">
          {notReady ? t('review.notReady', notReady) : t(errorKey(release.error))}
        </p>
      )}

      {!reviewable ? (
        <p>{t('review.notClosed')}</p>
      ) : (
        <>
          <div role="tablist" aria-label={t('review.filter')} className="flex flex-wrap gap-2">
            {ReviewFilter.options.map((option) => (
              <Button
                key={option}
                role="tab"
                aria-selected={option === filter}
                variant={option === filter ? 'default' : 'outline'}
                size="sm"
                onClick={() => {
                  setFilter(option);
                  setCursors([undefined]);
                }}
              >
                {t(`review.filters.${option}`)}
              </Button>
            ))}
          </div>

          {queue.isLoading && <p>{t('common.loading')}</p>}
          {queue.isError && (
            <p role="alert" className="text-destructive">
              {t(errorKey(queue.error))}
            </p>
          )}
          {queue.data && items.length === 0 && <p>{t('review.empty')}</p>}
          {items.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-muted-foreground">
                <tr>
                  <th className="py-2">{t('review.columns.student')}</th>
                  <th>{t('review.columns.task')}</th>
                  <th>{t('review.columns.check')}</th>
                  <th>{t('review.columns.ai')}</th>
                  <th>{t('review.columns.confirmed')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.submissionId} className="border-b">
                    <td className="py-2">
                      <Link
                        className="text-blue-700 underline"
                        to={item.submissionId}
                        state={{ queue: items.map((i) => i.submissionId) } satisfies QueueState}
                      >
                        {item.studentName}
                      </Link>{' '}
                      <span className="text-muted-foreground">{item.enrolmentNo}</span>
                      {item.late && (
                        <span className="ml-2 text-destructive">{t('review.late')}</span>
                      )}
                    </td>
                    <td>{taskTitle.get(item.taskId)}</td>
                    <td>{item.checked ? t('review.checked') : t('review.notCheckedYet')}</td>
                    <td>{t(`review.ai.${item.ai}`)}</td>
                    <td>
                      {t('review.confirmedCount', {
                        confirmed: item.confirmed,
                        criteria: item.criteria,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="flex gap-2">
            {cursors.length > 1 && (
              <Button variant="outline" onClick={() => setCursors(cursors.slice(0, -1))}>
                {t('exams.previousPage')}
              </Button>
            )}
            {queue.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => setCursors([...cursors, queue.data.nextCursor ?? undefined])}
              >
                {t('exams.nextPage')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
