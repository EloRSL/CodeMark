import { LIMITS, type Task } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { MinusCircleIcon } from '@phosphor-icons/react/dist/csr/MinusCircle';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { leaveRow } from '@/lib/leaveRow';
import { cn } from 'cn';
import { pointsOf } from './criteria';

/** The tasks of the exam, to pick one to edit, add or remove (A2-urejanje, "Naloge izpita"). */
export function TaskList({
  tasks,
  activeTaskId,
  locked,
  onSelect,
  onRemove,
  onAdd,
}: {
  tasks: Task[];
  activeTaskId: string | null;
  /** The exam is closed: its tasks can only be opened. */
  locked: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  const total = tasks.reduce((sum, task) => sum + pointsOf(task), 0);
  return (
    <aside className="flex flex-col gap-2 self-start lg:sticky lg:top-[calc(var(--sticky-header,0px)+1rem)] lg:max-h-[calc(100vh-var(--sticky-header,0px)-2rem)] lg:overflow-y-auto">
      <h2 className="sr-only">{t('exams.tasks')}</h2>
      <p className="text-sm text-muted-foreground">
        {t('exams.taskCount', { count: tasks.length })}, {t('exams.pointCount', { count: total })}
      </p>
      {tasks.length === 0 && <p className="text-sm text-muted-foreground">{t('exams.noTasks')}</p>}
      <div role="list" aria-label={t('exams.tasks')} className="flex flex-col gap-2">
        {tasks.map((task, index) => {
          const active = task.id === activeTaskId;
          return (
            <div
              key={task.id}
              role="listitem"
              data-row
              className={cn(
                'flex items-center gap-2 rounded-lg py-2.5 pr-2.5 pl-3',
                active ? 'bg-accent' : 'bg-card',
              )}
            >
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                className="flex min-w-0 flex-1 flex-col gap-0.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
                onClick={() => onSelect(task.id)}
              >
                <span
                  className={cn(
                    'text-sm font-bold',
                    active ? 'text-primary-hover' : 'text-foreground',
                  )}
                >
                  {t('exams.task')} {index + 1}
                </span>
                {/* a new task is named like its number, which shows once */}
                {task.title !== `${t('exams.task')} ${index + 1}` && (
                  <span className="text-sm break-words">{task.title}</span>
                )}
                <span className="text-xs text-muted-foreground">
                  {t('exams.pointCount', { count: pointsOf(task) })},{' '}
                  {t('exams.testCount', { count: task.tests.length })},{' '}
                  {t(`languages.${languageOf(task)}`)}
                </span>
              </button>
              {!locked && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`${t('exams.removeTask')}: ${task.title || `${t('exams.task')} ${index + 1}`}`}
                  onClick={(event) => {
                    leaveRow(event.currentTarget);
                    onRemove(task.id);
                  }}
                >
                  <MinusCircleIcon aria-hidden="true" />
                  {t('exams.remove')}
                </Button>
              )}
            </div>
          );
        })}
      </div>
      {!locked && tasks.length < LIMITS.tasksPerExam && (
        <Button type="button" variant="outline" className="w-full" onClick={onAdd}>
          <PlusIcon aria-hidden="true" />
          {t('exams.addTask')}
        </Button>
      )}
    </aside>
  );
}
