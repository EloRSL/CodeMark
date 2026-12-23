import { NewVersionBody, type ExamForProfessor } from '@codemark/contracts';
import { isClosed } from '@/lib/examState';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from 'cn';

/** The dot of each grading state: the Badge colours of the design, never a raw colour. */
const gradingStateOptions = [
  { key: 'counted', color: 'bg-primary' },
  { key: 'bonusOnly', color: 'bg-warning' },
  { key: 'excluded', color: 'bg-destructive' },
] as const;

export function ExamVersionsSection({
  examId,
  professor,
  note,
  onNoteChange,
  newVersionDisabled,
  onNewVersion,
  onAdjustTask,
}: {
  examId: string;
  professor: ExamForProfessor;
  note: string;
  onNoteChange: (note: string) => void;
  newVersionDisabled: boolean;
  onNewVersion: () => void;
  onAdjustTask: (values: { taskId: string; removed: boolean; keepAsBonus: boolean }) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { state } = professor.exam;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="mx-auto flex w-full max-w-[960px] flex-col gap-4 rounded-xl border bg-card p-6 max-sm:p-4"
    >
      <h2 id={`${id}-title`} className="text-lg font-bold">
        {t('exams.versions')}
      </h2>
      <ol className="list-disc pl-5 text-sm">
        {professor.versions.map((item) => (
          <li key={item.version}>
            {item.version}: {item.note || '—'}
          </li>
        ))}
      </ol>
      {(state === 'scheduled' || state === 'open') && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field className="sm:max-w-sm">
            <FieldLabel htmlFor={`${id}-note`}>{t('exams.versionNote')}</FieldLabel>
            <Input
              id={`${id}-note`}
              maxLength={NewVersionBody.shape.note.maxLength!}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
            />
          </Field>
          <Button
            variant="outline"
            disabled={newVersionDisabled || !note.trim()}
            onClick={onNewVersion}
          >
            {t('exams.newVersion')}
          </Button>
        </div>
      )}
      {isClosed(state) && (
        <div className="flex flex-col gap-3">
          {professor.finalVersionTasks.map((task) => {
            const adjustment = professor.adjustments.find((item) => item.taskId === task.id);
            const gradingState = adjustment?.removed
              ? adjustment.keepAsBonus
                ? 'bonusOnly'
                : 'excluded'
              : 'counted';
            const gradingStateLabel = t(`exams.gradingStates.${gradingState}`);
            return (
              <div key={task.id} className="flex items-center gap-2">
                <span
                  className={cn(
                    'size-3 shrink-0 rounded-full',
                    gradingStateOptions.find((option) => option.key === gradingState)?.color,
                  )}
                  role="img"
                  aria-label={gradingStateLabel}
                  title={gradingStateLabel}
                />
                {adjustment?.removed ? (
                  <Button
                    className="w-full justify-start"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onAdjustTask({ taskId: task.id, removed: false, keepAsBonus: false })
                    }
                  >
                    {task.title}: {t('exams.restoreTask')}
                  </Button>
                ) : (
                  <div className="grid flex-1 gap-2 sm:grid-cols-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onAdjustTask({ taskId: task.id, removed: true, keepAsBonus: false })
                      }
                    >
                      {task.title}: {t('exams.removeForGrade')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onAdjustTask({ taskId: task.id, removed: true, keepAsBonus: true })
                      }
                    >
                      {task.title}: {t('exams.keepAsBonus')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {gradingStateOptions.map(({ key, color }) => (
              <div key={key} className="flex items-center gap-2">
                <span className={cn('size-2.5 rounded-full', color)} aria-hidden />
                {t(`exams.gradingStates.${key}`)}
              </div>
            ))}
          </div>
          <a
            className={cn(buttonVariants({ variant: 'link' }), 'w-fit px-0')}
            href={`/api/exams/${examId}/grades.csv`}
          >
            {t('exams.downloadCsv')}
          </a>
        </div>
      )}
    </section>
  );
}
