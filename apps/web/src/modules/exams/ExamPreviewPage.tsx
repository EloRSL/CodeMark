import { buildStudentView } from '@codemark/core';
import type { ExamContent } from '@codemark/contracts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useOutletContext, useParams } from 'react-router';
import { api, errorKey } from '@/lib/api';
import { TaskTextContent } from './TaskTextContent';

/** The design's columns: a wide input and a narrower output (A2-predogled). */
const TEST_ROW = 'grid gap-3 sm:grid-cols-[minmax(0,560px)_minmax(0,300px)]';

export function ExamPreviewPage() {
  const { examId = '' } = useParams();
  const { t } = useTranslation();
  const draft = useOutletContext<ExamContent | null>();
  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
    enabled: draft === null,
  });
  const content = draft ?? (detail.data?.role === 'professor' ? detail.data.draft : null);

  if (draft === null && detail.isLoading) return <p>{t('common.loading')}</p>;
  if (draft === null && detail.isError)
    return (
      <p role="alert" className="text-destructive">
        {t(errorKey(detail.error))}
      </p>
    );
  if (!content) return null;

  const view = buildStudentView(content);
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      <h1 className="text-[28px] leading-tight font-bold">{t('exams.preview')}</h1>
      {view.tasks.map((task) => (
        <article
          key={task.id}
          className="flex flex-col gap-3 rounded-xl border bg-card p-6 max-sm:p-4"
        >
          <h2 className="text-xl font-bold">{task.title}</h2>
          <TaskTextContent task={task} />
          <ul className="flex list-disc flex-col gap-3 pl-5 text-sm">
            {task.criteria.map((criterion) => (
              <li key={criterion.id}>
                {criterion.name}: {criterion.maxPoints}
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-muted-foreground">
            {t('exams.publicTests')}: {task.publicTests.length} · {t('exams.hiddenTests')}:{' '}
            {task.hiddenTestCount}
          </p>
          {task.publicTests.length > 0 && (
            <div className={TEST_ROW}>
              <p className="text-[13px] text-muted-foreground">{t('exams.fields.testInput')}</p>
              <p className="text-[13px] text-muted-foreground">{t('exams.fields.testOutput')}</p>
            </div>
          )}
          {task.publicTests.map((test) => (
            <div key={test.id} className={TEST_ROW}>
              <pre className="overflow-x-auto rounded-lg border bg-card px-3 py-[9px] font-mono text-[13px]">
                {test.input}
              </pre>
              <pre className="overflow-x-auto rounded-lg border bg-card px-3 py-[9px] font-mono text-[13px]">
                {test.expectedOutput}
              </pre>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
