import { LIMITS, type Task, type TestCase } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { MinusCircleIcon } from '@phosphor-icons/react/dist/csr/MinusCircle';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field';
import { NumberInput } from '@/components/ui/number-input';
import { Textarea } from '@/components/ui/textarea';
import { leaveRow } from '@/lib/leaveRow';
import { cn } from 'cn';
import { AiDraft, type RequestDraft } from './AiDraft';
import { Select } from './formParts';
import { SectionCard } from './SectionCard';

export type TimeUnit = 'milliseconds' | 'seconds';

const MAX_HEIGHT = 256; // px; then a test scrolls, or a long output would make the page endless

/**
 * One line high, grows with its text. `field-sizing` does that too, but Firefox has none yet. A
 * single newline at the end (stdin and output end with one) doesn't count until the box is used. It
 * never shrinks when the focus leaves: that would move the button being pressed from under the mouse.
 */
function GrowingTextarea({ className, ...props }: ComponentProps<typeof Textarea>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const box = ref.current;
    if (!box) return;
    const full = box.value;
    const top = box.scrollTop; // measuring at full height would scroll a long text to its start
    const idleEnd = document.activeElement !== box && full.endsWith('\n');
    if (idleEnd) box.value = full.slice(0, -1); // restored below, before the browser paints
    box.style.height = 'auto';
    const height = box.scrollHeight + box.offsetHeight - box.clientHeight;
    box.style.height = `${Math.min(height, MAX_HEIGHT)}px`;
    box.style.overflowY = height > MAX_HEIGHT ? 'auto' : 'hidden';
    if (idleEnd) box.value = full;
    box.scrollTop = top;
  };
  useLayoutEffect(fit, [props.value]);
  // a narrower window wraps the text onto more lines
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <Textarea
      ref={ref}
      rows={1}
      className={cn('min-h-10 resize-none max-sm:min-h-11', className)}
      {...props}
      onFocus={(e) => {
        props.onFocus?.(e);
        fit();
      }}
    />
  );
}

/** The widths of the design's columns; the two fields share what is left on a narrower window. */
const ROW =
  'sm:grid sm:grid-cols-[94px_minmax(0,43fr)_minmax(0,33fr)_128px] sm:items-start sm:gap-3';

