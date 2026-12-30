import { buildStudentView, languageOf } from '@codemark/core';
import type { ExamContent } from '@codemark/contracts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useOutletContext, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { isClosed } from '@/lib/examState';
import { TrialGrade } from '@/modules/grading';
import { TaskTextContent } from './TaskTextContent';

/** The design's columns: a wide input and a narrower output (A2-predogled). */
const TEST_ROW = 'grid gap-3 sm:grid-cols-[minmax(0,560px)_minmax(0,300px)]';

export function ExamPreviewPage() {
  const { t } = useTranslation();
  const { examId = '' } = useParams();
  const content = useOutletContext<ExamContent>();
  // the exam page's own read, never a second one: here only for the state, for the trial grading
  const detail = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
    refetchOnMount: false,
  });
  const view = buildStudentView(content);
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      <h2 className="text-[28px] leading-tight font-bold">{t('exams.preview')}</h2>
      {view.tasks.map((task, index) => {
        const language = languageOf(task);
        return (
          <article
            key={task.id}
            className="flex flex-col gap-3 rounded-xl border bg-card p-6 max-sm:p-4"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-xl font-bold">{task.title}</h3>
              {language !== 'python' && (
                <Badge variant="closed">{t(`languages.${language}`)}</Badge>
              )}
            </div>
            <TaskTextContent task={task} />
            {language !== 'python' && (
              <p className="text-[13px] text-muted-foreground">
                {t(`student.languageHint.${language}`)}
              </p>
            )}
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
            {/* The AI grades the saved draft, which a closed exam can't bring up to the screen.
              The student view has no criterion kinds; a task without an "ai" one can't be tried. */}
            {detail.data &&
              !isClosed(detail.data.exam.state) &&
              content.tasks[index]!.criteria.some((criterion) => criterion.kind === 'ai') && (
                <TrialGrade examId={examId} task={content.tasks[index]!} />
              )}
          </article>
        );
      })}
    </div>
  );
}
