import type { ExamStatistics } from '@codemark/contracts';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { Fragment, type ReactNode } from 'react';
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
        <h1 className="text-xl font-bold">{t('statistics.title')}</h1>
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
  const percent = (value: number) =>
    new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 0 }).format(
      value / 100,
    );
  const share = (count: number, total: number) => (total === 0 ? 0 : (count / total) * 100);
  const hasGrades = data.graded > 0;
  const hasAi = data.ai.total > 0;
  const tallest = Math.max(...data.grades, 1);
  const tasks = data.tasks.toSorted((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0));

  const counts = ({ count, total }: { count: number; total: number }) =>
    total === 0 ? (
      '—'
    ) : (
      <>
        <span className="font-bold">{percent(share(count, total))}</span>{' '}
        <span className="ml-1 whitespace-nowrap text-muted-foreground">
          {t('statistics.of', { count, total })}
        </span>
      </>
    );

  return (
    <>
      {data.graded < data.submitted && (
        <p className="text-sm font-semibold">
          {hasGrades
            ? t('statistics.notGraded', { graded: data.graded, submitted: data.submitted })
            : t('statistics.noGrades')}
        </p>
      )}
      <div className="grid gap-x-16 gap-y-8 lg:grid-cols-2">
        <section>
          <h2 className="text-base font-bold">{t('statistics.summary')}</h2>
          <dl className="mt-2">
            <Fact
              label={t('statistics.submitted')}
              value={t('statistics.of', { count: data.submitted, total: data.students })}
              note={percent(share(data.submitted, data.students))}
            />
            {hasGrades && (
              <>
                <Fact
                  label={t('statistics.passed')}
                  value={t('statistics.of', { count: data.passed, total: data.graded })}
                  note={percent(share(data.passed, data.graded))}
                />
                <Fact
                  label={t('statistics.averageGrade')}
                  value={number(data.averageGrade!)}
                  note={t('statistics.median', { median: number(data.medianGrade!) })}
                />
                <Fact
                  label={t('statistics.averagePoints')}
                  value={t('statistics.of', {
                    count: number(data.averagePoints!),
                    total: number(data.max),
                  })}
                  note={percent(data.averagePercent!)}
                />
              </>
            )}
          </dl>
        </section>

        {hasGrades && (
          <section>
            <h2 className="text-base font-bold">{t('statistics.distribution')}</h2>
            <p className="text-sm text-muted-foreground">{t('statistics.distributionNote')}</p>
            <ul className="mt-4 grid max-w-xl grid-cols-6 items-end border-b">
              {data.grades.map((count, index) => (
                <li key={index} className="flex flex-col items-center gap-1">
                  <span className="sr-only">
                    {t('statistics.gradeCount', { grade: index + 5, count })}
                  </span>
                  <span aria-hidden="true" className="text-base font-bold">
                    {count}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'w-10 rounded-t-sm',
                      index === 0 ? 'bg-destructive' : 'bg-primary',
                    )}
                    style={{ height: `${(count / tallest) * 150}px` }}
                  />
                </li>
              ))}
            </ul>
            <div aria-hidden="true" className="grid max-w-xl grid-cols-6 pt-1 text-center text-sm">
              {data.grades.map((_, index) => (
                <span key={index} className="font-semibold">
                  {index + 5}
                </span>
              ))}
              <span className="text-muted-foreground">{t('statistics.failing')}</span>
              <span className="col-span-5 text-muted-foreground">{t('statistics.passing')}</span>
            </div>
          </section>
        )}
      </div>

      <section className={PANEL}>
        <h2 className="text-base font-bold">{t('statistics.tasks')}</h2>
        {hasGrades && <p className="text-sm text-muted-foreground">{t('statistics.tasksNote')}</p>}
        <Table className="min-w-[560px] [&_td]:align-middle [&_tr:last-child>td]:border-b-0">
          <thead>
            <tr>
              <Th>{t('statistics.task')}</Th>
              {hasGrades && <Th>{t('statistics.taskPoints')}</Th>}
              <Th>{t('statistics.testsPassed')}</Th>
              {hasAi && <Th>{t('statistics.aiKept')}</Th>}
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.taskId}>
                <Td className="font-semibold">{task.title}</Td>
                {hasGrades && (
                  <Td>
                    <Bar percent={task.averagePercent!}>{percent(task.averagePercent!)}</Bar>
                  </Td>
                )}
                <Td>{counts(task.tests)}</Td>
                {hasAi && <Td>{counts(task.ai)}</Td>}
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      {hasAi && (
        <section className={PANEL}>
          <h2 className="text-base font-bold">{t('statistics.ai')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('statistics.aiNote', { total: data.ai.total })}
          </p>
          <dl className="mt-3 grid max-w-xl grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-sm">
            {(['count', 'higher', 'lower'] as const).map((key) => (
              <Fragment key={key}>
                <dt>{t(`statistics.aiPoints.${key}`)}</dt>
                <dd>
                  <Bar percent={share(data.ai[key], data.ai.total)}>
                    {data.ai[key]}{' '}
                    <span className="ml-1 font-normal text-muted-foreground">
                      {percent(share(data.ai[key], data.ai.total))}
                    </span>
                  </Bar>
                </dd>
              </Fragment>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 border-b py-2.5 last:border-b-0">
      <dt className="text-sm max-sm:basis-full sm:w-48">{label}</dt>
      <dd className="text-xl font-bold">{value}</dd>
      <dd className="text-sm text-muted-foreground">{note}</dd>
    </div>
  );
}

/** A share as a bar; the number next to it says it for everyone. */
function Bar({ percent, children }: { percent: number; children: ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden="true" className="h-3 w-24 rounded-sm bg-muted sm:w-40 lg:w-64">
        <span className="block h-full rounded-sm bg-primary" style={{ width: `${percent}%` }} />
      </span>
      <span className="font-bold whitespace-nowrap">{children}</span>
    </span>
  );
}
