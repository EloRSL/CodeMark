import type { Criterion, Task, TestCase } from '@codemark/contracts';
import { LIMITS } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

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
      <input
        className="w-full rounded border px-3 py-2"
        aria-label={t('exams.fields.taskTitle')}
        value={task.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      <textarea
        className="w-full min-h-32 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
        aria-label={t('exams.fields.instructions')}
        maxLength={10000}
        value={task.instructions}
        onChange={(e) => update({ instructions: e.target.value })}
      />
      <textarea
        className="w-full min-h-24 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
        aria-label={t('exams.fields.tips')}
        maxLength={10000}
        value={task.tips}
        onChange={(e) => update({ tips: e.target.value })}
      />
      <textarea
        className="w-full min-h-24 max-h-64 resize-y overflow-y-auto rounded border px-3 py-2"
        aria-label={t('exams.fields.starterCode')}
        maxLength={LIMITS.codeBytes}
        value={task.starterCode}
        onChange={(e) => update({ starterCode: e.target.value })}
      />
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
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">{t('exams.criteria')}</h3>
        {task.criteria.map((criterion, criterionIndex) => (
          <div key={criterion.id} className="grid gap-2 rounded border p-3 md:grid-cols-4">
            <input
              className="rounded border px-2 py-1"
              value={criterion.name}
              onChange={(e) => updateCriterion(criterionIndex, { name: e.target.value })}
            />
            <select
              className="rounded border px-2 py-1"
              value={criterion.kind}
              onChange={(e) =>
                updateCriterion(criterionIndex, { kind: e.target.value as 'ai' | 'runs' })
              }
            >
              <option value="ai">AI</option>
              <option value="runs">{t('exams.criterionKinds.runs')}</option>
            </select>
            <input
              className="rounded border px-2 py-1"
              type="number"
              step="0.5"
              min="0.5"
              value={criterion.maxPoints}
              onChange={(e) =>
                updateCriterion(criterionIndex, { maxPoints: Number(e.target.value) })
              }
            />
            <input
              className="rounded border px-2 py-1"
              value={criterion.description}
              onChange={(e) => updateCriterion(criterionIndex, { description: e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">{t('exams.tests')}</h3>
        {task.tests.map((test, testIndex) => (
          <div key={test.id} className="grid gap-2 rounded border p-3 md:grid-cols-3">
            <select
              className="rounded border px-2 py-1"
              value={test.visibility}
              onChange={(e) =>
                updateTest(testIndex, { visibility: e.target.value as 'public' | 'hidden' })
              }
            >
              <option value="public">{t('exams.public')}</option>
              <option value="hidden">{t('exams.hidden')}</option>
            </select>
            <textarea
              className="min-h-20 max-h-64 resize-y overflow-y-auto rounded border px-2 py-1"
              value={test.input}
              onChange={(e) => updateTest(testIndex, { input: e.target.value })}
            />
            <textarea
              className="min-h-20 max-h-64 resize-y overflow-y-auto rounded border px-2 py-1"
              value={test.expectedOutput}
              onChange={(e) => updateTest(testIndex, { expectedOutput: e.target.value })}
            />
          </div>
        ))}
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
      </div>
    </section>
  );
}
