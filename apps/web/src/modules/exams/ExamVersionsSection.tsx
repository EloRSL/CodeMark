import { NewVersionBody, type ExamForProfessor } from '@codemark/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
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
import { formatExamDateTime } from './dateTime';

const CARD = cn(PANEL, 'flex flex-col gap-4');

type Adjustment = { removed: boolean; keepAsBonus: boolean };

export type AdjustmentChange = Adjustment & {
  taskId: string;
  criterionId?: string; // one criterion of the task (S50)
};

type GradingState = 'counted' | 'bonusOnly' | 'excluded';

function stateOf(adjustment: Adjustment | undefined): GradingState {
  if (!adjustment?.removed) return 'counted';
  return adjustment.keepAsBonus ? 'bonusOnly' : 'excluded';
}

/** A criterion counts only when both it and its task let it: the stricter of the two. */
function stricter(one: GradingState, other: GradingState): GradingState {
  if (one === 'excluded' || other === 'excluded') return 'excluded';
  return one === 'bonusOnly' ? one : other;
}

/** One task or one criterion: whether it counts in the grade, and the buttons that change it. */
function GradingRow({
  name,
  label,
  state,
  removed,
  restore,
  disabled,
  confirmRestore,
  onAdjust,
}: {
  name: string;
  label: string; // names the row in each button, for screen readers
  state: GradingState;
  removed: boolean | undefined;
  restore: 'restoreTask' | 'restoreCriterion';
  disabled: boolean;
  confirmRestore: boolean; // counted again after the release, the maximum is back at once (api.md #39)
  onAdjust: (values: Adjustment) => void;
}) {
  const { t } = useTranslation();
  const action = (
    removed: boolean,
    keepAsBonus: boolean,
    key: typeof restore | 'removeForGrade' | 'keepAsBonus',
  ) => {
    const Icon = !removed ? ArrowCounterClockwiseIcon : keepAsBonus ? StarIcon : MinusCircleIcon;
    return (
      <Button
        variant="secondary"
        size="sm"
        aria-label={`${label}: ${t(`exams.${key}`)}`}
        disabled={disabled}
        onClick={() => {
          if (!removed && confirmRestore && !window.confirm(t('exams.restoreAfterReleaseConfirm')))
            return;
          onAdjust({ removed, keepAsBonus });
        }}
      >
        <Icon aria-hidden="true" />
        {t(`exams.${key}`)}
      </Button>
    );
  };
  // "excluded" alone agrees with a task in Slovene, so a criterion has its own words
  const stateKey =
    state === 'excluded' && restore === 'restoreCriterion'
      ? 'exams.criterionExcluded'
      : (`exams.gradingStates.${state}` as const);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="mr-auto min-w-0">
        <p className="text-sm font-semibold break-words">{name}</p>
        <p className="text-sm text-muted-foreground">{t(stateKey)}</p>
      </div>
      {removed ? (
        action(false, false, restore)
      ) : (
        <div className="flex flex-wrap gap-3">
          {action(true, false, 'removeForGrade')}
          {action(true, true, 'keepAsBonus')}
        </div>
      )}
    </div>
  );
}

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
  onAdjustTask: (values: AdjustmentChange) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const { state } = professor.exam;

  return (
    <>
      <section aria-labelledby={`${id}-title`} className={CARD}>
        <h2 id={`${id}-title`} className="text-base font-bold">
          {t('exams.versions')}
        </h2>
        <ol className="flex flex-col gap-2 text-sm">
          {professor.versions.map((item) => (
            <li key={item.version}>
              {t('exams.versionLine', {
                number: item.version,
                time: formatExamDateTime(item.createdAt, i18n.language),
              })}
              {item.note && <span className="block text-muted-foreground">{item.note}</span>}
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
          <h2 id={`${id}-tasks`} className="text-base font-bold">
            {t('exams.overview.tasksInGrade')}
          </h2>
          <ul>
            {professor.finalVersionTasks.map((task) => {
              const adjustment = professor.adjustments.find((item) => item.taskId === task.id);
              const criteria = task.criteria.map((criterion) => ({
                ...criterion,
                adjustment: professor.criterionAdjustments.find(
                  (item) => item.taskId === task.id && item.criterionId === criterion.id,
                ),
              }));
              // a task whose criteria are all removed without bonus counts as removed (S50)
              const allRemoved =
                criteria.length > 0 &&
                criteria.every(({ adjustment }) => adjustment?.removed && !adjustment.keepAsBonus);
              return (
                <li key={task.id} className="border-b py-3 last:border-b-0">
                  <GradingRow
                    name={task.title}
                    label={task.title}
                    state={allRemoved ? 'excluded' : stateOf(adjustment)}
                    removed={adjustment?.removed}
                    restore="restoreTask"
                    disabled={adjustDisabled}
                    confirmRestore={
                      state === 'released' &&
                      criteria.some(({ adjustment }) => !adjustment?.removed)
                    }
                    onAdjust={(values) => onAdjustTask({ taskId: task.id, ...values })}
                  />
                  {criteria.length > 0 && (
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2 text-sm text-muted-foreground [&::-webkit-details-marker]:hidden">
                        <CaretRightIcon aria-hidden="true" className="group-open:rotate-90" />
                        {t('student.rubric')}
                        <span className="sr-only">: {task.title}</span>
                      </summary>
                      <ul className="flex flex-col gap-3 pt-1">
                        {criteria.map((criterion) => (
                          <li key={criterion.id}>
                            <GradingRow
                              name={criterion.name}
                              label={`${task.title}, ${criterion.name}`}
                              state={stricter(stateOf(adjustment), stateOf(criterion.adjustment))}
                              removed={criterion.adjustment?.removed}
                              restore="restoreCriterion"
                              disabled={adjustDisabled}
                              confirmRestore={state === 'released' && !adjustment?.removed}
                              onAdjust={(values) =>
                                onAdjustTask({
                                  taskId: task.id,
                                  criterionId: criterion.id,
                                  ...values,
                                })
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    </details>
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
