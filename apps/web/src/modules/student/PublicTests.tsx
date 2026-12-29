import type { StudentTask } from '@codemark/contracts';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TestCase } from '@/components/ui/test-case';
import { errorKey } from '@/lib/api';
import { useRunner } from '@/lib/runner/useRunner';
import { runPublicTests } from './runPublicTests';

/** The last run of a task's public tests; it speaks only for this code and this task. */
export type TestRun = { task: StudentTask; code: string; passed: number; total: number };

/** The run button, and the tabs with the results: in `results` when the page gives one, else below. */
export function PublicTests({
  task,
  code,
  results: container,
  saveNote,
  onTested,
}: {
  task: StudentTask;
  code: string;
  results?: HTMLElement | null;
  /** When the code was last saved, next to the note about the results (Figma A3). */
  saveNote?: ReactNode;
  /** A finished run, for the finish overview. */
  onTested?: (run: TestRun) => void;
}) {
  const { t } = useTranslation();
  const runner = useRunner();

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);

  const [checked, setChecked] = useState<{
    task: StudentTask;
    code: string;
    results: Awaited<ReturnType<typeof runPublicTests>>;
  } | null>(null);

  async function run() {
    if (running || task.publicTests.length === 0) {
      return;
    }

    setRunning(true);
    setError(null);
    setChecked(null);

    try {
      const results = await runPublicTests(runner, task, code);

      setChecked({ task, code, results });
      onTested?.({
        task,
        code,
        passed: results.filter((result) => result.passed).length,
        total: results.length,
      });
    } catch (error: unknown) {
      console.error(error);
      setError(errorKey(error));
    } finally {
      setRunning(false);
    }
  }

  const tests = task.publicTests.map((test, index) => ({
    test,
    name: t('student.publicTest', { number: index + 1 }),
    result:
      checked?.task === task
        ? checked.results.find((result) => result.testId === test.id)
        : undefined,
  }));

  const tabs = (
    <Tabs defaultValue="tests" className="gap-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 border-b px-5">
        <TabsList className="border-b-0">
          <TabsTrigger value="tests">{t('student.testResults')}</TabsTrigger>
          <TabsTrigger value="output">{t('student.programOutput')}</TabsTrigger>
        </TabsList>
        <div className="flex flex-wrap gap-x-6 py-2 text-xs text-muted-foreground">
          <p>{t('student.publicTestsNote')}</p>
          {saveNote}
        </div>
      </div>

      <div role="status" aria-busy={running} className="px-3 py-2.5">
        {checked && (checked.code !== code || checked.task !== task) && (
          <p className="px-3 pb-2 text-sm text-muted-foreground">{t('student.publicTestsStale')}</p>
        )}

        <TabsContent value="tests" className="space-y-1.5">
          {task.publicTests.length === 0 && (
            <p className="px-3 text-muted-foreground">{t('student.noPublicTests')}</p>
          )}

          {tests.map(({ test, name, result }) => (
            <TestCase
              key={test.id}
              name={name}
              input={test.input}
              expectedOutput={test.expectedOutput}
              result={result}
              language={task.language}
              hasOutputTab
            />
          ))}
        </TabsContent>

        <TabsContent value="output" className="space-y-3 px-3">
          {!tests.some(({ result }) => result) && (
            <p className="text-muted-foreground">
              {t(task.publicTests.length === 0 ? 'student.noPublicTests' : 'student.noOutput')}
            </p>
          )}

          {tests.map(
            ({ test, name, result }) =>
              result && (
                <article key={test.id} className="space-y-1">
                  <h4 className="text-[13px] font-semibold">{name}</h4>
                  <p className="font-mono text-xs text-muted-foreground">
                    {t('student.testExitCode', { code: result.exitCode })}
                  </p>
                  {result.timedOut && (
                    <p className="text-xs text-destructive">{t('student.testTimedOut')}</p>
                  )}
                  {result.stderr && (
                    <div className="font-mono text-xs text-muted-foreground">
                      <p>{t('student.testStderr')}:</p>
                      <pre className="font-mono break-words whitespace-pre-wrap">
                        {result.stderr}
                      </pre>
                    </div>
                  )}
                </article>
              ),
          )}
        </TabsContent>
      </div>
    </Tabs>
  );

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11 w-full"
        disabled={running || task.publicTests.length === 0}
        onClick={() => void run()}
      >
        <PlayIcon aria-hidden="true" />
        {t(running ? 'student.runningPublicTests' : 'student.runPublicTests')}
      </Button>

      {error && <Alert>{t(error)}</Alert>}

      {container === undefined ? tabs : container && createPortal(tabs, container)}
    </div>
  );
}
