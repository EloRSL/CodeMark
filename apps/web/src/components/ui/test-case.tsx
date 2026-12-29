import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle';
import { cn } from 'cn';
import type { Language } from '@codemark/contracts';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PYTHON_COLOURS } from '@/lib/editor/pythonColours';

// numbers with their punctuation, True, False or None
const NUMERIC = /^(?=\D*\d)[\s\d.,+\-()[\]{}]+$|^(True|False|None)$/;

/**
 * "Label: value" on one line, as Figma has it. A value is data, not source, so it is shown as
 * the Python literal it would be: a number as it is, text as a quoted string, in the editor's
 * colours. `plain` shows it as it is, for a task in another language.
 */
function Output({
  label,
  value,
  failed,
  plain,
}: {
  label: string;
  value: string;
  failed?: boolean;
  plain: boolean;
}) {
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
        style={
          plain ? undefined : { color: numeric ? PYTHON_COLOURS.number : PYTHON_COLOURS.string }
        }
      >
        {plain || numeric ? text : literal}
      </span>
    </p>
  );
}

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
  const plain = language !== 'python';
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
        <h4 className="text-[13px] font-semibold">{name}</h4>
        {result && (
          <span className="sr-only">
            {t(result.passed ? 'student.testPassed' : 'student.testFailed')}
          </span>
        )}
      </div>

      <div className="space-y-0.5 pl-[26px] font-mono text-xs text-muted-foreground">
        {input !== undefined && (
          <Output label={t('student.testInput')} value={input} plain={plain} />
        )}
        {result && (
          <Output
            label={t('student.actualOutput')}
            value={result.stdout}
            failed={!result.passed}
            plain={plain}
          />
        )}
        {expectedOutput !== undefined && (
          <Output label={t('student.expectedOutput')} value={expectedOutput} plain={plain} />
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