/** One test of a task, or of an AI draft of its tests. */
function TestRow({
  test,
  number,
  inputError,
  outputError,
  onChange,
  onRemove,
}: {
  test: TestCase;
  number: number;
  inputError: string | null;
  outputError: string | null;
  onChange: (patch: Partial<TestCase>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    // named, or every test's fields are only "Test input" and "Expected output" to a screen reader
    <div
      role="group"
      aria-label={t('student.publicTest', { number })}
      data-row
      tabIndex={-1}
      className={`${ROW} flex flex-col gap-3`}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-fit sm:mt-1"
        aria-label={t('exams.removeTest')}
        onClick={(event) => {
          leaveRow(event.currentTarget);
          onRemove();
        }}
      >
        <MinusCircleIcon aria-hidden="true" />
        {t('exams.remove')}
      </Button>
      <Field data-invalid={inputError !== null}>
        <FieldTitle className="sm:sr-only">{t('exams.fields.testInput')}</FieldTitle>
        <GrowingTextarea
          aria-label={t('exams.fields.testInput')}
          aria-invalid={inputError !== null}
          aria-describedby={inputError ? `${test.id}-input-error` : undefined}
          className="font-mono text-sm"
          value={test.input}
          onChange={(e) => onChange({ input: e.target.value })}
        />
        {inputError && <FieldError id={`${test.id}-input-error`}>{inputError}</FieldError>}
      </Field>
      <Field data-invalid={outputError !== null}>
        <FieldTitle className="sm:sr-only">{t('exams.fields.testOutput')}</FieldTitle>
        <GrowingTextarea
          aria-label={t('exams.fields.testOutput')}
          aria-invalid={outputError !== null}
          aria-describedby={outputError ? `${test.id}-output-error` : undefined}
          className="font-mono text-sm"
          value={test.expectedOutput}
          onChange={(e) => onChange({ expectedOutput: e.target.value })}
        />
        {outputError && <FieldError id={`${test.id}-output-error`}>{outputError}</FieldError>}
      </Field>
      <Field orientation="horizontal" className="sm:justify-center sm:pt-2.5">
        <Checkbox
          id={`${test.id}-hidden`}
          checked={test.visibility === 'hidden'}
          onCheckedChange={(checked) =>
            onChange({ visibility: checked === true ? 'hidden' : 'public' })
          }
        />
        <FieldLabel
          htmlFor={`${test.id}-hidden`}
          className="font-normal max-sm:min-h-11 sm:sr-only"
        >
          {t('exams.fields.hiddenTest')}
        </FieldLabel>
      </Field>
    </div>
  );
}

/** Section 2 of a task: its tests and the time one run may take (A2-urejanje; R5, R11). */
export function TaskTestsSection({
  task,
  update,
  errorText,
  timeUnit,
  onTimeUnitChange,
  requestDraft,
}: {
  task: Task;
  update: (patch: Partial<Task>) => void;
  errorText: (...path: (string | number)[]) => string | null;
  timeUnit: TimeUnit;
  onTimeUnitChange: (unit: TimeUnit) => void;
  /** Undefined where no draft can be asked for. */
  requestDraft?: RequestDraft;
}) {
  const { t } = useTranslation();
  const updateTest = (index: number, patch: Partial<TestCase>) =>
    update({ tests: task.tests.map((test, j) => (j === index ? { ...test, ...patch } : test)) });
  const language = languageOf(task);
  const timeError = errorText('timeLimitMs');
  const testsError = errorText('tests');
  // from sm up the rows hide their own titles, so their tests and the AI's draft need these
  const columnTitles = (
    <div aria-hidden="true" className={`${ROW} hidden text-sm font-semibold text-muted-foreground`}>
      <span />
      <span>{t('exams.fields.testInput')}</span>
      <span>{t('exams.fields.testOutput')}</span>
      <span className="text-center">{t('exams.fields.hiddenTest')}</span>
    </div>
  );

  return (
    <SectionCard title={t('exams.tests')}>
      {language === 'javascript' && (
        <p className="text-sm text-muted-foreground">{t('exams.testsHint.javascript')}</p>
      )}
      {language === 'sql' && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>{t('exams.testsHint.sql')}</p>
          <details>
            <summary className="w-fit cursor-pointer">{t('exams.testsHint.more')}</summary>
            <p className="mt-1">{t('exams.testsHint.sqlMore')}</p>
          </details>
        </div>
      )}
      {task.tests.length > 0 && columnTitles}
      {task.tests.map((test, index) => (
        <TestRow
          key={test.id}
          test={test}
          number={index + 1}
          inputError={errorText('tests', index, 'input')}
          outputError={errorText('tests', index, 'expectedOutput')}
          onChange={(patch) => updateTest(index, patch)}
          onRemove={() => update({ tests: task.tests.filter((_, j) => j !== index) })}
        />
      ))}
      {task.tests.length < LIMITS.publicTestsPerTask + LIMITS.hiddenTestsPerTask && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() =>
            update({
              tests: [
                ...task.tests,
                { id: crypto.randomUUID(), visibility: 'public', input: '', expectedOutput: '' },
              ],
            })
          }
        >
          <PlusIcon aria-hidden="true" />
          {t('exams.addTest')}
        </Button>
      )}
      {testsError && <FieldError>{testsError}</FieldError>}
      {/* the server drafts no SQL tests (api.md #34) */}
      {requestDraft && language !== 'sql' && (
        <AiDraft<TestCase>
          askLabel={t('aiDraft.tests')}
          disabled={task.instructions.trim() === ''}
          load={async () => {
            const draft = await requestDraft('tests');
            if (draft.part !== 'tests') throw new Error('The AI drafted the wrong part');
            return draft.tests;
          }}
          note={(number) => t('aiDraft.testsNote', { number })}
          onAccept={(tests) => update({ tests })}
        >
          {(drafted, setDrafted) => (
            <>
              {drafted.length > 0 && columnTitles}
              {drafted.map((test, index) => (
                <TestRow
                  key={test.id}
                  test={test}
                  number={index + 1}
                  inputError={null}
                  outputError={null}
                  onChange={(patch) =>
                    setDrafted(drafted.map((d) => (d.id === test.id ? { ...d, ...patch } : d)))
                  }
                  onRemove={() => setDrafted(drafted.filter((d) => d.id !== test.id))}
                />
              ))}
            </>
          )}
        </AiDraft>
      )}
      <Field data-invalid={timeError !== null} className="max-w-sm">
        <FieldLabel htmlFor="task-time-limit">{t('exams.fields.solvingTime')}</FieldLabel>
        <div className="flex gap-2">
          <NumberInput
            id="task-time-limit"
            className="min-w-0 flex-1"
            aria-invalid={timeError !== null}
            aria-describedby={timeError ? 'task-time-limit-error' : undefined}
            min={timeUnit === 'seconds' ? LIMITS.timeLimitMs.min / 1000 : LIMITS.timeLimitMs.min}
            max={timeUnit === 'seconds' ? LIMITS.timeLimitMs.max / 1000 : LIMITS.timeLimitMs.max}
            step={timeUnit === 'seconds' ? 0.001 : 1}
            value={timeUnit === 'seconds' ? task.timeLimitMs / 1000 : task.timeLimitMs}
            format={timeUnit === 'seconds' ? (value) => value.toFixed(3) : undefined}
            onChange={(value) =>
              update({ timeLimitMs: Math.round(timeUnit === 'seconds' ? value * 1000 : value) })
            }
          />
          <div className="w-44 shrink-0">
            <Select
              aria-label={t('exams.fields.timeUnit')}
              value={timeUnit}
              onChange={(e) => onTimeUnitChange(e.target.value as TimeUnit)}
            >
              <option value="milliseconds">{t('exams.timeUnits.milliseconds')}</option>
              <option value="seconds">{t('exams.timeUnits.seconds')}</option>
            </Select>
          </div>
        </div>
        {timeError && <FieldError id="task-time-limit-error">{timeError}</FieldError>}
      </Field>
    </SectionCard>
  );
}
