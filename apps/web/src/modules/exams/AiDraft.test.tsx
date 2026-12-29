// @vitest-environment jsdom
import type { AiDraftResponse, Task } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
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
        languageLocked={false}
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

  it('drafts only the rubric of an SQL task: the server drafts no SQL tests', () => {
    renderEditor(() => Promise.resolve(answer), { language: 'sql' });
    expect(screen.queryByRole('button', { name: i18n.t('aiDraft.tests') })).toBeNull();
    expect(screen.getByRole('button', { name: i18n.t('aiDraft.rubric') })).toBeTruthy();
    cleanup();
    renderEditor(() => Promise.resolve(answer), { language: 'javascript' });
    expect(ask()).toBeTruthy();
  });

  it('changes nothing when rejected', async () => {
    const onChange = renderEditor(() => Promise.resolve(answer));
    fireEvent.click(ask());
    fireEvent.click(await screen.findByRole('button', { name: 'Zavrni osnutek' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(ask()).toBeTruthy();
  });

  it('replaces the tests the task has, with titles over its columns', async () => {
    const old = { ...test, id: crypto.randomUUID(), input: '9', expectedOutput: '9' };
    const onChange = renderEditor(() => Promise.resolve(answer), { tests: [old] });
    fireEvent.click(ask());
    const draft = within(await screen.findByRole('group', { name: /Osnutek umetne inteligence/ }));
    // from sm up the row's own title is hidden: the draft repeats the column titles above it
    expect(draft.getAllByText(i18n.t('exams.fields.testInput'))).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Sprejmi osnutek' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...task, tests: drafted });
  });

  it('replaces the criteria with an accepted rubric', async () => {
    const criteria = [
      {
        id: crypto.randomUUID(),
        name: 'Pravilnost',
        description: '',
        maxPoints: 3,
        kind: 'runs' as const,
      },
    ];
    const onChange = renderEditor(() =>
      Promise.resolve({ part: 'rubric', criteria, neuronsUsed: 1, model: 'fake' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Predlagaj merila z UI' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sprejmi osnutek' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...task, criteria });
  });

  it('says why no draft came, and can ask again', async () => {
    const onChange = renderEditor(() =>
      Promise.reject(new ApiClientError('LIMIT_EXCEEDED', 422, 'quota')),
    );
    fireEvent.click(ask());
    expect((await screen.findByRole('alert')).textContent).toContain('Dosežena je omejitev');
    expect(ask().disabled).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('asks for nothing without instructions', () => {
    renderEditor(() => Promise.resolve(answer), { instructions: ' ' });
    expect(ask().disabled).toBe(true);
  });
});
