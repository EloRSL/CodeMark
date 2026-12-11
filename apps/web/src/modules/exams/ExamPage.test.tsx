// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ExamPage } from './ExamPage';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/lib/api', () => ({
  api: apiMock,
  errorKey: () => 'errors.INTERNAL',
}));

const examDetail = {
  role: 'professor',
  exam: {
    id: '00000000-0000-4000-8000-000000000057',
    title: 'Test exam',
    state: 'draft',
    opensAt: '2026-12-01T10:00:00.000Z',
    closesAt: '2026-12-02T10:00:00.000Z',
    currentVersion: 0,
    role: 'professor',
    practice: false,
  },
  joinCode: 'TEST-CODE',
  settings: DEFAULT_SETTINGS,
  draft: { schemaVersion: 1, tasks: [] },
  finalVersionTasks: [],
  versions: [],
  adjustments: [],
} satisfies ExamForProfessor;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  apiMock.mockResolvedValue(examDetail);
});

describe('ExamPage', () => {
  it('saves a changed draft once on pagehide and keeps beforeunload for the prompt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/exams/00000000-0000-4000-8000-000000000057']}>
          <Routes>
            <Route path="/exams/:examId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const title = await screen.findByLabelText('exams.fields.title');
    expect(title).toHaveProperty('maxLength', 200);
    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));
    await screen.findByRole('heading', { name: 'exams.task 1' });

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/exams/00000000-0000-4000-8000-000000000057/draft',
      expect.objectContaining({ method: 'PUT', keepalive: true }),
    );

    client.clear();
  });

  it('opens the students page once the exam is published', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderIn = (state: 'draft' | 'open' | 'closed') => {
      apiMock.mockResolvedValue({ ...examDetail, exam: { ...examDetail.exam, state } });
      render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/exams/00000000-0000-4000-8000-000000000057']}>
            <Routes>
              <Route path="/exams/:examId" element={<ExamPage />} />
              <Route path="/exams/:examId/students" element={<p>students page</p>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    };

    renderIn('draft');
    await screen.findByRole('button', { name: 'exams.preview' });
    expect(screen.queryByRole('button', { name: 'accounts.members.open' })).toBeNull();
    cleanup();
    client.clear();

    // Also after closing, when late decisions and corrections happen.
    renderIn('closed');
    expect(await screen.findByRole('button', { name: 'accounts.members.open' })).toBeTruthy();
    cleanup();
    client.clear();

    renderIn('open');
    fireEvent.click(await screen.findByRole('button', { name: 'accounts.members.open' }));
    expect(await screen.findByText('students page')).toBeTruthy();
    client.clear();
  });
});
