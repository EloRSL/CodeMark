// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor, type ExamForStudent } from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryRouter,
  createRoutesFromElements,
  Link,
  Route,
  RouterProvider,
} from 'react-router';
import { ExamPage } from './ExamPage';
import { ExamPreviewPage } from './ExamPreviewPage';
import { ApiClientError, NetworkError } from '@/lib/api';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

// The frame's header is tested in app-header.test.tsx; here it is a back link, and the page's sign-out question.
const { signOutGuard } = vi.hoisted(() => ({
  signOutGuard: { current: null as (() => Promise<boolean>) | null },
}));
vi.mock('@/components/ui/app-header', async () => {
  const { Link } = await import('react-router');
  return {
    HeaderSlot: ({ back }: { back?: string }) => (back ? <Link to={back}>common.back</Link> : null),
    useSignOutGuard: (guard: () => Promise<boolean>) => {
      signOutGuard.current = guard;
    },
  };
});

// The server's clock is polled by exams.status, which these tests don't send.
vi.mock('@/lib/status', () => ({
  useExamStatus: () => ({ status: {}, serverOffsetMs: 0, error: null, refresh: () => undefined }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sl' } }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();

  return {
    ...actual,
    api: apiMock,
  };
});
vi.mock('@/modules/student/StudentExamPage', () => ({
  StudentExamPage: ({ showStatusError }: { showStatusError: boolean }) => (
    <textarea
      aria-label="Test student editor"
      defaultValue="print(42)"
      data-show-status-error={showStatusError}
    />
  ),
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
  draftRev: 3,
  finalVersionTasks: [],
  versions: [],
  adjustments: [],
  criterionAdjustments: [],
} satisfies ExamForProfessor;

const SETTINGS_LABELS = [
  'exams.fields.title',
  'exams.fields.opensAt',
  'exams.fields.closesAt',
  'exams.fields.scale',
  'exams.autocomplete',
];
/** Switches to a tab of the editor (Radix Tabs open on mouse down). */
const show = (tab: 'exams.tasks' | 'exams.settings') =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: tab }));
const showFieldOf = (label: string) =>
  show(SETTINGS_LABELS.includes(label) ? 'exams.settings' : 'exams.tasks');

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
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/" element={<Link to={`/exams/${examId}`}>Open the exam</Link>} />
                <Route path="/exams/:examId" element={<ExamPage />} />
                <Route path="/exams/:examId/students" element={<p>students page</p>} />
                <Route path="/exams/:examId/review" element={<p>review screen</p>} />
              </>,
            ),
            { initialEntries: [`/exams/${examId}`] },
          )}
        />
      </QueryClientProvider>,
    );
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'exams.tasks' }));
    await screen.findByLabelText(taskTitle);
    return client;
  }

  it('starts an exam that is not open yet on its tasks, and stays there when it opens', async () => {
    server = { ...server, exam: { ...server.exam, state: 'scheduled', currentVersion: 1 } };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(<Route path="/exams/:examId" element={<ExamPage />} />),
            { initialEntries: [`/exams/${examId}`] },
          )}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText(taskTitle)).toBeTruthy();
    server = { ...server, exam: { ...server.exam, state: 'open' } };
    await act(() => client.refetchQueries({ queryKey: ['exam', examId] }));
    expect(screen.getByRole('tab', { name: 'exams.tasks' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  const type = (label: string, value: string) => {
    showFieldOf(label);
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  };
  const click = (name: string | RegExp) => {
    if (name === 'exams.saveSettings' || name === 'exams.closeNow') show('exams.settings');
    if (name === 'exams.back')
      return fireEvent.click(screen.getByRole('link', { name: 'common.back' }));
    fireEvent.click(screen.getByRole('button', { name }));
  };
  const valueOf = (label: string) => {
    showFieldOf(label);
    return screen.getByLabelText<HTMLInputElement>(label).value;
  };

  async function leaveAndComeBack() {
    click('exams.back');
    fireEvent.click(await screen.findByRole('link', { name: 'Open the exam' }));
    await screen.findByLabelText(taskTitle);
  }

  it('is still there after leaving and coming back, and in the next save', async () => {
    await openExam();
    type(taskTitle, 'New title');
    click(/^exams\.save(Draft|Changes)$/);
    await screen.findByText('exams.saveSuccess');
    expect(apiMock).toHaveBeenCalledTimes(2); // exams.get and the save: a save loads nothing

    await leaveAndComeBack();
    expect(valueOf(taskTitle)).toBe('New title');

    type('exams.fields.tips', 'A tip');
    click(/^exams\.save(Draft|Changes)$/);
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
    click(/^exams\.save(Draft|Changes)$/);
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
    click(/^exams\.save(Draft|Changes)$/);
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));

    apiMock.mockResolvedValueOnce(server.exam); // exams.updateSettings
    apiMock.mockRejectedValueOnce(new Error('No answer')); // the exams.get after it
    type('exams.fields.title', 'New exam title');
    click('exams.saveSettings');
    await screen.findByRole('alert');
    server = { ...server, exam: { ...server.exam, title: 'New exam title' } };

    saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });
    await screen.findByRole('heading', { name: 'New exam title' });
    expect(document.querySelector('[data-slot=alert][role=alert]')).toBeNull(); // not the fields' messages
  });
  it('keeps the editor hidden when a pending save finishes after access is denied', async () => {
    const client = await openExam();

    const saving = Promise.withResolvers<{ savedAt: string }>();
    apiMock.mockReturnValueOnce(saving.promise);

    type(taskTitle, 'New title');
    click(/^exams\.save(Draft|Changes)$/);

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledTimes(2);
    });

    apiMock.mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403, 'Access denied'));

    await client.invalidateQueries({
      queryKey: ['exam', examId],
    });

    await screen.findByText('errors.FORBIDDEN');

    expect(screen.queryByLabelText(taskTitle)).toBeNull();

    const reload = Promise.withResolvers<ExamForProfessor>();
    apiMock.mockReturnValueOnce(reload.promise);

    saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });

    try {
      await waitFor(() => {
        expect(apiMock).toHaveBeenCalledTimes(4);
      });

      expect(screen.queryByLabelText(taskTitle)).toBeNull();
      expect(screen.getByText('errors.FORBIDDEN')).toBeTruthy();
    } finally {
      reload.reject(new ApiClientError('FORBIDDEN', 403, 'Access denied'));
      client.clear();
    }
  });
  it('does not reach the cache when the save fails', async () => {
    const client = await openExam();
    apiMock.mockRejectedValueOnce(new Error('No answer'));
    type(taskTitle, 'New title');
    click(/^exams\.save(Draft|Changes)$/);
    await screen.findByRole('alert');
    expect(client.getQueryData(['exam', examId])).toEqual(server);
  });

  it('keeps what was typed during the save, and unsaved settings', async () => {
    const client = await openExam();
    const saving = Promise.withResolvers<{ savedAt: string }>();
    apiMock.mockReturnValueOnce(saving.promise);
    type('exams.fields.title', 'Unsaved exam title');
    type(taskTitle, 'New title');
    click(/^exams\.save(Draft|Changes)$/);
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));
    type(taskTitle, 'Newer title');
    saving.resolve({ savedAt: '2026-12-01T09:00:00.000Z' });
    await waitFor(() =>
      expect(client.getQueryData(['exam', examId])).toHaveProperty(
        'draft.tasks.0.title',
        'New title',
      ),
    );

    click(/^exams\.save(Draft|Changes)$/);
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
        [state, state === 'released' ? 'results.title' : 'review.open', 'review screen'] as const,
      ]),
    )(
      'a %s exam, %s says the edited task is lost and saves nothing',
      async (state, button, target) => {
        setState(state);
        await openExam();
        type(taskTitle, 'New title');

        click(button);
        // the router blocks the navigation a moment after the click
        await waitFor(() =>
          expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesClosedConfirm'),
        );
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
    it('a failed save on an open exam does not reload it', async () => {
      setState('open');
      await openExam();
      apiMock.mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'broken'));
      type(taskTitle, 'New title');
      click(/^exams\.save(Draft|Changes)$/);
      await waitFor(() => expect(document.querySelector('[data-slot=alert]')).not.toBeNull());
      expect(calls('exams.get')).toHaveLength(1);
    });

    it('a closed exam has no 2-second save', async () => {
      setState('closed');
      await openExam();
      type(taskTitle, 'New title');
      await act(() => new Promise((resolve) => setTimeout(resolve, 2200)));
      expect(saves()).toHaveLength(0);
    });

    it('an exam that closed while the page was open, saves nothing the second time', async () => {
      confirm.mockReset().mockReturnValue(true);
      setState('open');
      await openExam();
      setState('closed');
      apiMock.mockRejectedValueOnce(new ApiClientError('EXAM_CLOSED', 409, 'closed'));
      type(taskTitle, 'New title');

      click('exams.back');
      await screen.findByRole('alert', {}, { timeout: 3000 }); // the save failed, so the professor is told and stays
      await screen.findByRole('button', { name: 'review.open' }, { timeout: 3000 }); // the page knows it is closed

      // The router may still hold the first, stopped navigation for a moment: click again until it asks.
      // vi's waitFor, as testing-library's runs again on every change of the page, so on every click.
      await vi.waitFor(
        () => {
          click('exams.back');
          expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesClosedConfirm');
        },
        { timeout: 5000 },
      );
      expect(await screen.findByText('Open the exam', {}, { timeout: 3000 })).toBeTruthy();
      expect(saves()).toHaveLength(1);
    }, 10_000);
  });
});

