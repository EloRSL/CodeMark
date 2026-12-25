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

  return (
    <div className="-m-4 min-h-[calc(100dvh-4rem)] bg-background sm:-m-6">
      <HeaderSlot back={`/exams/${encodeURIComponent(examId)}`} />
      {summary && (
        <div className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-4 sm:px-6">
          <p className="min-w-0 text-2xl font-bold break-words">{summary.title}</p>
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
      <div className="mx-auto max-w-[960px] space-y-5 px-4 py-8">
        <h1 className="text-[28px] font-bold">{t('statistics.title')}</h1>
        {error && <Alert>{t(errorKey(error))}</Alert>}
        {statistics.isLoading && (
          <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p>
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
      <p className="text-[13px] text-muted-foreground">
        {t('statistics.submitted', { submitted: data.submitted, students: data.students })}{' '}
        {t('statistics.confirmedOnly')}
      </p>
      {data.graded < data.submitted && (
        <Alert variant="warning">
          {t('statistics.notGraded', { graded: data.graded, submitted: data.submitted })}
        </Alert>
      )}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure
          label={t('statistics.averageGrade')}
          value={data.averageGrade === null ? '—' : number(data.averageGrade)}
          note={
            data.medianGrade !== null &&
            t('statistics.median', { median: number(data.medianGrade) })
          }
        />
        <Figure
          label={t('statistics.averagePoints')}
          value={percent(data.averagePercent)}
          note={
            data.averagePoints !== null &&
            t('statistics.pointsOf', {
              points: number(data.averagePoints),
              max: number(data.max),
            })
          }
        />
        <Figure
          label={t('statistics.passed')}
          value={t('statistics.passedOf', { passed: data.passed, graded: data.graded })}
          note={
            hasGrades &&
            t('statistics.ofGraded', { percent: percent((data.passed / data.graded) * 100) })
          }
        />
        <Figure
          label={t('statistics.aiKept')}
          value={share(data.ai)}
          note={data.ai.total > 0 && t('statistics.aiKeptNote', data.ai)}
        />
      </dl>

      <section className={PANEL}>
        <h2 className="text-lg font-bold">{t('statistics.distribution')}</h2>
        <ul className="mt-4 flex items-end justify-center gap-2 sm:gap-6">
          {data.grades.map((count, index) => (
            <li key={index} className="flex w-28 min-w-0 flex-col items-center gap-2">
              <span className="text-[13px] font-bold">{count}</span>
              <span
                aria-hidden="true"
                className={cn('w-full rounded-lg', index === 0 ? 'bg-destructive' : 'bg-primary')}
                style={{ height: `${(count / tallest) * 140}px` }}
              />
              <span className="text-[13px] text-muted-foreground">
                {t('statistics.grade', { grade: index + 5 })}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className={PANEL}>
        <h2 className="text-lg font-bold">{t('statistics.tasks')}</h2>
        <p className="mb-2 text-[13px] text-muted-foreground">{t('statistics.tasksNote')}</p>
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
            {tasks.map((task, index) => {
              // only when it is below the next one: a tie has no hardest task
              const next = tasks[1];
              const hardest =
                index === 0 &&
                next !== undefined &&
                (task.averagePercent ?? 0) < (next.averagePercent ?? 0);
              return (
                <tr key={task.taskId}>
                  <Td className="font-semibold">
                    <span className="mr-2">{task.title}</span>
                    {hardest && <Badge variant="late">{t('statistics.hardest')}</Badge>}
                  </Td>
                  <Td>
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="h-2 w-30 rounded-full bg-muted">
                        <span
                          className={cn(
                            'block h-full rounded-full',
                            hardest ? 'bg-warning' : 'bg-primary',
                          )}
                          style={{ width: `${task.averagePercent ?? 0}%` }}
                        />
                      </span>
                      <span className="font-bold">{percent(task.averagePercent)}</span>
                    </span>
                  </Td>
                  <Td>{share(task.tests)}</Td>
                  <Td>{share(task.ai)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </section>
    </>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string | false }) {
  return (
    <div className={PANEL}>
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-[28px] leading-tight font-bold">{value}</dd>
      {note && <dd className="text-[13px] text-muted-foreground">{note}</dd>}
    </div>
  );
}
