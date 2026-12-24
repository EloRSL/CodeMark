// @vitest-environment jsdom
import type { AiDraftResponse, Task } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import type { RequestDraft } from './AiDraft';
import { TaskEditor } from './TaskEditor';

afterEach(cleanup);
beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const task: Task = {
  id: crypto.randomUUID(),
  title: 'Task',
  instructions: 'Izpiši vsoto.',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [{ id: crypto.randomUUID(), name: 'Old', description: '', maxPoints: 1, kind: 'ai' }],
  tests: [],
};
const test = { id: crypto.randomUUID(), visibility: 'public' as const, input: '1' };
const drafted = [{ ...test, expectedOutput: '1' }];
const answer: AiDraftResponse = { part: 'tests', tests: drafted, neuronsUsed: 1, model: 'fake' };

function renderEditor(requestDraft: RequestDraft, patch: Partial<Task> = {}) {
  const onChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskEditor
        task={{ ...task, ...patch }}
        timeUnit="milliseconds"
        onTimeUnitChange={() => undefined}
        onChange={onChange}
        requestDraft={requestDraft}
      />
    </QueryClientProvider>,
  );
  return onChange;
}
const ask = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Predlagaj teste z UI' });

describe('AI draft', () => {
  it('reaches the task only when accepted, with the changes made to it', async () => {
    const onChange = renderEditor(() => Promise.resolve(answer));
    fireEvent.click(ask());
    const draft = within(await screen.findByRole('group', { name: /Osnutek umetne inteligence/ }));
    const input = draft.getByRole('textbox', { name: i18n.t('exams.fields.testInput') });
    fireEvent.change(input, { target: { value: '2' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sprejmi osnutek' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...task,
      tests: [{ ...drafted[0], input: '2' }],
    });
  });

  it('changes nothing when rejected', async () => {
    const onChange = renderEditor(() => Promise.resolve(answer));
    fireEvent.click(ask());
    fireEvent.click(await screen.findByRole('button', { name: 'Zavrni osnutek' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(ask()).toBeTruthy();
  });

  it('asks for nothing without instructions', () => {
    renderEditor(() => Promise.resolve(answer), { instructions: ' ' });
    expect(ask().disabled).toBe(true);
  });
});