describe('ExamPage', () => {
  it('saves a changed draft once on pagehide and keeps beforeunload for the prompt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'error');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: ['/exams/00000000-0000-4000-8000-000000000057'] },
          )}
        />
      </QueryClientProvider>,
    );

    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'exams.settings' }));
    expect(screen.getByLabelText('exams.fields.title')).toHaveProperty('maxLength', 200);
    show('exams.tasks');
    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));
    await screen.findByLabelText('exams.fields.taskTitle');
    expect(screen.getByLabelText<HTMLInputElement>('exams.fields.criterionName').value).toBe(
      'exams.defaultCriterionName',
    );

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/exams/00000000-0000-4000-8000-000000000057/draft?rev=3',
      expect.objectContaining({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
      }),
    );
    await act(() => Promise.resolve());
    expect(log).not.toHaveBeenCalled(); // it is logged only when it fails
    log.mockRestore();

    client.clear();
  });

  it('marks the open task, and only that one, in the task list', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(<Route path="/exams/:examId" element={<ExamPage />} />),
            { initialEntries: ['/exams/00000000-0000-4000-8000-000000000057'] },
          )}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'exams.addTask' }));
    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));
    // the open task is on the accent background, the others on the page's
    const taskItems = () =>
      within(screen.getByRole('list', { name: 'exams.tasks' })).getAllByRole('listitem');
    const picker = (item: HTMLElement) => within(item).getAllByRole('button')[0]!;
    const looks = () =>
      taskItems().map((item) => [
        picker(item).getAttribute('aria-current'),
        item.classList.contains('bg-accent'),
      ]);

    await waitFor(() => expect(taskItems()).toHaveLength(2));
    fireEvent.click(picker(taskItems()[0]!));

    expect(looks()).toEqual([
      ['true', true],
      [null, false],
    ]);
    client.clear();
  });

  it('opens the students page once the exam is published', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderIn = (state: 'draft' | 'open' | 'closed') => {
      apiMock.mockResolvedValue({ ...examDetail, exam: { ...examDetail.exam, state } });
      render(
        <QueryClientProvider client={client}>
          <RouterProvider
            router={createMemoryRouter(
              createRoutesFromElements(
                <>
                  <Route path="/exams/:examId" element={<ExamPage />} />
                  <Route path="/exams/:examId/students" element={<p>students page</p>} />
                </>,
              ),
              { initialEntries: ['/exams/00000000-0000-4000-8000-000000000057'] },
            )}
          />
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
  it('preserves the preview when refreshing the exam fails', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />}>
                  <Route path="preview" element={<ExamPreviewPage />} />
                </Route>
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}/preview`] },
          )}
        />
      </QueryClientProvider>,
    );

    // the exam's title in the header is the page's h1
    expect((await screen.findByRole('heading', { name: 'exams.preview' })).tagName).toBe('H2');
    expect(document.title).toContain(`exams.preview · ${examDetail.exam.title} · `);
    expect(apiMock.mock.calls.filter(([key]) => key === 'exams.get')).toHaveLength(1);

    apiMock.mockRejectedValueOnce(new NetworkError('Connection lost'));
    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findAllByRole('alert');

    expect(screen.getByRole('heading', { name: 'exams.preview' })).toBeTruthy();

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    apiMock.mockResolvedValue(examDetail);

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });

    expect(screen.getByRole('heading', { name: 'exams.preview' })).toBeTruthy();

    apiMock.mockRejectedValueOnce(new ApiClientError('FORBIDDEN', 403, 'Access denied'));

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText('errors.FORBIDDEN');

    expect(screen.queryByRole('heading', { name: 'exams.preview' })).toBeNull();
    client.clear();
  });
  it.each([
    new NetworkError('Connection lost'),
    new ApiClientError('INTERNAL', 500, 'Server error'),
    new ApiClientError('INTERNAL', 503, 'Service unavailable'),
  ])('preserves the professor editor during %s', async (error) => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}`] },
          )}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('button', { name: 'exams.addTask' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));

    const editor = await screen.findByLabelText('exams.fields.instructions');

    fireEvent.change(editor, {
      target: { value: 'Unsaved task instructions' },
    });

    apiMock.mockRejectedValueOnce(error);
    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText(
      error instanceof NetworkError ? 'common.networkError' : 'errors.INTERNAL',
    );
    const preservedEditor = screen.getByLabelText('exams.fields.instructions');

    expect(preservedEditor).toBe(editor);
    expect(preservedEditor).toHaveProperty('value', 'Unsaved task instructions');

    expect(screen.getByRole('button', { name: /^exams\.save(Draft|Changes)$/ })).toBeTruthy();
    apiMock.mockResolvedValue(examDetail);

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });

    expect(screen.getByLabelText('exams.fields.instructions')).toBe(editor);
    expect(editor).toHaveProperty('value', 'Unsaved task instructions');
    client.clear();
  });
  it.each([
    new ApiClientError('UNAUTHENTICATED', 401, 'Session expired'),
    new ApiClientError('FORBIDDEN', 403, 'Access denied'),
    new ApiClientError('NOT_FOUND', 404, 'Exam not found'),
  ])('hides the professor editor during %s', async (error) => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}`] },
          )}
        />
      </QueryClientProvider>,
    );

    await screen.findByRole('button', { name: 'exams.addTask' });

    fireEvent.click(screen.getByRole('button', { name: 'exams.addTask' }));

    await screen.findByLabelText('exams.fields.instructions');

    apiMock.mockRejectedValueOnce(error);
    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText(`errors.${error.code}`);
    expect(screen.queryByLabelText('exams.fields.instructions')).toBeNull();

    expect(screen.queryByRole('button', { name: /^exams\.save(Draft|Changes)$/ })).toBeNull();

    client.clear();
  });
  it.each([
    new NetworkError('Connection lost'),
    new ApiClientError('INTERNAL', 500, 'Server error'),
    new ApiClientError('INTERNAL', 503, 'Service unavailable'),
  ])('preserves the student editor during %s', async (error) => {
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
      finishedAt: null,
    };

    apiMock.mockResolvedValue(studentDetail);

    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}`] },
          )}
        />
      </QueryClientProvider>,
    );

    const editor = await screen.findByRole('textbox', {
      name: 'Test student editor',
    });

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });

    apiMock.mockRejectedValueOnce(error);
    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText('student.statusOutdated');
    expect(
      screen.getByText(error instanceof NetworkError ? 'common.networkError' : 'errors.INTERNAL'),
    ).toBeTruthy();
    const preservedEditor = screen.getByRole('textbox', {
      name: 'Test student editor',
    });

    expect(preservedEditor).toBe(editor);
    expect(preservedEditor).toHaveProperty('value', 'print(123)');
    expect(preservedEditor.getAttribute('data-show-status-error')).toBe('false');
    apiMock.mockResolvedValue(studentDetail);

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText('student.statusOutdated')).toBeNull();
    });

    expect(screen.getByRole('textbox', { name: 'Test student editor' })).toBe(editor);

    expect(editor).toHaveProperty('value', 'print(123)');
    client.clear();
  });
  it.each([
    new ApiClientError('UNAUTHENTICATED', 401, 'Session expired'),
    new ApiClientError('FORBIDDEN', 403, 'Access denied'),
    new ApiClientError('NOT_FOUND', 404, 'Exam not found'),
  ])('hides the student editor during %s', async (error) => {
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
      finishedAt: null,
    };

    apiMock.mockResolvedValue(studentDetail);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}`] },
          )}
        />
      </QueryClientProvider>,
    );

    const editor = await screen.findByRole('textbox', {
      name: 'Test student editor',
    });

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });

    apiMock.mockRejectedValueOnce(error);

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    await screen.findByText(`errors.${error.code}`);

    expect(
      screen.queryByRole('textbox', {
        name: 'Test student editor',
      }),
    ).toBeNull();
    apiMock.mockResolvedValue(studentDetail);

    await client.invalidateQueries({
      queryKey: ['exam', examDetail.exam.id],
    });

    const restoredEditor = await screen.findByRole('textbox', {
      name: 'Test student editor',
    });

    expect(restoredEditor).toHaveProperty('value', 'print(123)');
    expect(screen.queryByRole('alert')).toBeNull();
    client.clear();
  });
  it.each([
    new NetworkError('Connection lost'),
    new ApiClientError('INTERNAL', 500, 'Server error'),
    new ApiClientError('FORBIDDEN', 403, 'Access denied'),
  ])('shows an error without an editor when initial loading fails: %s', async (error) => {
    apiMock.mockRejectedValue(error);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(
              <>
                <Route path="/exams/:examId" element={<ExamPage />} />
              </>,
            ),
            { initialEntries: [`/exams/${examDetail.exam.id}`] },
          )}
        />
      </QueryClientProvider>,
    );

    await screen.findByText(
      error instanceof NetworkError ? 'common.networkError' : `errors.${error.code}`,
    );

    expect(screen.queryByRole('button', { name: 'exams.addTask' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();

    client.clear();
  });
});
