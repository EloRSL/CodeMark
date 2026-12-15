// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { ApiClientError } from '@/lib/api';
import { ExamPage } from './ExamPage';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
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

describe('a saved draft', () => {
  const examId = examDetail.exam.id;
  const taskTitle = 'exams.fields.taskTitle';
  let server: ExamForProfessor;
  let savedDrafts: ExamForProfessor['draft'][];

  beforeEach(() => {
    server = {
      ...examDetail,
      draft: {
        schemaVersion: 1,
        tasks: [
          {
            id: '00000000-0000-4000-8000-000000000108',
            title: 'Old title',
            instructions: '',
            tips: '',
            starterCode: '',
            timeLimitMs: 2000,
            criteria: [],
            tests: [],
          },
        ],
      },
    };
    savedDrafts = [];
    apiMock.mockReset();
    apiMock.mockImplementation(async (key: string, args: { body: ExamForProfessor['draft'] }) => {
      if (key === 'exams.get') return server;
      if (key !== 'exams.saveDraft') throw new Error(`Unexpected ${key}`);
      savedDrafts.push(args.body);
      server = { ...server, draft: args.body };
      return { savedAt: '2026-12-01T09:00:00.000Z' };
    });
  });

  async function openExam() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/exams/${examId}`]}>
          <Routes>
            <Route path="/" element={<Link to={`/exams/${examId}`}>Open the exam</Link>} />
            <Route path="/exams/:examId" element={<ExamPage />} />
            <Route path="/exams/:examId/students" element={<p>students page</p>} />
            <Route path="/exams/:examId/review" element={<p>review screen</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByLabelText(taskTitle);
    return client;
  }

  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

  async function leaveAndComeBack() {
    click('exams.back');
    fireEvent.click(await screen.findByRole('link', { name: 'Open the exam' }));
    await screen.findByLabelText(taskTitle);
  }

  it('is still there after leaving and coming back, and in the next save', async () => {
    await openExam();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');
    expect(apiMock).toHaveBeenCalledTimes(2); // exams.get and the save: a save loads nothing

    await leaveAndComeBack();
    expect(valueOf(taskTitle)).toBe('New title');

    type('exams.fields.tips', 'A tip');
    click('exams.saveDraft');
    await waitFor(() => expect(savedDrafts).toHaveLength(2));
    expect(savedDrafts[1]?.tasks[0]).toMatchObject({ title: 'New title', tips: 'A tip' });
  });

  it('is not replaced by an exams.get that started before the save', async () => {
    await openExam();
    const reload = Promise.withResolvers<ExamForProfessor>();
    apiMock.mockResolvedValueOnce(server.exam); // exams.updateSettings
    apiMock.mockReturnValueOnce(reload.promise); // the exams.get after it
    type('exams.fields.title', 'New exam title');
    click('exams.saveSettings');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(3));
    server = { ...server, exam: { ...server.exam, title: 'New exam title' } };
    const beforeSave = server;

    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');
    expect(apiMock.mock.calls.slice(3).map(([key]) => key as string)).toEqual([
      'exams.saveDraft',
      'exams.get', // after the save, so it reads the new draft
    ]);
    reload.resolve(beforeSave);
    await screen.findByRole('heading', { name: 'New exam title' });

    await leaveAndComeBack();
    expect(valueOf(taskTitle)).toBe('New title');
  });

  it('starts a failed exams.get again instead of only hiding its error', async () => {
    await openExam();
    const saving = Promise.withResolvers<{ savedAt: string }>();
    apiMock.mockReturnValueOnce(saving.promise);
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));

    apiMock.mockResolvedValueOnce(server.exam); // exams.updateSettings
    apiMock.mockRejectedValueOnce(new Error('No answer')); // the exams.get after it
    type('exams.fields.title', 'New exam title');
    click('exams.saveSettings');
    await screen.findByRole('alert');
    server = { ...server, exam: { ...server.exam, title: 'New exam title' } };

    saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });
    await screen.findByRole('heading', { name: 'New exam title' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not reach the cache when the save fails', async () => {
    const client = await openExam();
    apiMock.mockRejectedValueOnce(new Error('No answer'));
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await screen.findByRole('alert');
    expect(client.getQueryData(['exam', examId])).toEqual(server);
  });

  it('keeps what was typed during the save, and unsaved settings', async () => {
    const client = await openExam();
    const saving = Promise.withResolvers<{ savedAt: string }>();
    apiMock.mockReturnValueOnce(saving.promise);
    type('exams.fields.title', 'Unsaved exam title');
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));
    type(taskTitle, 'Newer title');
    saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });
    await waitFor(() =>
      expect(client.getQueryData(['exam', examId])).toHaveProperty(
        'draft.tasks.0.title',
        'New title',
      ),
    );

    click('exams.saveDraft');
    await waitFor(() => expect(savedDrafts).toHaveLength(1));
    expect(savedDrafts[0]?.tasks[0]?.title).toBe('Newer title');
    expect(valueOf(taskTitle)).toBe('Newer title');
    expect(valueOf('exams.fields.title')).toBe('Unsaved exam title');
    await waitFor(() =>
      expect(client.getQueryData(['exam', examId])).toHaveProperty(
        'draft.tasks.0.title',
        'Newer title',
      ),
    );
  });

  describe('when the professor leaves', () => {
    const confirm = vi.fn<(question: string) => boolean>();
    beforeEach(() => {
      confirm.mockReset().mockReturnValueOnce(false).mockReturnValue(true);
      vi.stubGlobal('confirm', confirm);
    });
    const setState = (state: ExamForProfessor['exam']['state']) => {
      server = { ...server, exam: { ...server.exam, state } };
    };
    const calls = (endpoint: string) => apiMock.mock.calls.filter(([key]) => key === endpoint);
    const saves = () => calls('exams.saveDraft');

    it.each([
      ['draft', 'exams.back', 'Open the exam'],
      ['open', 'exams.back', 'Open the exam'],
      ['open', 'accounts.members.open', 'students page'],
    ] as const)('a %s exam, %s asks, then saves the edited task', async (state, button, target) => {
      setState(state);
      await openExam();
      expect(screen.queryByRole('button', { name: 'review.open' })).toBeNull();
      type(taskTitle, 'New title');

      click(button);
      expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesConfirm');
      expect(saves()).toHaveLength(0);
      expect(valueOf(taskTitle)).toBe('New title'); // the professor stayed

      const saving = Promise.withResolvers<{ savedAt: string }>();
      apiMock.mockReturnValueOnce(saving.promise);
      click(button);
      await waitFor(() => expect(saves()).toHaveLength(1));
      expect(saves()[0]?.[1]).toHaveProperty('body.tasks.0.title', 'New title');
      expect(screen.queryByText(target)).toBeNull(); // the save isn't done yet
      saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });
      expect(await screen.findByText(target)).toBeTruthy();
    });

    it.each(
      (['closed', 'released'] as const).flatMap((state) => [
        [state, 'exams.back', 'Open the exam'] as const,
        [state, 'accounts.members.open', 'students page'] as const,
        [state, 'review.open', 'review screen'] as const,
      ]),
    )(
      'a %s exam, %s says the edited task is lost and saves nothing',
      async (state, button, target) => {
        setState(state);
        await openExam();
        type(taskTitle, 'New title');

        click(button);
        expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesClosedConfirm');
        expect(valueOf(taskTitle)).toBe('New title');

        click(button);
        expect(await screen.findByText(target)).toBeTruthy();
        expect(saves()).toHaveLength(0);
      },
    );

    it.each([
      ['open', 'exams.unsavedChangesConfirm'],
      ['closed', 'exams.unsavedChangesClosedConfirm'],
    ] as const)('a %s exam, asks about unsaved settings too', async (state, question) => {
      setState(state);
      await openExam();
      type('exams.fields.title', 'Unsaved exam title');
      click('exams.back');
      expect(confirm).toHaveBeenLastCalledWith(question);
      expect(valueOf('exams.fields.title')).toBe('Unsaved exam title'); // the professor stayed
    });

    it('a closed exam without changes, asks nothing', async () => {
      setState('closed');
      await openExam();
      click('exams.back');
      expect(await screen.findByText('Open the exam')).toBeTruthy();
      expect(confirm).not.toHaveBeenCalled();
    });

    // A reload that fails hides the editor, so a save that fails starts one only when it tells
    // something new.
    it.each([
      ['open', new ApiClientError('INTERNAL', 500, 'broken')],
      ['closed', new ApiClientError('EXAM_CLOSED', 409, 'closed')],
    ] as const)('a failed save on a known %s exam does not reload it', async (state, error) => {
      setState(state);
      await openExam();
      apiMock.mockRejectedValueOnce(error);
      type(taskTitle, 'New title');
      click('exams.saveDraft');
      await screen.findByRole('alert');
      expect(calls('exams.get')).toHaveLength(1);
    });

    it('an exam that closed while the page was open, saves nothing the second time', async () => {
      confirm.mockReset().mockReturnValue(true);
      setState('open');
      await openExam();
      setState('closed');
      apiMock.mockRejectedValueOnce(new ApiClientError('EXAM_CLOSED', 409, 'closed'));
      type(taskTitle, 'New title');

      click('exams.back');
      await screen.findByRole('alert'); // the save failed, so the professor is told and stays
      await screen.findByRole('button', { name: 'review.open' }); // the page knows it is closed

      click('exams.back');
      expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesClosedConfirm');
      expect(await screen.findByText('Open the exam')).toBeTruthy();
      expect(saves()).toHaveLength(1);
    });
  });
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
