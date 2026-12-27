import {
  type ExamForProfessor,
  LIMITS,
  ReviewFilter,
  type ReviewQueue,
  type ReviewQueueItem,
  type SubmissionReview as Review,
} from '@codemark/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';

/** The location state a queue link passes on, so "Next" steps through the page it came from. */
export type QueueState = { queue: string[] };

type Student = Pick<ReviewQueueItem, 'studentName' | 'enrolmentNo'>;
const sameStudent = (a: Student, b: Student) =>
  a.studentName === b.studentName && a.enrolmentNo === b.enrolmentNo;

/** A page's submissions by student: the queue comes by student, then task (api.md #28, rule 4). */
function byStudent(items: ReviewQueueItem[]) {
  const groups: ReviewQueueItem[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && sameStudent(last[0]!, item)) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** A page of the queue, with the graded counts of the whole exam. */
export function useReviewQueue(
  examId: string,
  filter: ReviewFilter = 'needs-review',
  cursor?: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ['review.queue', examId, filter, cursor],
    enabled,
    queryFn: () => api('review.queue', { params: { examId }, query: { filter, cursor } }),
  });
}

/**
 * Puts a submission's scores, sent at `sentAt`, into the loaded pages of the queue. Reading them
 * again after every save would read the whole exam each time, and D1's day has 5 million rows (CAP-8).
 */
export function storeInQueue(
  client: QueryClient,
  examId: string,
  before: Review,
  after: Review,
  sentAt = Infinity,
) {
  const { submissionId, studentName, enrolmentNo } = after.submission;
  const confirmed = (review: Review) =>
    review.scoreRecords.filter((record) => record.state === 'confirmed').length;
  const graded = (review: Review) => confirmed(review) >= review.task.criteria.length;
  // the server's filters (api.md #28, rule 3)
  const done = (review: Review) =>
    graded(review) && !review.scoreRecords.some((record) => record.newSuggestion);
  const needsReview = (review: Review) =>
    review.scoreRecords.some((record) => record.state !== 'confirmed' || record.newSuggestion);
  const change = (counts: (review: Review) => boolean) =>
    Number(counts(after)) - Number(counts(before));
  const pages = client.getQueriesData<ReviewQueue>({ queryKey: ['review.queue', examId] });
  for (const [queryKey, page] of pages) {
    const { dataUpdatedAt: updatedAt, fetchStatus, status } = client.getQueryState(queryKey)!;
    if (fetchStatus === 'fetching' || updatedAt > sentAt || status === 'error') {
      // read while the score was on its way: with it or without it, only the server knows; or the
      // last read failed, and writing into the old page would hide that
      void client.invalidateQueries({ queryKey, exact: true });
      continue;
    }
    if (!page) continue;
    const items = page.items
      .filter(
        (item) =>
          item.submissionId !== submissionId || !done(after) || queryKey[2] !== 'needs-review',
      )
      .map((item) => ({
        ...item,
        ...(item.submissionId === submissionId && { confirmed: confirmed(after) }),
        ...(sameStudent(item, { studentName, enrolmentNo }) && {
          studentGraded: item.studentGraded + change(graded),
        }),
      }));
    const next = {
      ...page,
      items,
      needsReview: page.needsReview + change(needsReview),
      confirmed: page.confirmed + change(done),
      graded: page.graded + change(graded),
    };
    // updatedAt stays when the server was read, so new AI suggestions load it in time (ReviewPage)
    client.setQueryData<ReviewQueue>(queryKey, next, { updatedAt });
    // nothing left on the page: the next submissions take its place
    if (items.length === 0 && page.items.length > 0)
      void client.invalidateQueries({ queryKey, exact: true });
  }
}

/**
 * The queue of counted submissions (S32), by student. The student of the open submission shows
 * their tasks; with none open, every student does.
 */
