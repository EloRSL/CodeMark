import type { ExamStatistics } from '@codemark/contracts';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PANEL } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { api, errorKey } from '@/lib/api';
import { usePageTitle } from '@/lib/pageTitle';

/** The professor's class statistics of a closed exam (A2-statistika). */
export function StatisticsPage() {
  const { examId = '' } = useParams();
  const { t } = useTranslation();
  const exam = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });
  const statistics = useQuery({
    queryKey: ['review.statistics', examId],
    queryFn: () => api('review.statistics', { params: { examId } }),
  });
  const error = statistics.error ?? exam.error;
  const summary = exam.data?.exam;
  usePageTitle(t('statistics.title'), summary?.title);

  return (
    <div className="-m-4 flex-1 bg-background sm:-m-6">
      <HeaderSlot back={`/exams/${encodeURIComponent(examId)}`} />
      {summary && (
        <div className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-4 sm:px-6">
          <p className="min-w-0 text-xl font-bold break-words">{summary.title}</p>
          <Badge size="lg" variant={EXAM_STATE_BADGE[summary.state]}>
            {t(`exams.states.${summary.state}`)}
          </Badge>
          <Button variant="secondary" asChild className="ml-auto">
            <a href={`/api/exams/${encodeURIComponent(examId)}/grades.csv`}>
              <DownloadSimpleIcon aria-hidden="true" />
              {t('exams.downloadCsv')}
            </a>
          </Button>
        </div>
      )}
      <div className="max-w-[1200px] space-y-6 px-4 py-6 sm:px-6">
        <h1 className="text-base font-bold">{t('statistics.title')}</h1>
        {error && <Alert>{t(errorKey(error))}</Alert>}
        {statistics.isLoading && (
          <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
        )}
        {statistics.data && <Statistics data={statistics.data} />}
      </div>
    </div>
  );
}

function Statistics({ data }: { data: ExamStatistics }) {
  const { t, i18n } = useTranslation();
  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value);
  const percent = (value: number | null) =>
    value === null
      ? '—'
      : new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 0 }).format(
          value / 100,
        );
  const share = ({ count, total }: { count: number; total: number }) =>
    percent(total === 0 ? null : (count / total) * 100);
  const hasGrades = data.graded > 0;
  const tallest = Math.max(...data.grades, 1);
  const tasks = data.tasks.toSorted((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0));

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t('statistics.submitted', { submitted: data.submitted, students: data.students })}{' '}
        {t('statistics.confirmedOnly')}
      </p>
      {data.graded < data.submitted && (
        <p className="text-sm font-semibold">
          {t('statistics.notGraded', { graded: data.graded, submitted: data.submitted })}
        </p>
      )}
      {hasGrades && (
        <>
          <p className="max-w-[65ch] text-base">
            {[
              data.averageGrade !== null &&
                data.medianGrade !== null &&
                t('statistics.summaryGrade', {
                  average: number(data.averageGrade),
                  median: number(data.medianGrade),
                }),
              t('statistics.summaryPassed', { passed: data.passed, graded: data.graded }),
              data.averagePoints !== null &&
                t('statistics.summaryPoints', {
                  points: number(data.averagePoints),
                  max: number(data.max),
                  percent: percent(data.averagePercent),
                }),
              data.ai.total > 0 && t('statistics.summaryAi', { share: share(data.ai), ...data.ai }),
            ]
              .filter(Boolean)
              .join(' ')}
          </p>

          <section className={PANEL}>
            <h2 className="text-base font-bold">{t('statistics.distribution')}</h2>
            <ul className="mt-4 flex max-w-md items-end gap-3 border-b sm:gap-5">
              {data.grades.map((count, index) => (
                <li key={index} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span className="text-sm font-bold">{count}</span>
                  <span
                    aria-hidden="true"
                    className={cn('w-8', index === 0 ? 'bg-destructive' : 'bg-primary')}
                    style={{ height: `${(count / tallest) * 120}px` }}
                  />
                </li>
              ))}
            </ul>
            <div aria-hidden="true" className="flex max-w-md gap-3 pt-1 sm:gap-5">
              {data.grades.map((_, index) => (
                <span key={index} className="flex-1 text-center text-sm text-muted-foreground">
                  {index + 5}
                </span>
              ))}
            </div>
          </section>
        </>
      )}

      <section className={PANEL}>
        <h2 className="text-base font-bold">{t('statistics.tasks')}</h2>
        <p className="mb-2 text-sm text-muted-foreground">{t('statistics.tasksNote')}</p>
        <Table className="min-w-[560px] [&_td]:border-b-0 [&_td]:align-middle">
          <thead>
            <tr>
              <Th>{t('statistics.task')}</Th>
              <Th>{t('statistics.averagePoints')}</Th>
              <Th>{t('statistics.testsPassed')}</Th>
              <Th>{t('statistics.aiKept')}</Th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.taskId}>
                <Td className="font-semibold">{task.title}</Td>
                <Td>
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="h-2 w-30 rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${task.averagePercent ?? 0}%` }}
                      />
                    </span>
                    <span className="font-bold">{percent(task.averagePercent)}</span>
                  </span>
                </Td>
                <Td>{share(task.tests)}</Td>
                <Td>{share(task.ai)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>
    </>
  );
}
