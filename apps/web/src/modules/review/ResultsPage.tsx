import type { MyResults } from '@codemark/contracts';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { useQuery } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api, errorKey } from '@/lib/api';
import { CodeEditor } from '@/lib/editor';
import { usePageTitle } from '@/lib/pageTitle';
import { useExamStatus } from '@/lib/status';
import { pointsOf } from '@/modules/exams/criteria';

type TaskResult = MyResults['tasks'][number];

/**
 * A student's results (S38): released points, reasons, comments, check results and grade. With a
 * task in the address, that task's submitted code and its criteria.
 */
export function ResultsPage() {
  const { examId = '', taskId } = useParams();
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

  const index = results.data?.tasks.findIndex((task) => task.taskId === taskId) ?? -1;
  const open = results.data?.released ? results.data.tasks[index] : undefined;
  const title = open ? open.title : t('results.title');
  usePageTitle(title);
  // the results don't name the exam
  const exam = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });

  return (
    <div className="-m-4 flex-1 bg-background sm:-m-6">
      <HeaderSlot
        back={open ? `/exams/${examId}/results` : `/exams/${examId}`}
        title={exam.data?.exam?.title}
      />
      <div className="max-w-[1200px] space-y-6 px-4 py-6 sm:px-6">
        <h1 className="text-[28px] font-bold break-words">{title}</h1>

        {/* A failed reload keeps the old data, so the results stay on screen under the error. */}
        {(results.isError || exam.isError) && (
          <Alert>{t(errorKey(results.error ?? exam.error))}</Alert>
        )}
        {statusError && (
          <Alert>
            <p>{t(errorKey(statusError))}</p>
            <p>{t('student.statusOutdated')}</p>
          </Alert>
        )}

        {!results.data ? (
          !results.isError && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
        ) : !results.data.released ? (
          <p className="text-sm text-muted-foreground">{t('results.notReleased')}</p>
        ) : open ? (
          <TaskDetail task={open} number={index + 1} />
        ) : (
          <>
            {/* an old link, or a task the final version doesn't have */}
            {taskId && <Alert>{t('errors.NOT_FOUND')}</Alert>}
            <Overview results={results.data} examId={examId} />
          </>
        )}
      </div>
    </div>
  );
}

function Overview({ results, examId }: { results: MyResults; examId: string }) {
  const { t } = useTranslation();
  const { tasks, total, max, percent, grade } = results;
  return (
    <>
      <p className="text-xs text-muted-foreground">{t('results.label')}</p>
      <Card className="gap-0">
        <p className="text-5xl font-bold">{t('results.grade', { grade })}</p>
        <p className="text-base">{t('results.total', { total, max, percent })}</p>
      </Card>

      {tasks.map((task) => (
        <CriteriaCard
          key={task.taskId}
          title={task.title}
          task={task}
          action={
            task.code !== null && (
              <Button asChild variant="secondary" size="sm">
                <Link to={`/exams/${examId}/results/${task.taskId}`}>
                  {t('results.code')}
                  <span className="sr-only">: {task.title}</span>
                  <CaretRightIcon aria-hidden="true" />
                </Link>
              </Button>
            )
          }
        />
      ))}
    </>
  );
}

/** One task: its points, the code that was graded and the criteria. Never a hidden test (SEC-1). */
function TaskDetail({ task, number }: { task: TaskResult; number: number }) {
  const { t } = useTranslation();
  const { examId = '' } = useParams();
  // the results don't name the exam
  const exam = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });
  // and not the language of the code
  const view = exam.data?.role === 'student' ? exam.data.view : undefined;
  const language = view?.tasks.find(({ id }) => id === task.taskId)?.language;
  // as in the grade: a criterion removed without bonus counts nowhere, a bonus only in the points (S50)
  const counted = task.criteria.filter((criterion) => !criterion.removed || criterion.keepAsBonus);
  const released = counted.every((criterion) => criterion.points !== null);
  return (
    <>
      {exam.isError && <Alert>{t(errorKey(exam.error))}</Alert>}
      <p className="text-xs text-muted-foreground">
        {exam.data && `${exam.data.exam.title} · `}
        {t('student.task', { number })}
      </p>
      <Card className="gap-0">
        <p className="text-xl font-bold">
          {released
            ? t('results.points', {
                points: counted.reduce((sum, criterion) => sum + criterion.points!, 0),
                max: pointsOf({ criteria: counted.filter((criterion) => !criterion.removed) }),
              })
            : t('results.noPoints')}
        </p>
        <p className="text-sm text-muted-foreground">{t('results.label')}</p>
      </Card>

      {task.code !== null && (
        <Card>
          <h2 className="text-base font-bold">{t('results.submittedCode')}</h2>
          <CodeEditor
            value={task.code}
            readOnly
            fitContent
            autocomplete={false}
            language={language}
            label={t('results.submittedCode')}
          />
        </Card>
      )}

      <CriteriaCard title={t('results.criteria')} task={task} />
    </>
  );
}

function CriteriaCard({
  title,
  task,
  action,
}: {
  title: string;
  task: TaskResult;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  // a task whose criteria are all removed without bonus counts as a removed task (S50)
  const allRemoved =
    task.criteria.length > 0 &&
    task.criteria.every((criterion) => criterion.removed && !criterion.keepAsBonus);
  const excluded = allRemoved || (task.removed && !task.keepAsBonus);
  const commented = task.criteria.some((criterion) => criterion.comment);
  return (
    <Card className="gap-2">
      <section className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold break-words">{title}</h2>
            {(task.removed || allRemoved) && (
              <p className="text-sm text-muted-foreground">
                {t(excluded ? 'results.removed' : 'results.bonus')}
              </p>
            )}
            <p className="text-sm">
              {task.check
                ? t('results.check', { passed: task.check.passed, total: task.check.total })
                : t('results.checkMissing')}
            </p>
          </div>
          {action}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="border-b text-sm text-muted-foreground">
              <tr>
                <th className="py-3 pr-3 font-semibold">{t('results.columns.criterion')}</th>
                <th className="pr-3 font-semibold">{t('results.columns.points')}</th>
                <th className="pr-3 font-semibold">{t('results.columns.reason')}</th>
                {commented && <th className="font-semibold">{t('results.columns.comment')}</th>}
              </tr>
            </thead>
            <tbody>
              {task.criteria.map((criterion) => (
                <tr key={criterion.criterionId} className="align-top [&>td]:py-3 [&>td]:pr-3">
                  <td>
                    {criterion.name}
                    {criterion.removed && (
                      <p className="text-sm text-muted-foreground">
                        {/* points count only where every removal keeps them as a bonus (S50) */}
                        {t(
                          criterion.keepAsBonus && !excluded
                            ? 'results.criterionBonus'
                            : 'results.criterionRemoved',
                        )}
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    {criterion.points === null
                      ? t('results.noPoints')
                      : t('results.points', {
                          points: criterion.points,
                          max: criterion.maxPoints,
                        })}
                  </td>
                  <td>{criterion.reason || '—'}</td>
                  {commented && <td>{criterion.comment}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Card>
  );
}
