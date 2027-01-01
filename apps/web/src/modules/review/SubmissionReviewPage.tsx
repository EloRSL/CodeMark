import {
  ConfirmBody,
  type Criterion,
  type ExamForProfessor,
  LIMITS,
  type ScoreRecord,
  type SubmissionReview as Review,
} from '@codemark/contracts';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { useSignOutGuard } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TestCase } from '@/components/ui/test-case';
import { Textarea } from '@/components/ui/textarea';
import { api, errorKey } from '@/lib/api';
import { CodeEditor } from '@/lib/editor';
import { usePageTitle } from '@/lib/pageTitle';
import { formatExamDateTime } from '@/modules/exams/dateTime';
import { ScoreHistory } from './ScoreHistory';
import { storeInQueue, type QueueState } from './ReviewQueueList';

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

  const reviewKey = ['review.submission', submissionId];
  const review = useQuery({
    queryKey: reviewKey,
    queryFn: () => api('review.submission', { params: { submissionId } }),
  });
  // A confirm changes this submission's records and the queue's counts. False when the records
  // couldn't be read again: the query then shows its error.
  const refresh = async () => {
    const before = client.getQueryData<Review>(reviewKey);
    // `before` is from before an earlier save too, whose scores the queue may have by now
    const missedOne = client.getQueryState(reviewKey)?.status === 'error';
    // the save that just ended is the only one running: they share a scope
    const running = { mutationKey: ['review.save', submissionId], status: 'pending' as const };
    const sentAt = client
      .getMutationCache()
      .find({ ...running, predicate: ({ state }) => !state.isPaused })?.state.submittedAt;
    try {
      // 'all': also when the professor has gone on to the next submission
      const refetch = { queryKey: reviewKey, refetchType: 'all' as const };
      await client.invalidateQueries(refetch, { throwOnError: true });
    } catch {
      // the queue can't learn the scores from here, but they may be stored
      void client.invalidateQueries({ queryKey: ['review.queue', examId] });
      return false;
    }
    const after = client.getQueryData<Review>(reviewKey);
    if (missedOne) void client.invalidateQueries({ queryKey: ['review.queue', examId] });
    else if (before && after) storeInQueue(client, examId, before, after, sentAt);
    return true;
  };

  // The criteria with points or a comment that aren't stored yet, and what each row shows now.
  const unsaved = useRef(new Set<string>());
  // Those of them whose points can't be stored at all.
  const refused = useRef(new Set<string>());
  // Those whose last save failed.
  const failed = useRef(new Set<string>());
  // A criterion whose typed values accepting all would overwrite: refused, or not saved.
  const stuck = () => [...refused.current, ...failed.current].find((id) => unsaved.current.has(id));
  const showStuck = (id: string) => document.getElementById(`criterion-${id}-points`)?.focus();
  const [typed, setTyped] = useState<Record<string, number>>({});
  const saving = useIsMutating({ mutationKey: ['review.save', submissionId] });
  const askLeave = () => window.confirm(t('review.unsavedConfirm'));

  // Leaving waits for a score on its way, and asks when one wasn't stored (G21).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && unsaved.current.size > 0,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked' || saving > 0) return;
    if (unsaved.current.size === 0 || askLeave()) blocker.proceed();
    else blocker.reset();
    // Only when these change: the router shows "proceeding" in a transition, so a render before it
    // still says "blocked", and a second proceed() makes the router throw (#208).
  }, [blocker.state, saving]);
  // Signing out reloads the page, so the router never sees it: it waits for those saves too (each
  // ends within LIMITS.requestMs).
  const savesDone = () =>
    new Promise<void>((resolve) => {
      const done = () => client.isMutating({ mutationKey: ['review.save', submissionId] }) === 0;
      if (done()) return resolve();
      const stop = client.getMutationCache().subscribe(() => {
        if (!done()) return;
        stop();
        resolve();
      });
    });
  useSignOutGuard(async () => {
    await savesDone();
    return unsaved.current.size === 0 || askLeave();
  });
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.current.size > 0) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const acceptAll = useMutation({
    mutationKey: ['review.save', submissionId],
    // Runs after the saves before it, one at a time.
    scope: { id: submissionId },
    // checked here, after those saves: one of them may just have failed
    mutationFn: async () =>
      stuck() ? null : api('review.confirmAll', { params: { submissionId } }),
    onSettled: refresh,
  });

  const student = review.data?.submission;
  const name =
    student &&
    (student.enrolmentNo ? `${student.studentName} (${student.enrolmentNo})` : student.studentName);
  usePageTitle(student?.studentName, useOutletContext<ExamForProfessor>().exam.title);
  // The green button of the submission before is gone, and the focus with it: it goes to the next
  // student's name. Not when a link in the list still has it, or when this is the first page.
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = name !== undefined;
  useEffect(() => {
    const at = document.activeElement;
    if (loaded && location.key !== 'default' && (at === document.body || at?.matches('main')))
      heading.current?.focus();
  }, [loaded]);

  // A failed refetch keeps the old data, so the forms and what was typed in them stay.
  const reviewError = review.isError && <Alert>{t(errorKey(review.error))}</Alert>;
  if (!review.data) {
    return (
      <div className="px-4 py-4 sm:px-6">
        {reviewError || <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      </div>
    );
  }

  const { submission, task, check, scoreRecords, history, rounds, disagreeing } = review.data;
  const quotedLines = scoreRecords.flatMap(
    (record) => record.suggestion?.quotes.map((quote) => quote.line) ?? [],
  );
  const canAcceptAll = scoreRecords.some(
    (record) => record.state === 'suggested' && record.suggestion,
  );
  // Many points from the AI, but few tests pass: the student may have fooled it, or made one small
  // mistake. The professor decides, so this only asks for a look before accepting.
  const fromAi = scoreRecords.filter(
    (record) => record.state === 'suggested' && record.suggestion?.source === 'ai',
  );
  const aiPoints = fromAi.reduce((sum, record) => sum + record.suggestion!.points, 0);
  const aiMax = task.criteria
    .filter((criterion) => fromAi.some((record) => record.criterionId === criterion.id))
    .reduce((sum, criterion) => sum + criterion.maxPoints, 0);
  const contradicts = !!check && check.passed < check.total / 2 && aiPoints > aiMax / 2;
  const total = task.criteria.reduce((sum, criterion) => sum + (typed[criterion.id] ?? 0), 0);
  const max = task.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);

  const goNext = () => {
    if (next) void navigate(`/exams/${examId}/review/${next}`, { state: location.state });
  };
  // A criterion without a suggestion still waits for the professor's points, unless they are on
  // their way: its field gets the focus instead of the next submission.
  const goOn = (records: ScoreRecord[]) => {
    const open = records.find(
      (record) =>
        record.state !== 'confirmed' &&
        !record.suggestion &&
        !unsaved.current.has(record.criterionId),
    );
    if (open) showStuck(open.criterionId);
    else goNext();
  };
  const confirmAndGo = () => {
    // Points that can't be stored keep the professor here, at their field.
    const [invalid] = refused.current;
    if (invalid) return showStuck(invalid);
    if (!canAcceptAll) return goOn(scoreRecords);
    acceptAll.mutate(undefined, {
      onSuccess: (accepted) => {
        const id = stuck();
        if (!accepted) return id && showStuck(id);
        goOn(client.getQueryData<Review>(reviewKey)?.scoreRecords ?? []);
      },
    });
  };

  return (
    <div className="flex flex-1 flex-col">
      <div className="min-w-0 flex-1 space-y-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-3">
          {/* name and number as one, as the header names a student (S5) */}
          <h2 ref={heading} tabIndex={-1} className="text-xl font-bold break-words outline-none">
            {name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {task.title},{' '}
            {t('review.arrivedAt', {
              time: formatExamDateTime(submission.arrivedAt, i18n.language),
            })}
            {submission.late && <span className="ml-2 text-warning">{t('review.late')}</span>}
          </p>
        </div>
        {reviewError}
        {acceptAll.isError && <Alert>{t(errorKey(acceptAll.error))}</Alert>}

        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t('review.code')}</h3>
          <CodeEditor
            value={submission.code}
            readOnly
            fitContent
            autocomplete={false}
            highlightLines={quotedLines}
            language={task.language}
            label={t('review.code')}
          />
        </div>

        {rounds.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('review.rounds', { rounds: rounds.length, total: LIMITS.gradingRounds })}
          </p>
        )}

        {contradicts && (
          <p className="text-sm font-semibold text-warning">{t('review.fewTestsPass')}</p>
        )}

        {task.criteria.map((criterion) => {
          const record = scoreRecords.find((r) => r.criterionId === criterion.id);
          return (
            <CriterionReview
              key={record?.id ?? criterion.id}
              submissionId={submissionId}
              criterion={criterion}
              record={record}
              roundPoints={
                disagreeing.includes(criterion.id)
                  ? rounds.flatMap(
                      (round) =>
                        round.points?.find((one) => one.criterionId === criterion.id)?.points ?? [],
                    )
                  : undefined
              }
              onShown={(points) =>
                setTyped((now) =>
                  now[criterion.id] === points ? now : { ...now, [criterion.id]: points },
                )
              }
              onUnsaved={(is, bad) => {
                if (is) unsaved.current.add(criterion.id);
                else unsaved.current.delete(criterion.id);
                if (bad) refused.current.add(criterion.id);
                else refused.current.delete(criterion.id);
              }}
              onFailed={(is) => {
                if (is) failed.current.add(criterion.id);
                else failed.current.delete(criterion.id);
              }}
              onSaved={refresh}
            />
          );
        })}

        <details className="group border-t pt-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <CaretRightIcon aria-hidden="true" className="shrink-0 group-open:rotate-90" />
            <span role="status" className="font-bold">
              {check
                ? t('review.check', { passed: check.passed, total: check.total })
                : t('review.checkMissing')}
            </span>
          </summary>
          {check && check.tests.length > 0 && (
            <div className="mt-2 max-h-96 space-y-1.5 overflow-y-auto">
              {check.tests.map((result, index) => {
                const test = task.tests.find((one) => one.id === result.testId);
                return (
                  <TestCase
                    key={result.testId}
                    name={t(
                      test?.visibility === 'public' ? 'student.publicTest' : 'review.hiddenTest',
                      { number: index + 1 },
                    )}
                    input={test?.input}
                    expectedOutput={test?.expectedOutput}
                    result={result}
                    language={task.language}
                  >
                    {result.stderr && (
                      <pre className="font-mono break-words whitespace-pre-wrap">
                        {result.stderr}
                      </pre>
                    )}
                  </TestCase>
                );
              })}
            </div>
          )}
        </details>

        <ScoreHistory history={history} scoreRecords={scoreRecords} criteria={task.criteria} />
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-card px-4 py-3 sm:px-6">
        <p className="text-xs text-muted-foreground">{t('review.autosave')}</p>
        <div className="flex flex-wrap items-center gap-4">
          <p className="text-base font-bold">{t('review.total', { total, max })}</p>
          <Button disabled={acceptAll.isPending || (!canAcceptAll && !next)} onClick={confirmAndGo}>
            <CheckIcon aria-hidden="true" />
            {t(next ? 'review.confirmAndNext' : 'review.acceptAll')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * One criterion: the suggestion, and its points and comment. What the professor changes is stored,
 * and so confirmed, when they leave the criterion (lukaazman, 2026-12-22).
 */
function CriterionReview({
  submissionId,
  criterion,
  record,
  roundPoints,
  onShown,
  onUnsaved,
  onFailed,
  onSaved,
}: {
  submissionId: string;
  criterion: Criterion;
  record: ScoreRecord | undefined;
  /** The points of each grading round, when they disagree (S46). */
  roundPoints: number[] | undefined;
  onShown: (points: number) => void;
  onUnsaved: (unsaved: boolean, refused: boolean) => void;
  onFailed: (failed: boolean) => void;
  onSaved: () => Promise<boolean>;
}) {
  const { t, i18n } = useTranslation();
  // What the professor typed; null shows the stored values, so a refetch never wipes typing.
  const [typedPoints, setTypedPoints] = useState<string | null>(null);
  const [typedComment, setTypedComment] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const storedPoints = String(record?.points ?? record?.suggestion?.points ?? '');
  const points = typedPoints ?? storedPoints;
  const storedComment = record?.comment ?? '';
  const comment = typedComment ?? storedComment;
  const dirty = points !== storedPoints || comment !== storedComment;
  // what is typed now, for a save that ends before the next render
  const typedNow = useRef({ points: typedPoints, comment: typedComment });
  typedNow.current = { points: typedPoints, comment: typedComment };
  // half points from 0 to the criterion's maximum (ConfirmBody, api.md #30)
  const value = Number(points);
  const ok = points !== '' && value >= 0 && value <= criterion.maxPoints && value % 0.5 === 0;

  const confirm = useMutation({
    mutationKey: ['review.save', submissionId],
    scope: { id: submissionId },
    mutationFn: ({ points, comment }: { points: string; comment: string }) =>
      api('review.confirm', {
        params: { scoreRecordId: record!.id },
        body: {
          points: Number(points),
          // Only a changed comment is sent, so an untouched form changes no comment.
          comment: comment === storedComment ? undefined : comment,
        },
      }),
    onSettled: async (_saved, error, sent) => {
      onFailed(!!error);
      const reloaded = await onSaved();
      // After a failed save or reload the typed values stay, not the old ones.
      if (error || !reloaded) return;
      // Stored as typed: not unsaved any more, already for a sign-out waiting for this save.
      const now = typedNow.current;
      if (
        (now.points ?? sent.points) === sent.points &&
        (now.comment ?? sent.comment) === sent.comment
      )
        onUnsaved(false, false);
      // What was typed after the save started stays.
      setTypedPoints((now) => (now === sent.points ? null : now));
      setTypedComment((now) => (now === sent.comment ? null : now));
    },
  });

  useEffect(() => {
    onShown(Number(points) || 0);
    onUnsaved(dirty, dirty && !ok);
  });

  function send() {
    setInvalid(!ok);
    if (ok) confirm.mutate({ points, comment });
  }
  function save() {
    if (record && dirty) send();
  }

  const id = `criterion-${criterion.id}`;
  const quoted = [...new Set(record?.suggestion?.quotes.map((quote) => quote.line))].sort(
    (a, b) => a - b,
  );
  const source = !record?.suggestion
    ? 'review.sourceNone'
    : record.suggestion.source === 'tests'
      ? 'review.sourceTests'
      : 'review.sourceAi';

  return (
    // named, or every criterion's fields are only "Points" and "Comment" to a screen reader; the
    // margin keeps a focused field out from under the bar at the bottom
    <section
      role="group"
      aria-labelledby={`${id}-name`}
      className="[&_input]:scroll-mb-28 [&_textarea]:scroll-mb-28"
    >
      <p role="status" className="sr-only">
        {confirm.isSuccess && !dirty && t('review.scoreSaved', { criterion: criterion.name })}
      </p>
      <form
        noValidate
        className="grid items-start gap-x-3 gap-y-1 sm:grid-cols-[180px_150px_minmax(0,1fr)] sm:grid-rows-[auto_1fr]"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        // Saved when the professor leaves the criterion, so points and comment are one entry of
        // the history, not two.
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) save();
        }}
      >
        <div>
          <h3 id={`${id}-name`} className="text-sm font-bold break-words">
            {criterion.name}
          </h3>
          {/* where the score comes from (S35): the professor once confirmed */}
          {record?.state === 'confirmed' ? (
            <p className="flex items-center gap-1 text-xs font-semibold text-primary-hover">
              <CheckIcon aria-hidden="true" />
              {t('review.confirmedState')}
            </p>
          ) : (
            record && <p className="text-xs text-muted-foreground">{t(source)}</p>
          )}
        </div>
        {!record ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">{t('review.waiting')}</p>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Input
                id={`${id}-points`}
                type="number"
                min={0}
                max={criterion.maxPoints}
                step={0.5}
                aria-label={t('review.points')}
                aria-invalid={invalid}
                aria-describedby={invalid ? `${id}-error` : undefined}
                value={points}
                onChange={(event) => {
                  setTypedPoints(event.target.value);
                  setInvalid(false);
                }}
                // a wheel over the focused field would change the points, and they'd be saved
                onWheel={(event) => event.currentTarget.blur()}
                className="w-16 [appearance:textfield] text-right [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="text-sm whitespace-nowrap text-muted-foreground">
                {t('review.maxPoints', { max: criterion.maxPoints })}
              </span>
            </div>
            <label className="flex items-start gap-3 text-sm text-muted-foreground sm:col-start-3 sm:row-span-2 sm:row-start-1">
              <span className="pt-2">{t('review.comment')}</span>
              <Textarea
                // ConfirmBody's limit, so a long comment stops at the field, not at a 400.
                maxLength={ConfirmBody.shape.comment.unwrap().maxLength ?? undefined}
                value={comment}
                onChange={(event) => setTypedComment(event.target.value)}
                className="min-w-0 flex-1 text-foreground"
              />
            </label>
          </>
        )}
        {record && (
          <div className="space-y-0.5 py-2 text-sm empty:hidden sm:col-span-2 sm:col-start-1 sm:row-start-2">
            {invalid && (
              <p id={`${id}-error`} role="alert" className="text-destructive">
                {t('review.pointsInvalid', { max: criterion.maxPoints })}
              </p>
            )}
            {record.suggestion ? (
              // no reason, no quote and nothing changed: no line and no room for one
              (points !== String(record.suggestion.points) ||
                record.suggestion.reason !== '' ||
                quoted.length > 0) && (
                <p className="text-muted-foreground">
                  {/* the field holds the suggestion until the professor changes it */}
                  {points !== String(record.suggestion.points) && (
                    <span className="font-semibold">
                      {t('review.suggested', { points: record.suggestion.points })}{' '}
                    </span>
                  )}
                  {record.suggestion.reason && (
                    <span className="inline-block rounded-md bg-muted px-2 py-0.5">
                      {record.suggestion.reason}
                    </span>
                  )}
                  {/* the code marks the lines, but not whose they are */}
                  {quoted.length > 0 && (
                    <span className="ml-1.5 text-xs">
                      {t('review.quotedLines', { lines: quoted.join(', ') })}
                    </span>
                  )}
                </p>
              )
            ) : (
              <p>{t('review.noSuggestion')}</p>
            )}
            {record.newSuggestion && (
              <div className="space-y-1">
                <p role="status" className="font-semibold text-warning">
                  {t('review.newSuggestion')}
                </p>
                {/* keeping the points changes no field, so nothing would save by itself */}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={confirm.isPending}
                  onClick={send}
                >
                  <CheckIcon aria-hidden="true" />
                  {t('review.confirmNew')}
                </Button>
              </div>
            )}
            {record.suggestion?.flagged && (
              <p className="font-semibold text-warning">{t('review.flagged')}</p>
            )}
            {roundPoints && (
              <p className="font-semibold text-warning">
                {t('review.disagreesPoints', {
                  points: roundPoints.map((one) => one.toLocaleString(i18n.language)).join('; '),
                })}
              </p>
            )}
            {confirm.isError && <Alert>{t(errorKey(confirm.error))}</Alert>}
          </div>
        )}
      </form>
    </section>
  );
}
