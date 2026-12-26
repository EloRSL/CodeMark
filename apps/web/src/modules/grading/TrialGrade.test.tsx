// @vitest-environment jsdom
import type { Task } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { api, ApiClientError } from '@/lib/api';
import { TrialGrade } from './TrialGrade';

vi.mock('@/lib/api', { spy: true });
vi.mock('@/lib/editor/CodeEditor', () => ({
  CodeEditor: (props: { value: string; readOnly?: boolean; onChange: (value: string) => void }) => (
    <textarea
      value={props.value}
      readOnly={props.readOnly}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const criterionId = crypto.randomUUID();
const task: Task = {
  id: crypto.randomUUID(),
  title: 'Vsota',
  instructions: 'Seštej.',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [{ id: criterionId, name: 'Berljivost', description: '', maxPoints: 2, kind: 'ai' }],
  tests: [],
};
const run = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Preizkusi ocenjevanje' });

function renderTrial() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TrialGrade examId="exam" task={task} />
    </QueryClientProvider>,
  );
}

describe('TrialGrade', () => {
  it('sends the sample code and shows the suggested points with their reason', async () => {
    vi.mocked(api).mockResolvedValue({
      suggestions: [{ criterionId, points: 1.5, reason: 'Imena so jasna.' }],
    } as never);
    renderTrial();
    expect(run().disabled).toBe(true); // no code yet
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    fireEvent.click(run());
    expect(await screen.findByText(/Berljivost: 1,5 od 2\. Imena so jasna\./)).toBeTruthy();
    expect(api).toHaveBeenCalledWith('grading.trial', {
      params: { examId: 'exam', taskId: task.id },
      body: { code: 'print(1)' },
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(2)' } });
    await waitFor(() => expect(screen.queryByText(/Imena so jasna/)).toBeNull());
  });

  it('asks for a reload when another tab replaced the rubric the AI graded by', async () => {
    vi.mocked(api).mockResolvedValue({
      suggestions: [
        { criterionId, points: 1.5, reason: 'Imena so jasna.' },
        { criterionId: crypto.randomUUID(), points: 1, reason: 'Merilo, ki ga ni več.' },
      ],
    } as never);
    renderTrial();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    fireEvent.click(run());
    expect((await screen.findByRole('alert')).textContent).toContain('Osvežite stran');
    expect(screen.queryByText(/Imena so jasna/)).toBeNull();
  });

  it('asks for a reload when the saved rubric has an "ai" criterion fewer than the shown one', async () => {
    vi.mocked(api).mockResolvedValue({ suggestions: [] } as never);
    renderTrial();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    fireEvent.click(run());
    expect((await screen.findByRole('alert')).textContent).toContain('Osvežite stran');
  });

  it('keeps the code unchanged while the AI grades it', async () => {
    vi.mocked(api).mockReturnValue(new Promise(() => undefined) as never);
    renderTrial();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    fireEvent.click(run());
    await waitFor(() =>
      expect(screen.getByRole<HTMLTextAreaElement>('textbox').readOnly).toBe(true),
    );
    expect(run().disabled).toBe(true);
  });

  it('shows why the AI gave no grade', async () => {
    vi.mocked(api).mockRejectedValue(new ApiClientError('AI_UNAVAILABLE', 503, 'down'));
    renderTrial();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    fireEvent.click(run());
    expect((await screen.findByRole('alert')).textContent).toContain('ni na voljo');
  });
});
