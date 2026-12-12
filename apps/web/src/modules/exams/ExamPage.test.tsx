// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor, type ExamForStudent } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ExamPage } from './ExamPage';
import { ApiClientError, NetworkError } from '@/lib/api';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();

  return {
    ...actual,
    api: apiMock,
    errorKey: () => 'errors.INTERNAL',
  };
});
vi.mock('@/modules/student/StudentExamPage', () => ({
  StudentExamPage: () => <textarea aria-label="Test student editor" defaultValue="print(42)" />,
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
  it('preserves the professor editor when refreshing the exam fails', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/exams/${examDetail.exam.id}`]}>
          <Routes>
            <Route path="/exams/:examId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const title = await screen.findByLabelText('exams.fields.title');
    expect(title).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));

    const editor = await screen.findByLabelText('exams.fields.instructions');

    fireEvent.change(editor, {
      target: { value: 'Unsaved task instructions' },
    });

    apiMock.mockRejectedValueOnce(new NetworkError('Connection lost'));

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText('errors.INTERNAL');

    const preservedEditor = screen.getByLabelText('exams.fields.instructions');

    expect(preservedEditor).toBe(editor);
    expect(preservedEditor).toHaveProperty('value', 'Unsaved task instructions');

    expect(screen.getByRole('button', { name: 'exams.saveDraft' })).toBeTruthy();

    client.clear();
  });
  it('hides the professor editor when access is denied during a refresh', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/exams/${examDetail.exam.id}`]}>
          <Routes>
            <Route path="/exams/:examId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByLabelText('exams.fields.title');

    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));

    await screen.findByLabelText('exams.fields.instructions');

    apiMock.mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403, 'Access denied'));

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByRole('alert');

    expect(screen.queryByLabelText('exams.fields.instructions')).toBeNull();

    expect(screen.queryByRole('button', { name: 'exams.saveDraft' })).toBeNull();

    client.clear();
  });
  it('preserves the student editor when refreshing the exam fails', async () => {
    const studentDetail: ExamForStudent = {
      role: 'student',
      exam: {
        ...examDetail.exam,
        role: 'student',
        state: 'open',
        currentVersion: 1,
      },
      autocomplete: true,
      view: {
        schemaVersion: 1,
        tasks: [],
      },
    };

    apiMock.mockResolvedValue(studentDetail);

    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/exams/${examDetail.exam.id}`]}>
          <Routes>
            <Route path="/exams/:examId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const editor = await screen.findByRole('textbox', {
      name: 'Test student editor',
    });

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });

    apiMock.mockRejectedValueOnce(new NetworkError('Connection lost'));

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText('student.statusOutdated');

    const preservedEditor = screen.getByRole('textbox', {
      name: 'Test student editor',
    });

    expect(preservedEditor).toBe(editor);
    expect(preservedEditor).toHaveProperty('value', 'print(123)');

    client.clear();
  });
});
