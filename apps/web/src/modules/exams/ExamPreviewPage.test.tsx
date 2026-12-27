// @vitest-environment jsdom
import type { ExamContent, ExamState } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { ExamPreviewPage } from './ExamPreviewPage';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/lib/api', { spy: true });
vi.mock('@/modules/grading', () => ({ TrialGrade: () => <p>trial grading</p> }));
vi.mock('./TaskTextContent', () => ({ TaskTextContent: () => null }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const draft: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      id: crypto.randomUUID(),
      title: 'Sum',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        { id: crypto.randomUUID(), name: 'Clear', description: '', maxPoints: 1, kind: 'ai' },
      ],
      tests: [],
    },
    {
      id: crypto.randomUUID(),
      title: 'Count',
      language: 'sql',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        { id: crypto.randomUUID(), name: 'Runs', description: '', maxPoints: 1, kind: 'runs' },
      ],
      tests: [],
    },
  ],
};

async function open(state: ExamState) {
  vi.mocked(api).mockResolvedValue({ role: 'professor', exam: { state } } as never);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: '/exams/:examId',
              element: <Outlet context={draft} />,
              children: [{ path: 'preview', element: <ExamPreviewPage /> }],
            },
          ],
          { initialEntries: ['/exams/exam/preview'] },
        )}
      />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(client.getQueryState(['exam', 'exam'])?.status).toBe('success'));
}

it('shows the language and its hint, as the student sees them (S55)', async () => {
  await open('draft');
  const [python, sql] = screen.getAllByRole('article');
  expect(sql!.textContent).toMatch(/Countlanguages\.sql.*student\.languageHint\.sql/);
  expect(python!.textContent).not.toContain('languages.');
  expect(python!.textContent).not.toContain('languageHint');
});

describe('ExamPreviewPage, trial grading (S10)', () => {
  it('offers it while the draft can still be saved', async () => {
    await open('draft');
    expect(await screen.findByText('trial grading')).toBeTruthy();
    // only for a task with an "ai" criterion: the API refuses the others
    expect(screen.getByText('Count')).toBeTruthy();
    expect(screen.getAllByText('trial grading')).toHaveLength(1);
  });

  it('offers none on a closed exam: the AI would grade the saved rubric, not the shown one', async () => {
    await open('closed');
    expect(screen.getByText('Sum')).toBeTruthy();
    expect(screen.queryByText('trial grading')).toBeNull();
  });
});
