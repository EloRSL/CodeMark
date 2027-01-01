import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle';
import { cn } from 'cn';
import type { Language } from '@codemark/contracts';
import { memo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { testValue } from '@/lib/editor/testValue';

/**
 * "Label: value" on one line, as Figma has it, the value in the editor's colours. Memoized, so
 * typing in the editor doesn't parse every test's value again.
 */
const Output = memo(function Output({
  label,
  value,
  failed,
  language,
  isInput = false,
}: {
  label: string;
  value: string;
  failed?: boolean;
  language: Language;
  isInput?: boolean;
}) {
  const { t } = useTranslation();
  // no output at all would look like a missing value
  const nothing = !isInput && value.replace(/\n$/, '') === '';
  return (
    <p className={cn('flex gap-[1ch]', !isInput && 'output', failed && 'text-destructive')}>
      <span className="shrink-0 font-sans">{label}:</span>
      <span className="min-w-0 break-words whitespace-pre-wrap">
        {nothing ? t('student.emptyOutput') : testValue(value, language, isInput)}
      </span>
    </p>
  );
});

/** One test: its input, the actual output once it ran, and the expected output (DESIGN.md 5). */
export function TestCase({
  name,
  input,
  expectedOutput,
  result,
  language = 'python',
  hasOutputTab,
  children,
}: {
  name: string;
  /** Undefined when the test's task no longer has it: then only the result shows. */
  input?: string;
  expectedOutput?: string;
  result?: { passed: boolean; timedOut: boolean; exitCode: number; stdout: string };
  /** The task's; Python without one. */
  language?: Language | undefined;
  /** The page has a "Program output" tab to point at; only the exam page does. */
  hasOutputTab?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const Icon = result?.passed ? CheckCircleIcon : XCircleIcon;
  return (
    <article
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
        <h4 className="text-sm font-semibold">{name}</h4>
        {result && (
          <span className="sr-only">
            {t(result.passed ? 'student.testPassed' : 'student.testFailed')}
          </span>
        )}
      </div>

      <div
        className={cn(
          'grid gap-x-6 gap-y-1 pl-[26px] font-mono text-xs text-muted-foreground',
          'sm:grid-cols-2 sm:[&>:not(.output)]:col-span-full',
        )}
      >
        {input !== undefined && (
          <Output label={t('student.testInput')} value={input} language={language} isInput />
        )}
        {result && (
          <Output
            label={t('student.actualOutput')}
            value={result.stdout}
            failed={!result.passed}
            language={language}
          />
        )}
        {expectedOutput !== undefined && (
          <Output label={t('student.expectedOutput')} value={expectedOutput} language={language} />
        )}
        {/* without this, a crash would look like a program that printed nothing */}
        {result && !result.passed && (result.timedOut || result.exitCode !== 0) && (
          <p className="font-sans text-destructive">
            {t(
              result.timedOut
                ? 'student.testTimedOut'
                : hasOutputTab
                  ? 'student.testCrashed'
                  : 'review.testCrashed',
            )}
          </p>
        )}
        {children}
      </div>
    </article>
  );
}
