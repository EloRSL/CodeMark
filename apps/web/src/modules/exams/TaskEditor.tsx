import type { Criterion, Task, TestCase } from '@codemark/contracts';
import { Criterion as CriterionSchema, LIMITS, Task as TaskSchema } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { schemaValidationKey, schemaValidationValues } from './schemaValidation';

export type TimeUnit = 'milliseconds' | 'seconds';

export function TaskEditor({
  task,
  number,
  timeUnit,
  onTimeUnitChange,
  onChange,
  onRemove,
}: {
  task: Task;
  number: number;
  timeUnit: TimeUnit;
  onTimeUnitChange: (unit: TimeUnit) => void;
  onChange: (task: Task) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const update = (patch: Partial<Task>) => onChange({ ...task, ...patch });
  const updateCriterion = (index: number, patch: Partial<Criterion>) =>
    update({
      criteria: task.criteria.map((criterion, j) =>
        j === index ? { ...criterion, ...patch } : criterion,
      ),
    });
  const updateTest = (index: number, patch: Partial<TestCase>) =>
    update({ tests: task.tests.map((test, j) => (j === index ? { ...test, ...patch } : test)) });
  const parsed = TaskSchema.safeParse(task);
  const issues = parsed.success ? [] : parsed.error.issues;
  const fieldError = (...path: (string | number)[]) =>
    issues.find((issue) => issue.path.join('.') === path.join('.'));
  const fieldErrorText = (...path: (string | number)[]) => {
    const issue = fieldError(...path);
    return issue ? t(schemaValidationKey(issue), schemaValidationValues(issue)) : null;
  };

  return (
    <section className="space-y-3 rounded border p-4">
      <div className="flex justify-between">
        <h2 className="font-medium">
          {t('exams.task')} {number}
        </h2>
        <Button variant="outline" size="sm" onClick={onRemove}>
          {t('exams.removeTask')}
        </Button>
      </div>
      <label className="block space-y-1">
        <span>{t('exams.fields.taskTitle')}</span>
        <input
          className="w-full rounded border px-3 py-2"
          maxLength={TaskSchema.shape.title.maxLength!}
          value={task.title}
          onChange={(e) => update({ title: e.target.value })}
        />
        {fieldErrorText('title') && (
          <span className="block text-sm text-red-700">{fieldErrorText('title')}</span>
        )}
      </label>
      <label className="block space-y-1">
        <span>{t('exams.fields.instructions')}</span>
        <textarea
          className="w-full min-h-32 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
          maxLength={TaskSchema.shape.instructions.maxLength!}
          value={task.instructions}
          onChange={(e) => update({ instructions: e.target.value })}
        />
        {fieldErrorText('instructions') && (
          <span className="block text-sm text-red-700">{fieldErrorText('instructions')}</span>
        )}
      </label>
      <label className="block space-y-1">
        <span>{t('exams.fields.tips')}</span>
        <textarea
          className="w-full min-h-24 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
          maxLength={TaskSchema.shape.tips.maxLength!}
          value={task.tips}
          onChange={(e) => update({ tips: e.target.value })}
        />
        {fieldErrorText('tips') && (
          <span className="block text-sm text-red-700">{fieldErrorText('tips')}</span>
        )}
      </label>
      <label className="block space-y-1">
        <span>{t('exams.fields.starterCode')}</span>
        <textarea
          className="w-full min-h-24 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
          maxLength={LIMITS.codeBytes}
          value={task.starterCode}
          onChange={(e) => update({ starterCode: e.target.value })}
        />
        {fieldErrorText('starterCode') && (
          <span className="block text-sm text-red-700">{fieldErrorText('starterCode')}</span>
        )}
      </label>
      <p className="text-sm text-muted-foreground">{t('exams.markdownSupported')}</p>
      <div className="space-y-1">
        <span className="block">{t('exams.fields.solvingTime')}</span>
        <div className="flex gap-2">
          <input
            className="min-w-0 flex-1 rounded border px-3 py-2"
            aria-label={t('exams.fields.solvingTime')}
            type="number"
            min={timeUnit === 'seconds' ? LIMITS.timeLimitMs.min / 1000 : LIMITS.timeLimitMs.min}
            max={timeUnit === 'seconds' ? LIMITS.timeLimitMs.max / 1000 : LIMITS.timeLimitMs.max}
            step={timeUnit === 'seconds' ? 0.001 : 1}
            value={timeUnit === 'seconds' ? (task.timeLimitMs / 1000).toFixed(3) : task.timeLimitMs}
            onChange={(e) => {
              const value = Number(e.target.value);
              update({ timeLimitMs: Math.round(timeUnit === 'seconds' ? value * 1000 : value) });
            }}
          />
          <select
            className="rounded border px-3 py-2"
            aria-label={t('exams.fields.timeUnit')}
            value={timeUnit}
            onChange={(e) => onTimeUnitChange(e.target.value as TimeUnit)}
          >
            <option value="milliseconds">{t('exams.timeUnits.milliseconds')}</option>
            <option value="seconds">{t('exams.timeUnits.seconds')}</option>
          </select>
        </div>
        {fieldErrorText('timeLimitMs') && (
          <span className="block text-sm text-red-700">{fieldErrorText('timeLimitMs')}</span>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">{t('exams.criteria')}</h3>
        {task.criteria.map((criterion, criterionIndex) => (
          <div key={criterion.id} className="space-y-2 rounded border p-3">
            <div className="grid gap-2 md:grid-cols-4">
              <label className="space-y-1">
                <span>{t('exams.fields.criterionName')}</span>
                <input
                  className="w-full rounded border px-2 py-1"
                  maxLength={CriterionSchema.shape.name.maxLength!}
                  value={criterion.name}
                  onChange={(e) => updateCriterion(criterionIndex, { name: e.target.value })}
                />
                {fieldErrorText('criteria', criterionIndex, 'name') && (
                  <span className="block text-sm text-red-700">
                    {fieldErrorText('criteria', criterionIndex, 'name')}
                  </span>
                )}
              </label>
              <label className="space-y-1">
                <span>{t('exams.fields.criterionKind')}</span>
                <select
                  className="w-full rounded border px-2 py-1"
                  value={criterion.kind}
                  onChange={(e) =>
                    updateCriterion(criterionIndex, { kind: e.target.value as 'ai' | 'runs' })
                  }
                >
                  <option value="ai">AI</option>
                  <option value="runs">{t('exams.criterionKinds.runs')}</option>
                </select>
              </label>
              <label className="space-y-1">
                <span>{t('exams.fields.criterionPoints')}</span>
                <input
                  className="w-full rounded border px-2 py-1"
                  type="number"
                  step="0.5"
                  min="0.5"
                  max={CriterionSchema.shape.maxPoints.maxValue!}
                  value={criterion.maxPoints}
                  onChange={(e) =>
                    updateCriterion(criterionIndex, { maxPoints: Number(e.target.value) })
                  }
                />
                {fieldErrorText('criteria', criterionIndex, 'maxPoints') && (
                  <span className="block text-sm text-red-700">
                    {fieldErrorText('criteria', criterionIndex, 'maxPoints')}
                  </span>
                )}
              </label>
              <label className="space-y-1">
                <span>{t('exams.fields.criterionDescription')}</span>
                <input
                  className="w-full rounded border px-2 py-1"
                  maxLength={CriterionSchema.shape.description.maxLength!}
                  value={criterion.description}
                  onChange={(e) => updateCriterion(criterionIndex, { description: e.target.value })}
                />
                {fieldErrorText('criteria', criterionIndex, 'description') && (
                  <span className="block text-sm text-red-700">
                    {fieldErrorText('criteria', criterionIndex, 'description')}
                  </span>
                )}
              </label>
            </div>
            {task.criteria.length > 1 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  update({
                    criteria: task.criteria.filter((_, index) => index !== criterionIndex),
                  })
                }
              >
                {t('exams.removeCriterion')}
              </Button>
            )}
          </div>
        ))}
        {task.criteria.length < LIMITS.criteriaPerTask && (
          <Button
            variant="outline"
            size="sm"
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
            {t('exams.addCriterion')}
          </Button>
        )}
        {fieldErrorText('criteria') && (
          <p className="text-sm text-red-700">{fieldErrorText('criteria')}</p>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">{t('exams.tests')}</h3>
        {task.tests.map((test, testIndex) => (
          <div key={test.id} className="space-y-2 rounded border p-3">
            <div className="grid gap-2 md:grid-cols-3">
              <label className="space-y-1">
                <span>{t('exams.fields.testVisibility')}</span>
                <select
                  className="w-full rounded border px-2 py-1"
                  value={test.visibility}
                  onChange={(e) =>
                    updateTest(testIndex, {
                      visibility: e.target.value as 'public' | 'hidden',
                    })
                  }
                >
                  <option value="public">{t('exams.public')}</option>
                  <option value="hidden">{t('exams.hidden')}</option>
                </select>
              </label>
              <label className="space-y-1">
                <span>{t('exams.fields.testInput')}</span>
                <textarea
                  className="w-full min-h-20 max-h-64 resize-y overflow-y-auto rounded border px-2 py-1"
                  value={test.input}
                  onChange={(e) => updateTest(testIndex, { input: e.target.value })}
                />
                {fieldErrorText('tests', testIndex, 'input') && (
                  <span className="block text-sm text-red-700">
                    {fieldErrorText('tests', testIndex, 'input')}
                  </span>
                )}
              </label>
              <label className="space-y-1">
                <span>{t('exams.fields.testOutput')}</span>
                <textarea
                  className="w-full min-h-20 max-h-64 resize-y overflow-y-auto rounded border px-2 py-1"
                  value={test.expectedOutput}
                  onChange={(e) => updateTest(testIndex, { expectedOutput: e.target.value })}
                />
                {fieldErrorText('tests', testIndex, 'expectedOutput') && (
                  <span className="block text-sm text-red-700">
                    {fieldErrorText('tests', testIndex, 'expectedOutput')}
                  </span>
                )}
              </label>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                update({ tests: task.tests.filter((_, index) => index !== testIndex) })
              }
            >
              {t('exams.removeTest')}
            </Button>
          </div>
        ))}
        {task.tests.length < LIMITS.publicTestsPerTask + LIMITS.hiddenTestsPerTask && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              update({
                tests: [
                  ...task.tests,
                  { id: crypto.randomUUID(), visibility: 'public', input: '', expectedOutput: '' },
                ],
              })
            }
          >
            {t('exams.addTest')}
          </Button>
        )}
        {fieldErrorText('tests') && (
          <p className="text-sm text-red-700">{fieldErrorText('tests')}</p>
        )}
      </div>
    </section>
  );
}
