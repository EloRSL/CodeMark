import { Task as TaskSchema, type Task } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import type { RequestDraft } from './AiDraft';
import { schemaValidationKey, schemaValidationValues } from './schemaValidation';
import { TaskScoringSection } from './TaskScoringSection';
import { TaskTestsSection, type TimeUnit } from './TaskTestsSection';
import { TaskTextSection } from './TaskTextSection';

export type { TimeUnit };

/** The three sections of one task: its text, its tests and its scoring (A2-urejanje). */
export function TaskEditor({
  task,
  timeUnit,
  onTimeUnitChange,
  onChange,
  readOnly,
  languageLocked,
  requestDraft,
}: {
  task: Task;
  timeUnit: TimeUnit;
  onTimeUnitChange: (unit: TimeUnit) => void;
  onChange: (task: Task) => void;
  /** The exam is closed. The page disables the fields; the code editor isn't one, so it is told. */
  readOnly: boolean;
  /** The task is published: answers already submitted would run as another language. */
  languageLocked: boolean;
  requestDraft?: RequestDraft;
}) {
  const { t } = useTranslation();
  const update = (patch: Partial<Task>) => onChange({ ...task, ...patch });
  const parsed = TaskSchema.safeParse(task);
  const issues = parsed.success ? [] : parsed.error.issues;
  /** The message for the field at this path, or null while the field is fine. */
  const errorText = (...path: (string | number)[]) => {
    const issue = issues.find((item) => item.path.join('.') === path.join('.'));
    return issue ? t(schemaValidationKey(issue), schemaValidationValues(issue)) : null;
  };

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <TaskTextSection
        task={task}
        update={update}
        errorText={errorText}
        readOnly={readOnly}
        languageLocked={languageLocked}
      />
      <TaskTestsSection
        task={task}
        update={update}
        errorText={errorText}
        timeUnit={timeUnit}
        onTimeUnitChange={onTimeUnitChange}
        requestDraft={requestDraft}
      />
      <TaskScoringSection
        task={task}
        update={update}
        errorText={errorText}
        requestDraft={requestDraft}
      />
    </div>
  );
}
