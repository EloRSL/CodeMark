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
import { NumberInput } from '@/components/ui/number-input';
import { leaveRow } from '@/lib/leaveRow';
import { AiDraft, type RequestDraft } from './AiDraft';
import { Select } from './formParts';
import { SectionCard } from './SectionCard';
import { newCriterion, pointsOf } from './criteria';

/** One criterion of a task, or of an AI draft of its rubric. */
function CriterionFields({
  criterion,
  number,
  nameError,
  pointsError,
  descriptionError,
  onChange,
  onRemove,
}: {
  criterion: Criterion;
  number: number;
  nameError: string | null;
  pointsError: string | null;
  descriptionError: string | null;
  onChange: (patch: Partial<Criterion>) => void;
  /** Undefined for the only criterion, which stays. */
  onRemove?: () => void;
}) {
  const { t } = useTranslation();
  return (
    // named, or every criterion's fields are only "Name" and "Points" to a screen reader
    <div
      role="group"
      aria-label={t('exams.criterionNumber', { number })}
      data-row
      tabIndex={-1}
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <Field data-invalid={nameError !== null}>
          <FieldTitle>{t('exams.fields.criterionName')}</FieldTitle>
          <Input
            maxLength={CriterionSchema.shape.name.maxLength!}
            aria-label={t('exams.fields.criterionName')}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? `${criterion.id}-name-error` : undefined}
            value={criterion.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          {nameError && <FieldError id={`${criterion.id}-name-error`}>{nameError}</FieldError>}
        </Field>
        <Field>
          <FieldTitle>{t('exams.fields.criterionKind')}</FieldTitle>
          <Select
            aria-label={t('exams.fields.criterionKind')}
            value={criterion.kind}
            onChange={(e) => onChange({ kind: e.target.value as 'ai' | 'runs' })}
          >
            <option value="ai">{t('exams.criterionKinds.ai')}</option>
            <option value="runs">{t('exams.criterionKinds.runs')}</option>
          </Select>
        </Field>
        <Field data-invalid={pointsError !== null}>
          <FieldTitle>{t('exams.fields.criterionPoints')}</FieldTitle>
          <div className="flex items-center gap-2">
            <NumberInput
              className="w-16 [appearance:textfield] text-right [&::-webkit-inner-spin-button]:appearance-none"
              step="0.5"
              min="0.5"
              max={CriterionSchema.shape.maxPoints.maxValue!}
              aria-label={t('exams.fields.criterionPoints')}
              aria-invalid={pointsError !== null}
              aria-describedby={pointsError ? `${criterion.id}-points-error` : undefined}
              value={criterion.maxPoints}
              onChange={(maxPoints) => onChange({ maxPoints })}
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
          aria-describedby={descriptionError ? `${criterion.id}-description-error` : undefined}
          value={criterion.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
        {descriptionError && (
          <FieldError id={`${criterion.id}-description-error`}>{descriptionError}</FieldError>
        )}
      </Field>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-fit"
          onClick={(event) => {
            leaveRow(event.currentTarget);
            onRemove();
          }}
        >
          <MinusCircleIcon aria-hidden="true" />
          {t('exams.removeCriterion')}
        </Button>
      )}
    </div>
  );
}

/** Section 3 of a task: its criteria and their points (A2-urejanje; R6, R11). */
export function TaskScoringSection({
  task,
  update,
  errorText,
  requestDraft,
}: {
  task: Task;
  update: (patch: Partial<Task>) => void;
  errorText: (...path: (string | number)[]) => string | null;
  /** Undefined where no draft can be asked for. */
  requestDraft?: RequestDraft;
}) {
  const { t } = useTranslation();
  const updateCriterion = (index: number, patch: Partial<Criterion>) =>
    update({
      criteria: task.criteria.map((criterion, j) =>
        j === index ? { ...criterion, ...patch } : criterion,
      ),
    });
  const criteriaError = errorText('criteria');
  const total = pointsOf(task);

  return (
    <SectionCard number={3} title={t('exams.sections.scoring')}>
      {task.criteria.map((criterion, index) => (
        <CriterionFields
          key={criterion.id}
          criterion={criterion}
          number={index + 1}
          nameError={errorText('criteria', index, 'name')}
          pointsError={errorText('criteria', index, 'maxPoints')}
          descriptionError={errorText('criteria', index, 'description')}
          onChange={(patch) => updateCriterion(index, patch)}
          onRemove={
            task.criteria.length > 1
              ? () => update({ criteria: task.criteria.filter((_, j) => j !== index) })
              : undefined
          }
        />
      ))}
      {task.criteria.length < LIMITS.criteriaPerTask && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() =>
            update({
              criteria: [...task.criteria, newCriterion(t('exams.defaultCriterionName'))],
            })
          }
        >
          <PlusIcon aria-hidden="true" />
          {t('exams.addCriterion')}
        </Button>
      )}
      {criteriaError && <FieldError>{criteriaError}</FieldError>}
      {requestDraft && (
        <AiDraft<Criterion>
          askLabel={t('aiDraft.rubric')}
          disabled={task.instructions.trim() === ''}
          load={async () => {
            const draft = await requestDraft('rubric');
            if (draft.part !== 'rubric') throw new Error('The AI drafted the wrong part');
            return draft.criteria;
          }}
          note={(number) => t('aiDraft.rubricNote', { number })}
          onAccept={(criteria) => update({ criteria })}
        >
          {(drafted, setDrafted) =>
            drafted.map((criterion, index) => (
              <CriterionFields
                key={criterion.id}
                criterion={criterion}
                number={index + 1}
                nameError={null}
                pointsError={null}
                descriptionError={null}
                onChange={(patch) =>
                  setDrafted(drafted.map((d) => (d.id === criterion.id ? { ...d, ...patch } : d)))
                }
                onRemove={
                  drafted.length > 1
                    ? () => setDrafted(drafted.filter((d) => d.id !== criterion.id))
                    : undefined
                }
              />
            ))
          }
        </AiDraft>
      )}
      <p className="border-t pt-3 text-right text-base font-bold">
        {t('exams.totalPoints', { points: total })}
      </p>
    </SectionCard>
  );
}
