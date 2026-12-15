import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';
import { useExamStatus } from '@/lib/status';

/** A student's results (S38): released points, reasons, comments, check results and grade. */
export function ResultsPage() {
  const { examId = '' } = useParams();
  const { t } = useTranslation();
  const results = useQuery({
    queryKey: ['review.myResults', examId],
    queryFn: () => api('review.myResults', { params: { examId } }),
  });
  const { refetch } = results;
  // Each notice a student gets after the exam (results_released, grade_changed, late_decision)
  // changes the results.
  const { status, error: statusError } = useExamStatus(examId, { onNotice: () => void refetch() });
  // A release just before the first poll brings no notice, because the poll starts after it.
  const releasedSinceRead = status?.state === 'released' && results.data?.released === false;
  useEffect(() => {
    if (releasedSinceRead) void refetch();
  }, [releasedSinceRead, refetch]);

  // A failed reload keeps the old data, so the results stay on screen under the error.
  const resultsError = results.isError && (
    <p role="alert" className="text-destructive">
      {t(errorKey(results.error))}
    </p>
  );
  if (!results.data) return resultsError || <p>{t('common.loading')}</p>;
  const { released, tasks, total, max, percent, grade } = results.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" asChild>
          <Link to={`/exams/${examId}`}>{t('results.backToExam')}</Link>
        </Button>
        <h1 className="text-2xl font-semibold">{t('results.title')}</h1>
      </div>

      {resultsError}
      {statusError && (
        <div role="alert" className="text-destructive">
          <p>{t(errorKey(statusError))}</p>
          <p>{t('student.statusOutdated')}</p>
        </div>
      )}

      {!released ? (
        <p>{t('results.notReleased')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('results.label')}</p>
          <div className="rounded border p-4">
            <p className="text-lg font-semibold">{t('results.grade', { grade })}</p>
            <p>{t('results.total', { total, max, percent })}</p>
          </div>

          {tasks.map((task) => (
            <section key={task.taskId} className="space-y-2">
              <h2 className="text-xl font-semibold">{task.title}</h2>
              {task.removed && (
                <p className="text-sm text-muted-foreground">
                  {t(task.keepAsBonus ? 'results.bonus' : 'results.removed')}
                </p>
              )}
              <p>
                {task.check
                  ? t('results.check', { passed: task.check.passed, total: task.check.total })
                  : t('results.checkMissing')}
              </p>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2">{t('results.columns.criterion')}</th>
                    <th>{t('results.columns.points')}</th>
                    <th>{t('results.columns.reason')}</th>
                    <th>{t('results.columns.comment')}</th>
                  </tr>
                </thead>
                <tbody>
                  {task.criteria.map((criterion) => (
                    <tr key={criterion.criterionId} className="border-b align-top [&>td]:py-2">
                      <td>{criterion.name}</td>
                      <td className="whitespace-nowrap">
                        {criterion.points === null
                          ? t('results.noPoints')
                          : t('results.points', {
                              points: criterion.points,
                              max: criterion.maxPoints,
                            })}
                      </td>
                      <td>{criterion.reason}</td>
                      <td>{criterion.comment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
