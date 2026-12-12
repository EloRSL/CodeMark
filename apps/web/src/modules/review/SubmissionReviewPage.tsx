import { ConfirmBody, type Criterion, type ScoreRecord } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';
import { CodeEditor } from '@/lib/editor';
import type { QueueState } from './ReviewPage';

/** One submission on the review screen (S33, S34): its code, check result and scores. */
export function SubmissionReviewPage() {
  const { examId = '', submissionId = '' } = useParams();
  // A new submission starts with fresh forms and mutations, so Next leaves no old error behind.
  return <SubmissionReview key={submissionId} examId={examId} submissionId={submissionId} />;
}

function SubmissionReview({ examId, submissionId }: { examId: string; submissionId: string }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const queue = (location.state as QueueState | null)?.queue ?? [];
  const at = queue.indexOf(submissionId);
  const next = at === -1 ? undefined : queue[at + 1];

  const review = useQuery({
    queryKey: ['review.submission', submissionId],
    queryFn: () => api('review.submission', { params: { submissionId } }),
  });
  // A confirm changes this submission's records and the queue's counts.
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['review.submission', submissionId] }),
      client.invalidateQueries({ queryKey: ['review.queue', examId] }),
    ]);
  const acceptAll = useMutation({
    mutationFn: () => api('review.confirmAll', { params: { submissionId } }),
    onSettled: refresh,
  });

  // A failed refetch keeps the old data, so the forms and what was typed in them stay.
  const reviewError = review.isError && (
    <p role="alert" className="text-destructive">
      {t(errorKey(review.error))}
    </p>
  );
  if (!review.data) return reviewError || <p>{t('common.loading')}</p>;

  const { submission, task, check, scoreRecords } = review.data;
  const quotedLines = scoreRecords.flatMap(
    (record) => record.suggestion?.quotes.map((quote) => quote.line) ?? [],
  );
  const canAcceptAll = scoreRecords.some(
    (record) => record.state === 'suggested' && record.suggestion,
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" asChild>
            <Link to={`/exams/${examId}/review`}>{t('review.backToQueue')}</Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold">
              {submission.studentName}{' '}
              <span className="text-muted-foreground">{submission.enrolmentNo}</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              {task.title} ·{' '}
              {t('review.arrivedAt', {
                time: new Date(submission.arrivedAt).toLocaleString(i18n.language, {
                  timeZone: 'Europe/Ljubljana',
                }),
              })}
              {submission.late && <span className="ml-2 text-destructive">{t('review.late')}</span>}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={!canAcceptAll || acceptAll.isPending}
            onClick={() => acceptAll.mutate()}
          >
            {t('review.acceptAll')}
          </Button>
          {next && (
            <Button
              onClick={() => navigate(`/exams/${examId}/review/${next}`, { state: location.state })}
            >
              {t('review.next')}
            </Button>
          )}
        </div>
      </div>
      {reviewError}
      {acceptAll.isError && (
        <p role="alert" className="text-destructive">
          {t(errorKey(acceptAll.error))}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <p role="status">
            {check
              ? t('review.check', { passed: check.passed, total: check.total })
              : t('review.checkMissing')}
          </p>
          <CodeEditor
            value={submission.code}
            readOnly
            autocomplete={false}
            highlightLines={quotedLines}
          />
        </div>
        <div className="space-y-4">
          {task.criteria.map((criterion) => {
            const record = scoreRecords.find((r) => r.criterionId === criterion.id);
            return (
              <CriterionReview
                key={record?.id ?? criterion.id}
                criterion={criterion}
                record={record}
                onSaved={refresh}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** One criterion: the suggestion, and the controls to confirm or change its points. */
function CriterionReview({
  criterion,
  record,
  onSaved,
}: {
  criterion: Criterion;
  record: ScoreRecord | undefined;
  onSaved: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  // What the professor typed; null shows the stored values, so a refetch never wipes typing.
  const [typedPoints, setTypedPoints] = useState<string | null>(null);
  const [typedComment, setTypedComment] = useState<string | null>(null);
  const points = typedPoints ?? String(record?.points ?? record?.suggestion?.points ?? '');
  const comment = typedComment ?? record?.comment ?? '';
  const confirm = useMutation({
    mutationFn: (scoreRecordId: string) =>
      api('review.confirm', {
        params: { scoreRecordId },
        body: {
          points: points === '' ? undefined : Number(points),
          // Only a changed comment is sent, so an untouched form changes no comment.
          comment: comment === (record?.comment ?? '') ? undefined : comment,
        },
      }),
    onSettled: async (_saved, error) => {
      await onSaved();
      if (error) return;
      setTypedPoints(null);
      setTypedComment(null);
    },
  });

  return (
    <section className="space-y-2 rounded border p-4">
      <h2 className="font-semibold">
        {criterion.name}{' '}
        <span className="text-sm font-normal text-muted-foreground">
          {t('review.maxPoints', { max: criterion.maxPoints })}
        </span>
      </h2>
      {!record ? (
        <p className="text-muted-foreground">{t('review.waiting')}</p>
      ) : (
        <>
          {record.suggestion ? (
            <div className="space-y-1 text-sm">
              <p>{t('review.suggested', { points: record.suggestion.points })}</p>
              <p>{record.suggestion.reason}</p>
              {record.suggestion.flagged && <p className="text-amber-700">{t('review.flagged')}</p>}
            </div>
          ) : (
            <p className="text-sm">{t('review.noSuggestion')}</p>
          )}
          {record.state === 'confirmed' && (
            <p className="text-sm font-medium">
              {t('review.confirmed', { points: record.points })}
            </p>
          )}
          {record.newSuggestion && (
            <p role="status" className="text-sm text-amber-700">
              {t('review.newSuggestion')}
            </p>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              confirm.mutate(record.id);
            }}
          >
            <label className="text-sm">
              {t('review.points')}
              <input
                type="number"
                min={0}
                max={criterion.maxPoints}
                step={0.5}
                // Without a suggestion there are no points to keep (api.md #30).
                required={!record.suggestion}
                value={points}
                onChange={(event) => setTypedPoints(event.target.value)}
                className="ml-2 w-20 rounded border px-2 py-1"
              />
            </label>
            <label className="min-w-48 flex-1 text-sm">
              {t('review.comment')}
              <textarea
                // ConfirmBody's limit, so a long comment stops at the field, not at a 400.
                maxLength={ConfirmBody.shape.comment.unwrap().maxLength ?? undefined}
                value={comment}
                onChange={(event) => setTypedComment(event.target.value)}
                className="block w-full rounded border px-2 py-1"
              />
            </label>
            <Button type="submit" size="sm" disabled={confirm.isPending}>
              {t('review.confirm')}
            </Button>
          </form>
          {confirm.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(errorKey(confirm.error))}
            </p>
          )}
        </>
      )}
    </section>
  );
}
