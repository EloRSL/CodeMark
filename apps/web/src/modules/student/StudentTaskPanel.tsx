import type { Receipt, StudentTask } from '@codemark/contracts';
import { cn } from 'cn';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { MarkdownContent } from '@/modules/exams/MarkdownContent';
import { PublicTests } from './PublicTests';
import { SubmitCode } from './SubmissionForm';

// the window less the header (61px) and, in the demo, its banner above it (36px)
const FILL_WINDOW =
  import.meta.env.VITE_DEMO_MODE === 'true'
    ? 'lg:min-h-[calc(100dvh-97px)]'
    : 'lg:min-h-[calc(100dvh-61px)]';

/** One task: what to do and the two buttons on the left, the editor and the results on the right. */
export function StudentTaskPanel({
  task,
  autocomplete,
  examId,
  version,
  closesAt,
  timeIsUp,
  timeLeft,
  submissionDisabled = false,
  offScreen = false,
  previousReceipt,
  onSubmitted,
  onFailed,
  onNext,
}: {
  task: StudentTask;
  autocomplete: boolean;
  examId: string;
  version: number;
  closesAt: string | null;
  timeIsUp: boolean;
  timeLeft?: ReactNode;
  submissionDisabled?: boolean;
  offScreen?: boolean;
  previousReceipt?: Receipt;
  onSubmitted: (receipt: Receipt) => void;
  onFailed?: () => void;
  onNext?: () => void;
}) {
  const { t } = useTranslation();
  const [editedCode, setCode] = useState<string | null>(null);
  const [results, setResults] = useState<HTMLDivElement | null>(null);
  const code = editedCode ?? task.starterCode;
  const points = task.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);

  return (
    <article className={cn('grid lg:grid-cols-[540px_minmax(0,1fr)]', FILL_WINDOW)}>
      <div className="min-w-0 space-y-3.5 px-4 py-5 sm:px-6 lg:border-r lg:pt-[69px]">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5">
            <h2 className="text-2xl font-bold break-words">{task.title}</h2>
            <p className="text-base text-muted-foreground">
              ({t('student.taskPoints', { count: points })})
            </p>
          </div>
          {timeLeft}
        </div>

        <section className="text-[15px]">
          <h3 className="sr-only">{t('student.instructions')}</h3>
          <MarkdownContent source={task.instructions} />
        </section>

        {task.tips && (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold">{t('student.tips')}</h3>
            <MarkdownContent source={task.tips} />
          </section>
        )}

        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-1.5 font-bold">
                {t('student.rubric')}
              </th>
              <th scope="col" className="py-1.5 text-right font-bold">
                {t('student.points')}
              </th>
            </tr>
          </thead>
          <tbody>
            {task.criteria.map((criterion) => (
              <tr key={criterion.id} className="border-b align-top">
                <td className="py-1.5 break-words">
                  {criterion.name}
                  <div className="text-muted-foreground">
                    <MarkdownContent source={criterion.description} />
                  </div>
                </td>
                <td className="py-1.5 pl-3 text-right">{criterion.maxPoints}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <PublicTests task={task} code={code} results={results} />

        {previousReceipt && previousReceipt.version < version && (
          <Alert variant="warning" role="status">
            <p>{t('student.canSubmitAgain')}</p>
          </Alert>
        )}

        <SubmitCode
          examId={examId}
          taskId={task.id}
          version={version}
          closesAt={closesAt}
          timeIsUp={timeIsUp}
          disabled={submissionDisabled}
          offScreen={offScreen}
          code={code}
          receipt={previousReceipt}
          onSubmitted={onSubmitted}
          onFailed={onFailed}
          onNext={onNext}
        />
      </div>

      <section className="flex min-w-0 flex-col bg-background">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-3 pb-1">
          <h3 className="text-[15px] font-bold">{t('student.code')}</h3>
          <p className="text-xs text-muted-foreground">{t('student.nameWarning')}</p>
        </div>

        <div className="px-5 pt-2 pb-3 [&_.cm-content]:min-h-96! [&_.cm-editor]:rounded-lg! [&_.cm-editor]:bg-card">
          <CodeEditor
            value={code}
            onChange={setCode}
            autocomplete={autocomplete}
            label={t('student.code')}
          />
        </div>

        <div ref={setResults} className="flex-1 border-t bg-card" />
      </section>
    </article>
  );
}
