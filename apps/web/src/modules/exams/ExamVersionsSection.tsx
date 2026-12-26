import { NewVersionBody, type ExamForProfessor } from '@codemark/contracts';
import { MinusCircleIcon } from '@phosphor-icons/react/dist/csr/MinusCircle';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { StarIcon } from '@phosphor-icons/react/dist/csr/Star';
import { isClosed } from '@/lib/examState';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { PANEL } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from 'cn';

/** The dot of each grading state: the Badge colours of the design, never a raw colour. */
const DOT = { counted: 'bg-primary', bonusOnly: 'bg-warning', excluded: 'bg-destructive' };

const CARD = cn(PANEL, 'flex flex-col gap-4');

/** The exam's versions with a new one, and after the exam the tasks that count in the grade. */
export function ExamVersionsSection({
  professor,
  note,
  onNoteChange,
  newVersionDisabled,
  adjustDisabled,
  onNewVersion,
  onAdjustTask,
}: {
  professor: ExamForProfessor;
  note: string;
  onNoteChange: (note: string) => void;
  newVersionDisabled: boolean;
  adjustDisabled: boolean;
  onNewVersion: () => void;
  onAdjustTask: (values: { taskId: string; removed: boolean; keepAsBonus: boolean }) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { state } = professor.exam;

  return (
    <>
      <section aria-labelledby={`${id}-title`} className={CARD}>
        <h2 id={`${id}-title`} className="text-lg font-bold">
          {t('exams.versions')}
        </h2>
        <ol className="flex flex-col gap-2 text-sm">
          {professor.versions.map((item) => (
            <li key={item.version}>
              {item.version}: {item.note || '—'}
            </li>
          ))}
        </ol>
        {(state === 'scheduled' || state === 'open') && (
          <div className="flex flex-col items-start gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-note`} className="sr-only">
                {t('exams.versionNote')}
              </FieldLabel>
              <Input
                id={`${id}-note`}
                placeholder={t('exams.versionNote')}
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
              <PlusIcon aria-hidden="true" />
              {t('exams.newVersion')}
            </Button>
          </div>
        )}
      </section>
      {isClosed(state) && (
        <section aria-labelledby={`${id}-tasks`} className={CARD}>
          <h2 id={`${id}-tasks`} className="text-lg font-bold">
            {t('exams.overview.tasksInGrade')}
          </h2>
          <ul>
            {professor.finalVersionTasks.map((task) => {
              const adjustment = professor.adjustments.find((item) => item.taskId === task.id);
              const gradingState = adjustment?.removed
                ? adjustment.keepAsBonus
                  ? 'bonusOnly'
                  : 'excluded'
                : 'counted';
              const action = (
                removed: boolean,
                keepAsBonus: boolean,
                label: 'restoreTask' | 'removeForGrade' | 'keepAsBonus',
              ) => {
                const Icon = !removed ? PlusIcon : keepAsBonus ? StarIcon : MinusCircleIcon;
                return (
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${task.title}: ${t(`exams.${label}`)}`}
                    disabled={adjustDisabled}
                    onClick={() => onAdjustTask({ taskId: task.id, removed, keepAsBonus })}
                  >
                    <Icon aria-hidden="true" />
                    {t(`exams.${label}`)}
                  </Button>
                );
              };
              return (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center gap-3 border-b py-3 last:border-b-0"
                >
                  <span
                    aria-hidden="true"
                    className={cn('size-3 shrink-0 rounded-full', DOT[gradingState])}
                  />
                  <div className="mr-auto min-w-0">
                    <p className="text-sm font-semibold break-words">{task.title}</p>
                    <p className="text-[13px] text-muted-foreground">
                      {t(`exams.gradingStates.${gradingState}`)}
                    </p>
                  </div>
                  {adjustment?.removed ? (
                    action(false, false, 'restoreTask')
                  ) : (
                    <div className="flex flex-wrap gap-3">
                      {action(true, false, 'removeForGrade')}
                      {action(true, true, 'keepAsBonus')}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
