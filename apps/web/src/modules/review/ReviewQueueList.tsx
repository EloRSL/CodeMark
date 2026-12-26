import {
  type ExamForProfessor,
  LIMITS,
  ReviewFilter,
  type ReviewQueue,
  type ReviewQueueItem,
} from '@codemark/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';

/** The location state a queue link passes on, so "Next" steps through the page it came from. */
export type QueueState = { queue: string[] };

const sameStudent = (a: ReviewQueueItem, b: ReviewQueueItem) =>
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

export const isGraded = (item: ReviewQueueItem) => item.confirmed >= item.criteria;

/**
 * Every counted submission of the exam, for the graded counts: a filtered page can't say how much
 * of the work is done.
 * shortcut: api.md #28 has no totals, so every page of "all" is read; ask for counts in the
 * contract once exams reach many pages.
 */
export function useAllSubmissions(examId: string, enabled = true) {
  return useQuery({
    // its own key: a save reloads it without waiting for every page
    queryKey: ['review.all', examId],
    enabled,
    queryFn: async () => {
      const items: ReviewQueueItem[] = [];
      let cursor: string | undefined;
      do {
        const page = await api('review.queue', {
          params: { examId },
          query: { filter: 'all', cursor },
        });
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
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

  const queue = useQuery({
    queryKey: ['review.queue', examId, filter, cursor],
    queryFn: () => api('review.queue', { params: { examId }, query: { filter, cursor } }),
  });

  // the last answer's counts, so the tabs keep them while another filter loads
  const [counted, setCounted] = useState<ReviewQueue>();
  if (queue.data && queue.data !== counted) setCounted(queue.data);
  const counts = counted && {
    'needs-review': counted.needsReview,
    'not-checked': counted.notChecked,
    confirmed: counted.confirmed,
    all: counted.total,
  };

  // its error shows with the header's count (ReviewPage)
  const all = useAllSubmissions(examId);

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
          const work = all.data?.filter((item) => sameStudent(item, first));
          const done = !!work && work.every(isGraded);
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
                  {work &&
                    t('review.gradedCount', {
                      graded: work.filter(isGraded).length,
                      total: work.length,
                    })}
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
