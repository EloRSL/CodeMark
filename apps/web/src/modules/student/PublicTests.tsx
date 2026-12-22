import type { StudentTask } from '@codemark/contracts';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle';
import { cn } from 'cn';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PYTHON_COLOURS } from '@/lib/editor/pythonColours';
import { errorKey } from '@/lib/api';
import { useRunner } from '@/lib/runner/useRunner';
import { runPublicTests } from './runPublicTests';

// numbers with their punctuation, True, False or None
const NUMERIC = /^(?=\D*\d)[\s\d.,+\-()[\]{}]+$|^(True|False|None)$/;

/**
 * "Label: value" on one line, as Figma A3 has it. A value is data, not source, so it is shown as
 * the Python literal it would be: a number as it is, text as a quoted string, in the editor's
 * colours.
 */
function Output({ label, value, failed }: { label: string; value: string; failed?: boolean }) {
  const text = value.replace(/\n$/, '');
  const numeric = NUMERIC.test(text);
  const quote = text.includes('"') && !text.includes("'") ? "'" : '"';
  // only a text with both marks needs an escape
  const literal = `${quote}${text.replaceAll(quote, `\\${quote}`)}${quote}`;
  return (
    <p className={cn('flex gap-[1ch]', failed && 'text-destructive')}>
      <span className="shrink-0">{label}:</span>
      <span
        className="min-w-0 break-words whitespace-pre-wrap"
        style={{ color: numeric ? PYTHON_COLOURS.number : PYTHON_COLOURS.string }}
      >
        {numeric ? text : literal}
      </span>
    </p>
  );
}

/** The run button, and the tabs with the results: in `results` when the page gives one, else below. */
export function PublicTests({
  task,
  code,
  results: container,
  saveNote,
}: {
  task: StudentTask;
  code: string;
  results?: HTMLElement | null;
  /** When the code was last saved, next to the note about the results (Figma A3). */
  saveNote?: ReactNode;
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
        <TabsList className="overflow-visible border-b-0">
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

          {tests.map(({ test, name, result }) => {
            const Icon = result?.passed ? CheckCircleIcon : XCircleIcon;
            return (
              <article
                key={test.id}
                className={cn(
                  'space-y-1 rounded-lg px-3 py-1.5',
                  result && !result.passed && 'bg-destructive-bg',
                )}
              >
                <div className="flex items-center gap-2">
                  {result && (
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        'size-[18px] shrink-0',
                        result.passed ? 'text-primary' : 'text-destructive',
                      )}
                    />
                  )}
                  <h4 className="text-[13px] font-semibold">{name}</h4>
                  {result && (
                    <span className="sr-only">
                      {t(result.passed ? 'student.testPassed' : 'student.testFailed')}
                    </span>
                  )}
                </div>

                <div className="space-y-0.5 pl-[26px] font-mono text-xs text-muted-foreground">
                  <Output label={t('student.testInput')} value={test.input} />
                  {result && (
                    <Output
                      label={t('student.actualOutput')}
                      value={result.stdout}
                      failed={!result.passed}
                    />
                  )}
                  <Output label={t('student.expectedOutput')} value={test.expectedOutput} />
                  {/* without this, a crash would look like a program that printed nothing */}
                  {result && !result.passed && (result.timedOut || result.exitCode !== 0) && (
                    <p className="font-sans text-destructive">
                      {t(result.timedOut ? 'student.testTimedOut' : 'student.testCrashed')}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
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
