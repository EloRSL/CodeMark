import {
  Criterion as CriterionSchema,
  LIMITS,
  type Criterion,
  type Task,
} from '@codemark/contracts';
import { MinusCircleIcon } from '@phosphor-icons/react/dist/csr/MinusCircle';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from './formParts';
import { SectionCard } from './SectionCard';

/** Section 3 of a task: its criteria and their points (A2-urejanje; R6, R11). */
export function TaskScoringSection({
  task,
  update,
  errorText,
}: {
  task: Task;
  update: (patch: Partial<Task>) => void;
  errorText: (...path: (string | number)[]) => string | null;
}) {
  const { t } = useTranslation();
  const updateCriterion = (index: number, patch: Partial<Criterion>) =>
    update({
      criteria: task.criteria.map((criterion, j) =>
        j === index ? { ...criterion, ...patch } : criterion,
      ),
    });
  const criteriaError = errorText('criteria');
  const total = task.criteria.reduce((sum, criterion) => sum + (criterion.maxPoints || 0), 0);

  return (
    <SectionCard number={3} title={t('exams.sections.scoring')}>
      {task.criteria.map((criterion, index) => {
        const nameError = errorText('criteria', index, 'name');
        const pointsError = errorText('criteria', index, 'maxPoints');
        const descriptionError = errorText('criteria', index, 'description');
        return (
          <div key={criterion.id} className="flex flex-col gap-3 rounded-lg border p-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
              <Field data-invalid={nameError !== null}>
                <FieldTitle>{t('exams.fields.criterionName')}</FieldTitle>
                <Input
                  maxLength={CriterionSchema.shape.name.maxLength!}
                  aria-label={t('exams.fields.criterionName')}
                  aria-invalid={nameError !== null}
                  aria-describedby={nameError ? `${criterion.id}-name-error` : undefined}
                  value={criterion.name}
                  onChange={(e) => updateCriterion(index, { name: e.target.value })}
                />
                {nameError && (
                  <FieldError id={`${criterion.id}-name-error`}>{nameError}</FieldError>
                )}
              </Field>
              <Field>
                <FieldTitle>{t('exams.fields.criterionKind')}</FieldTitle>
                <Select
                  aria-label={t('exams.fields.criterionKind')}
                  value={criterion.kind}
                  onChange={(e) =>
                    updateCriterion(index, { kind: e.target.value as 'ai' | 'runs' })
                  }
                >
                  <option value="ai">{t('exams.criterionKinds.ai')}</option>
                  <option value="runs">{t('exams.criterionKinds.runs')}</option>
                </Select>
              </Field>
              <Field data-invalid={pointsError !== null}>
                <FieldTitle>{t('exams.fields.criterionPoints')}</FieldTitle>
                <div className="flex items-center gap-2">
                  <Input
                    className="w-16 [appearance:textfield] text-right [&::-webkit-inner-spin-button]:appearance-none"
                    type="number"
                    step="0.5"
                    min="0.5"
                    max={CriterionSchema.shape.maxPoints.maxValue!}
                    aria-label={t('exams.fields.criterionPoints')}
                    aria-invalid={pointsError !== null}
                    aria-describedby={pointsError ? `${criterion.id}-points-error` : undefined}
                    value={criterion.maxPoints}
                    onChange={(e) => updateCriterion(index, { maxPoints: Number(e.target.value) })}
                  />
                  <span className="text-sm text-muted-foreground">{t('exams.pointsUnit')}</span>
                </div>
                {pointsError && (
                  <FieldError id={`${criterion.id}-points-error`}>{pointsError}</FieldError>
                )}
              </Field>
            </div>
            <Field data-invalid={descriptionError !== null}>
              <FieldTitle>{t('exams.fields.criterionDescription')}</FieldTitle>
              <Input
                maxLength={CriterionSchema.shape.description.maxLength!}
                aria-label={t('exams.fields.criterionDescription')}
                aria-invalid={descriptionError !== null}
                aria-describedby={
                  descriptionError ? `${criterion.id}-description-error` : undefined
                }
                value={criterion.description}
                onChange={(e) => updateCriterion(index, { description: e.target.value })}
              />
              {descriptionError && (
                <FieldError id={`${criterion.id}-description-error`}>{descriptionError}</FieldError>
              )}
            </Field>
            {task.criteria.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit"
                onClick={() => update({ criteria: task.criteria.filter((_, j) => j !== index) })}
              >
                <MinusCircleIcon aria-hidden="true" />
                {t('exams.removeCriterion')}
              </Button>
            )}
          </div>
        );
      })}
      {task.criteria.length < LIMITS.criteriaPerTask && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() =>
            update({
              criteria: [
                ...task.criteria,
                {
                  id: crypto.randomUUID(),
                  name: 'Correctness',
                  description: '',
                  maxPoints: 1,
                  kind: 'ai',
                },
              ],
            })
          }
        >
          <PlusIcon aria-hidden="true" />
          {t('exams.addCriterion')}
        </Button>
      )}
      {criteriaError && <FieldError>{criteriaError}</FieldError>}
      <p className="border-t pt-3 text-right text-base font-bold">
        {t('exams.totalPoints', { points: total })}
      </p>
    </SectionCard>
  );
}
