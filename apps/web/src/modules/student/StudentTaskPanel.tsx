import type { LateDecision, Receipt, StudentTask } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { cn } from 'cn';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { Instructions } from '@/modules/exams/Instructions';
import { pointsOf } from '@/modules/exams/criteria';
import { MarkdownContent } from '@/modules/exams/MarkdownContent';
import { PublicTests, type TestRun } from './PublicTests';
import { SubmitCode } from './SubmissionForm';
import { CodeFileDrop } from './CodeFileDrop';
import { receiptTime } from './ReceiptDetails';
import { useCodeAutosave } from './useCodeAutosave';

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
  practice = false,
  storageKey,
  submissionDisabled = false,
  offScreen = false,
  previousReceipt,
  lateDecision,
  editedCode,
  typedCode,
  onCodeChange,
  onTested,
  onSubmitted,
  onFailed,
  onSubmittingChange,
  onRetryingChange,
  onExamClosed,
  onNext,
  onSaveFailedChange,
}: {
  task: StudentTask;
  autocomplete: boolean;
  examId: string;
  version: number;
  closesAt: string | null;
  timeIsUp: boolean;
  practice?: boolean;
  /** Where this task's code is saved in the browser (S14). */
  storageKey: string;
  submissionDisabled?: boolean;
  offScreen?: boolean;
  previousReceipt?: Receipt;
  lateDecision?: LateDecision;
  /** What the student typed; undefined before that. The page keeps it for the finish overview. */
  editedCode?: string;
  /** What was typed in this tab, which is what it saves; undefined for code it only loaded. */
  typedCode?: string;
  onCodeChange: (code: string) => void;
  onTested?: (run: TestRun) => void;
  onSubmitted: (receipt: Receipt) => void;
  onFailed?: () => void;
  onSubmittingChange: (submitting: boolean) => void;
  onRetryingChange?: (retrying: boolean) => void;
  onExamClosed: () => void;
  onNext?: () => void;
  /** The page shows one banner while the code of any task can't be saved. */
  onSaveFailedChange?: (storageKey: string, failed: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const saved = useCodeAutosave(storageKey, typedCode);
  const saveFailed = saved === 'failed';
  useEffect(() => {
    onSaveFailedChange?.(storageKey, saveFailed);
    return () => onSaveFailedChange?.(storageKey, false);
  }, [onSaveFailedChange, storageKey, saveFailed]);
  const [results, setResults] = useState<HTMLDivElement | null>(null);
  const code = editedCode ?? task.starterCode;
  const points = pointsOf(task);
  const language = languageOf(task);

  return (
    <article className={cn('grid lg:grid-cols-[540px_minmax(0,1fr)]', FILL_WINDOW)}>
      <div className="min-w-0 space-y-3.5 px-4 py-5 sm:px-6 lg:border-r lg:pt-[69px]">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5">
            <h2 className="text-xl font-bold break-words">{task.title}</h2>
            <p className="text-base text-muted-foreground">
              ({t('student.taskPoints', { count: points })})
            </p>
            {practice && <Badge variant="open">{t('student.practice')}</Badge>}
          </div>
        </div>

        <section className="text-base">
          <h3 className="sr-only">{t('student.instructions')}</h3>
          <Instructions source={task.instructions} />
          {language !== 'python' && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t(`student.languageHint.${language}`)}
            </p>
          )}
        </section>

        {task.tips && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t('student.tips')}</h3>
            <MarkdownContent source={task.tips} />
          </section>
        )}

        <table className="w-full text-left text-sm">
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
      </div>

      <section className="flex min-w-0 flex-col bg-background">
        {/* over the code, so both buttons stay in view (below it on a phone) */}
        <div className="flex flex-wrap items-center gap-2 border-b bg-card px-4 py-2 max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:order-last max-lg:border-t lg:sticky lg:top-0 lg:z-10 [&>[data-slot=alert]]:w-full">
          {previousReceipt && previousReceipt.version < version && (
            <Alert variant="warning" role="status">
              <p>{t('student.canSubmitAgain')}</p>
            </Alert>
          )}
          <PublicTests
            task={task}
            code={code}
            results={results}
            onTested={onTested}
            saveNote={
              saved === 'failed' ? (
                <p>{t('student.autosaveOff')}</p>
              ) : (
                saved !== null && (
                  <p>{t('student.savedAt', { time: receiptTime(saved, i18n.language) })}</p>
                )
              )
            }
          />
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
            lateDecision={lateDecision}
            onSubmitted={onSubmitted}
            onFailed={onFailed}
            onSubmittingChange={onSubmittingChange}
            onRetryingChange={onRetryingChange}
            onExamClosed={onExamClosed}
            onNext={onNext}
          />
        </div>

        <CodeFileDrop
          code={code}
          onCode={onCodeChange}
          header={
            <div className="flex flex-1 flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-bold">
                {t('student.code')} ({t(`languages.${language}`)})
              </h3>
              <p className="text-xs text-muted-foreground">{t('student.nameWarning')}</p>
            </div>
          }
        >
          {/* lower on a small laptop, so the results under it are in view after a run */}
          <div className="px-5 pt-2 pb-3 [&_.cm-content]:min-h-[clamp(200px,calc(100dvh-440px),384px)]!">
            <CodeEditor
              value={code}
              onChange={onCodeChange}
              autocomplete={autocomplete}
              language={task.language}
              label={t('student.code')}
            />
          </div>
        </CodeFileDrop>

        <div ref={setResults} className="flex-1 border-t bg-card" />
      </section>
    </article>
  );
}
