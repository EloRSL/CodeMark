import { LIMITS, type ExamForProfessor, type ReviewQueue } from '@codemark/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { MegaphoneIcon } from '@phosphor-icons/react/dist/csr/Megaphone';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useOutletContext, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { isClosed } from '@/lib/examState';
import { usePageTitle } from '@/lib/pageTitle';
import { formatExamDateTime } from '@/modules/exams/dateTime';
import { AiStatusPanel } from '@/modules/grading';
import { HiddenTestCheck } from '@/modules/submissions/HiddenTestCheck';
import { ReviewQueueList, useReviewQueue } from './ReviewQueueList';

/**
 * How old the queue of a big exam gets before new AI suggestions load it again. Up to SMALL_EXAM
 * submissions (100 students with 3 tasks) it loads for each: about 1.2 million rows in all.
 */
const QUEUE_AGE_MS = 5 * LIMITS.pollIntervalMs;
const SMALL_EXAM = 300;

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
 * The frame of the review screen (S32, S34, S36): the queue on the left, and on the right the
 * hidden-test check, which runs while the professor is anywhere on the screen (flows.md,
 * after-exam step 2), the AI status and the open submission.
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
  const detailError = detail.isError && <Alert>{t(errorKey(detail.error))}</Alert>;
  if (!detail.data) return detailError || <p>{t('common.loading')}</p>;
  if (detail.data.role !== 'professor') return <Alert>{t('errors.FORBIDDEN')}</Alert>;
  const exam = detail.data;
  const state = exam.exam.state;
  const closed = isClosed(state);

  // The AI's suggestions come every minute, for long after the check, and each read of the queue
  // reads the whole exam (CAP-8): in a big one every five minutes, and once more after the last.
  // shortcut: the AI status doesn't count the repeats (S46), so a disagreement they find shows with
  // the next read of the queue; an open submission always shows its own.
  const showSuggestions = (last: boolean) => {
    void client.invalidateQueries({ queryKey: ['review.submission'] });
    void client.invalidateQueries({
      queryKey: ['review.queue', examId],
      predicate: ({ state: { data, dataUpdatedAt } }) =>
        last ||
        ((data as ReviewQueue | undefined)?.total ?? 0) <= SMALL_EXAM ||
        Date.now() - dataUpdatedAt >= QUEUE_AGE_MS,
    });
  };

  return (
    <div className="-m-4 grid bg-background sm:-m-6 lg:flex-1 lg:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="max-h-96 min-w-0 overflow-y-auto border-b bg-card lg:max-h-none lg:overflow-visible lg:border-r lg:border-b-0">
        {/* the list stays in view while the submission scrolls */}
        <div className="lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-y-auto">
          {closed && <ReviewQueueList key={examId} exam={exam} />}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <div className="space-y-3 px-4 pt-4 sm:px-6">
          {detailError}
          {/* Another exam starts without the last one's release result. */}
          <ReleaseControls key={examId} examId={examId} exam={exam} />
          {closed && (
            <HiddenTestCheck
              examId={examId}
              // The check stores results and queues grading jobs, so the queue, a submission's
              // check and the AI status change.
              onDone={() => {
                void client.invalidateQueries({ queryKey: ['review.queue', examId] });
                void client.invalidateQueries({ queryKey: ['review.submission'] });
                void client.invalidateQueries({ queryKey: ['grading.aiStatus', examId] });
              }}
            />
          )}
          <AiStatusPanel examId={examId} onProgress={showSuggestions} />
        </div>
        <Outlet context={exam} />
      </div>
    </div>
  );
}