export function ReviewQueueList({ exam }: { exam: ExamForProfessor }) {
  const { t } = useTranslation();
  const { examId = '', submissionId } = useParams();
  const [filter, setFilter] = useState<ReviewFilter>('needs-review');
  // The cursor of each page so far; the last one is the page shown (undefined: the first page).
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];

  const queue = useReviewQueue(examId, filter, cursor);

  // the last answer's counts, so the tabs keep them while another filter loads
  const [counted, setCounted] = useState<ReviewQueue>();
  if (queue.data && queue.data !== counted) setCounted(queue.data);
  const counts = counted && {
    'needs-review': counted.needsReview,
    'not-checked': counted.notChecked,
    confirmed: counted.confirmed,
    all: counted.total,
  };

  const items = queue.data?.items ?? [];
  const groups = byStudent(items);
  const openInPage = items.some((item) => item.submissionId === submissionId);
  const state = { queue: items.map((item) => item.submissionId) } satisfies QueueState;
  const tasks = exam.finalVersionTasks;

  return (
    <nav aria-label={t('review.queue')} className="space-y-2 p-2">
      <div role="tablist" aria-label={t('review.filter')} className="flex flex-wrap gap-0.5">
        {ReviewFilter.options.map((option) => (
          <Button
            key={option}
            role="tab"
            aria-selected={option === filter}
            variant="ghost"
            size="sm"
            // one row from edge to edge, the free room shared alike; large counts wrap, never scroll
            className={cn(
              'flex-auto px-1.5 text-xs',
              option === filter && 'bg-accent text-primary-hover',
            )}
            onClick={() => {
              setFilter(option);
              setCursors([undefined]);
            }}
          >
            {t(`review.filters.${option}`)}
            {counts && `: ${counts[option]}`}
          </Button>
        ))}
      </div>

      {!!queue.data?.notChecked && (
        <p className="px-2 text-xs text-muted-foreground">
          {t('review.notCheckedCount', { count: queue.data.notChecked })}
        </p>
      )}
      {queue.isLoading && (
        <p className="px-2 text-sm text-muted-foreground">{t('common.loading')}</p>
      )}
      {queue.isError && <Alert>{t(errorKey(queue.error))}</Alert>}
      {queue.data && items.length === 0 && (
        <p className="px-2 text-sm text-muted-foreground">{t('review.empty')}</p>
      )}

      <ul className="space-y-1">
        {groups.map((group) => {
          const first = group[0]!;
          const current = group.some((item) => item.submissionId === submissionId);
          const open = current || !openInPage;
          // of all their work, not only what this filter and page show
          const { studentGraded: graded, studentTotal: total } = first;
          const done = graded >= total;
          return (
            <li key={first.submissionId} className="space-y-0.5">
              <Link
                to={`/exams/${examId}/review/${first.submissionId}`}
                state={state}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 hover:bg-accent',
                  current && 'bg-accent',
                  done && !current && 'bg-muted text-muted-foreground',
                )}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold break-words">{first.studentName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {first.enrolmentNo}
                    {group.some((item) => item.late) && (
                      <span className="text-warning"> · {t('review.late')}</span>
                    )}
                    {!open && group.some((item) => item.disagrees) && (
                      <span className="text-warning"> · {t('review.disagrees')}</span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                  {done && <CheckIcon aria-hidden="true" />}
                  {t('review.gradedCount', { graded, total })}
                </span>
              </Link>

              {open && (
                <ul className="space-y-0.5">
                  {group.map((item) => {
                    const active = item.submissionId === submissionId;
                    const index = tasks.findIndex((task) => task.id === item.taskId);
                    const quiet = active ? 'text-primary-foreground' : 'text-muted-foreground';
                    return (
                      <li key={item.submissionId}>
                        <Link
                          to={`/exams/${examId}/review/${item.submissionId}`}
                          state={state}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'block rounded-lg py-1.5 pr-2.5 pl-6 text-[13px]',
                            active ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                          )}
                        >
                          <span className="flex justify-between gap-2">
                            <span className={cn('min-w-0 break-words', active && 'font-bold')}>
                              {t('student.task', { number: index + 1 })} · {tasks[index]?.title}
                            </span>
                            <span className="shrink-0 text-xs">
                              {t('review.confirmedCount', {
                                confirmed: item.confirmed,
                                criteria: item.criteria,
                              })}
                            </span>
                          </span>
                          <span className={cn('block text-[11px]', quiet)}>
                            {item.checked ? t('review.checked') : t('review.notCheckedYet')} ·{' '}
                            {t(`review.ai.${item.ai}`)}
                            {/* a warning still to come mustn't look like rounds that agree (api.md #28) */}
                            {item.rounds > 0 &&
                              ` · ${t('review.rounds', { rounds: item.rounds, total: LIMITS.gradingRounds })}`}
                          </span>
                          {item.disagrees && (
                            <span
                              className={cn(
                                'block text-[11px] font-semibold',
                                active ? 'text-primary-foreground' : 'text-warning',
                              )}
                            >
                              {t('review.disagrees')}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap gap-2">
        {cursors.length > 1 && (
          <Button variant="secondary" size="sm" onClick={() => setCursors(cursors.slice(0, -1))}>
            {t('exams.previousPage')}
          </Button>
        )}
        {queue.data?.nextCursor && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setCursors([...cursors, queue.data.nextCursor ?? undefined])}
          >
            {t('exams.nextPage')}
          </Button>
        )}
      </div>
    </nav>
  );
}
