import type { StudentTask } from '@codemark/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { errorKey } from '@/lib/api';
import { useRunner } from '@/lib/runner/useRunner';
import { runPublicTests } from './runPublicTests';

export function PublicTests({ task, code }: { task: StudentTask; code: string }) {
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
    } catch (error: unknown) {
      console.error(error);
      setError(errorKey(error));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border p-3">
      <Button
        type="button"
        variant="outline"
        disabled={running || task.publicTests.length === 0}
        onClick={() => void run()}
      >
        {t(running ? 'student.runningPublicTests' : 'student.runPublicTests')}
      </Button>

      <p className="text-sm text-muted-foreground">{t('student.publicTestsNote')}</p>

      {task.publicTests.length === 0 && <p>{t('student.noPublicTests')}</p>}

      {error && (
        <p role="alert" className="text-destructive">
          {t(error)}
        </p>
      )}

      {checked && (checked.code !== code || checked.task !== task) && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('student.publicTestsStale')}
        </p>
      )}

      <div role="status" aria-busy={running} className="space-y-3">
        {task.publicTests.map((test, index) => {
          const result =
            checked?.task === task
              ? checked.results.find((result) => result.testId === test.id)
              : undefined;

          return (
            <article key={test.id} className="space-y-2 rounded border p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <h4 className="font-medium">{t('student.publicTest', { number: index + 1 })}</h4>

                {result && (
                  <span className={result.passed ? 'font-medium' : 'text-destructive'}>
                    {t(result.passed ? 'student.testPassed' : 'student.testFailed')}
                  </span>
                )}
              </div>

              <p className="text-sm">{t('student.testInput')}</p>
              <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2 text-sm">
                {test.input}
              </pre>

              <p className="text-sm">{t('student.expectedOutput')}</p>
              <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2 text-sm">
                {test.expectedOutput}
              </pre>

              {result && (
                <>
                  <p className="text-sm">{t('student.actualOutput')}</p>
                  <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2 text-sm">
                    {result.stdout}
                  </pre>

                  {result.stderr && (
                    <>
                      <p className="text-sm">{t('student.testStderr')}</p>
                      <pre className="whitespace-pre-wrap break-words rounded bg-muted p-2 text-sm">
                        {result.stderr}
                      </pre>
                    </>
                  )}

                  {result.timedOut && (
                    <p className="text-destructive">{t('student.testTimedOut')}</p>
                  )}

                  <p className="text-sm">{t('student.testExitCode', { code: result.exitCode })}</p>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
