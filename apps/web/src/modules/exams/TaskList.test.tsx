// @vitest-environment jsdom
import type { Task } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`,
  }),
}));

import { TaskList } from './TaskList';

afterEach(cleanup);

const task = (title: string, points: number, tests: number): Task => ({
  id: crypto.randomUUID(),
  title,
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [
    { id: crypto.randomUUID(), name: 'A', description: '', kind: 'ai', maxPoints: points },
  ],
  tests: Array.from({ length: tests }, () => ({
    id: crypto.randomUUID(),
    visibility: 'public' as const,
    input: '',
    expectedOutput: '',
  })),
});
const tasks: Task[] = [
  { ...task('First', 3, 1), language: 'javascript' },
  { ...task('Second', 5, 4), language: 'sql' },
];

function renderList(overrides: Partial<Parameters<typeof TaskList>[0]> = {}) {
  const handlers = { onSelect: vi.fn(), onRemove: vi.fn(), onAdd: vi.fn() };
  render(
    <TaskList
      tasks={tasks}
      activeTaskId={tasks[1]!.id}
      locked={false}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

describe('TaskList', () => {
  it('sums the exam and shows each task as it is', () => {
    renderList();
    expect(screen.getByText('exams.taskCount:2, exams.pointCount:8')).toBeTruthy();
    const [first, second] = screen.getAllByRole('listitem');
    expect(first!.textContent).toContain('exams.task 1First');
    expect(second!.textContent).toContain('exams.task 2Second');
    expect(first!.textContent).toContain('exams.pointCount:3');
    expect(first!.textContent).toContain('exams.testCount:1');
    expect(second!.textContent).toContain('exams.pointCount:5');
    expect(second!.textContent).toContain('exams.testCount:4, languages.sql');
    expect(first!.textContent).toContain('exams.testCount:1, languages.javascript');
  });

  it('only opens the tasks of a closed exam', () => {
    const { onSelect } = renderList({ locked: true });
    // one button for each task: no Remove and no Add
    expect(screen.getAllByRole('button')).toHaveLength(tasks.length);
    fireEvent.click(screen.getAllByRole('button')[0]!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(tasks[0]!.id);
  });

  it('marks only the open task, and picks, removes and adds', () => {
    const { onSelect, onRemove, onAdd } = renderList();
    const [first, second] = screen.getAllByRole('listitem');
    expect(within(second!).getAllByRole('button')[0]!.getAttribute('aria-current')).toBe('true');
    expect(within(first!).getAllByRole('button')[0]!.getAttribute('aria-current')).toBeNull();

    fireEvent.click(within(first!).getAllByRole('button')[0]!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(tasks[0]!.id);
    fireEvent.click(within(second!).getByRole('button', { name: /exams.removeTask: Second/ }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(tasks[1]!.id);
    // the row goes away: the focus is on the task that stays
    expect(document.activeElement).toBe(within(first!).getAllByRole('button')[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});