/** The header's title and buttons, the release with its confirmation (S36), and its answer. */
function ReleaseControls({ examId, exam }: { examId: string; exam: ExamForProfessor }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const release = useMutation({
    mutationFn: () => api('review.release', { params: { examId } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['exam', examId] }),
  });
  const state = exam.exam.state;
  const notReady = notReadyCounts(release.error);
  // the list's first page: the counts are of the whole exam
  const queue = useReviewQueue(examId, undefined, undefined, isClosed(state));
  const count = queue.data && { graded: queue.data.graded, total: queue.data.total };
  const missing = count && count.graded < count.total;
  // The counts include what is removed from the grade, which the release doesn't wait for (api.md
  // #28 rule 5, #32 rule 2): then only the server knows whether everything is graded.
  const blocked =
    missing && ![...exam.adjustments, ...exam.criterionAdjustments].some((one) => one.removed);

  return (
    <>
      <HeaderSlot
        back={`/exams/${examId}`}
        title={exam.exam.title}
        actions={
          <>
            {count && (
              // no room on a phone: the queue still says who is graded
              <span className="flex items-center gap-2 text-sm font-semibold whitespace-nowrap max-sm:sr-only">
                <span className="lg:max-xl:sr-only">{t('review.gradedTotal', count)}</span>
                {/* the short form where the sentence would cut the exam's title */}
                <span aria-hidden="true" className="hidden lg:max-xl:inline">
                  {count.graded}/{count.total}
                </span>
              </span>
            )}
            {isClosed(state) && (
              <Button asChild variant="secondary" size="sm">
                <a href={`/api/exams/${examId}/grades.csv`}>
                  <DownloadSimpleIcon aria-hidden="true" />
                  {/* the icon alone where the header would cut the exam's title */}
                  <span className="max-xl:sr-only">{t('exams.downloadCsv')}</span>
                </a>
              </Button>
            )}
            {state === 'closed' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={release.isPending}
                onClick={() => {
                  void queue.refetch(); // someone else may have graded the rest meanwhile
                  setAsking(true);
                }}
              >
                <MegaphoneIcon aria-hidden="true" />
                {t('review.release')}
              </Button>
            )}
          </>
        }
      />

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogTitle>{t('review.release')}</DialogTitle>
          <DialogDescription>
            {blocked ? t('review.releaseMissing', count) : t('review.releaseConfirm')}
          </DialogDescription>
          {missing && !blocked && (
            <p className="text-sm font-semibold text-warning">
              {t('review.releaseMissing', count)}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">
                <XIcon aria-hidden="true" />
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={blocked}
              onClick={() => {
                setAsking(false);
                release.mutate();
              }}
            >
              <MegaphoneIcon aria-hidden="true" />
              {t('review.release')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* The counts of a release that isn't ready (api.md #32). */}
      <Dialog open={!!notReady} onOpenChange={(open) => !open && release.reset()}>
        <DialogContent>
          <DialogTitle>{t('review.notReadyTitle')}</DialogTitle>
          <DialogDescription>{notReady && t('review.notReady', notReady)}</DialogDescription>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">
                <ArrowLeftIcon aria-hidden="true" />
                {t('review.backToQueue')}
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {release.isSuccess && (
        <Alert variant="success">
          {t('review.releasedAt', {
            time: formatExamDateTime(release.data.releasedAt, i18n.language),
          })}
        </Alert>
      )}
      {state === 'released' && !release.isSuccess && (
        <p className="text-sm font-semibold">{t('review.released')}</p>
      )}
      {release.isError && !notReady && <Alert>{t(errorKey(release.error))}</Alert>}
      {queue.isError && (
        <Alert>
          <p>{t('review.countsFailed')}</p>
          <p>{t(errorKey(queue.error))}</p>
        </Alert>
      )}
    </>
  );
}

/** The review screen with no submission open yet. */
export function ReviewPage() {
  const { t } = useTranslation();
  const exam = useOutletContext<ExamForProfessor>();
  usePageTitle(t('review.open'), exam.exam.title);
  return (
    <p className="px-4 py-6 text-sm text-muted-foreground sm:px-6">
      {t(isClosed(exam.exam.state) ? 'review.pick' : 'review.notClosed')}
    </p>
  );
}
