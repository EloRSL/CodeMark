import type { StudentTask } from '@codemark/contracts';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { cn } from 'cn';
import { DropdownMenu } from 'radix-ui';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

/** Previous and next task, and a picker that lists every task with its state. */
export function TaskNav({
  tasks,
  index,
  submittedIds,
  changedIds,
  onSelect,
  pickerRef,
}: {
  tasks: StudentTask[];
  index: number;
  /** Undefined while the receipts are unknown: the picker then says nothing about them. */
  submittedIds?: ReadonlySet<string>;
  /** Submitted on an older version of the exam: the student may submit them again (S24). */
  changedIds?: ReadonlySet<string>;
  onSelect: (taskId: string) => void;
  pickerRef?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const select = (next: number) => {
    const task = tasks[next];
    if (task) onSelect(task.id);
  };

  return (
    <nav className="flex justify-center gap-2 border-b px-4 py-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={index === 0}
        onClick={() => select(index - 1)}
      >
        <CaretLeftIcon aria-hidden="true" />
        {t('student.previousTask')}
      </Button>

      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button ref={pickerRef} type="button" variant="secondary" size="sm" className="min-w-32">
            {t('student.task', { number: index + 1 })}
            <CaretDownIcon aria-hidden="true" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            sideOffset={4}
            className="z-50 flex max-h-(--radix-dropdown-menu-content-available-height) w-61 flex-col gap-1 overflow-y-auto rounded-xl border bg-popover p-2"
          >
            {tasks.map((task, i) => {
              const current = i === index;
              const changed = changedIds?.has(task.id);
              const submitted = submittedIds?.has(task.id) && !changed;
              const state = current
                ? 'student.taskOpen'
                : changed
                  ? 'student.taskChangedSubmitAgain'
                  : submittedIds &&
                    (submitted ? 'student.taskSubmitted' : 'student.taskNotSubmitted');
              return (
                <DropdownMenu.Item
                  key={task.id}
                  aria-current={current ? 'true' : undefined}
                  onSelect={() => select(i)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg p-3 outline-none transition-colors data-highlighted:bg-accent',
                    current && 'bg-accent',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      // white also on a highlighted row, as the button of an exam row is
                      'flex size-8 shrink-0 items-center justify-center rounded-md border bg-card text-sm font-bold',
                      current && 'border-primary text-primary-hover',
                      submitted && 'border-primary bg-primary text-primary-foreground',
                    )}
                  >
                    {submitted ? <CheckIcon /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold break-words">{task.title}</span>
                    {state && (
                      <span className="block text-xs text-muted-foreground">
                        {t(state)}
                        {current && (submitted || changed) && (
                          <span className="sr-only">
                            ,{' '}
                            {t(
                              changed ? 'student.taskChangedSubmitAgain' : 'student.taskSubmitted',
                            )}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </DropdownMenu.Item>
              );
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={index === tasks.length - 1}
        onClick={() => select(index + 1)}
      >
        {t('student.nextTask')}
        <CaretRightIcon aria-hidden="true" />
      </Button>
    </nav>
  );
}
