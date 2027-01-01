// @vitest-environment jsdom
// The behaviour of issue #127 on the exam editor: what closing, saving and leaving do.
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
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
import { ApiClientError, NetworkError } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { ExamPage } from './ExamPage';

const { apiMock, signOutGuard, statusEnabled, statusMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
  statusEnabled: vi.fn(),
  signOutGuard: { current: null as (() => Promise<boolean>) | null },
  statusMock: { status: {} as object | null, serverOffsetMs: 0, error: null as Error | null },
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
vi.mock('@/lib/status', () => ({
  useExamStatus: (_: string, options: { enabled: boolean }) => {
    statusEnabled(options.enabled);
    return { ...statusMock, refresh: () => undefined };
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sl' } }),
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));

const examId = '00000000-0000-4000-8000-000000000120';
const taskTitle = 'exams.fields.taskTitle';
let server: ExamForProfessor;
const confirm = vi.fn<(question: string) => boolean>();

const detail = (exam: Partial<ExamForProfessor['exam']> = {}): ExamForProfessor => ({
  role: 'professor',
  exam: {
    id: examId,
    title: 'Exam',
    state: 'open',
    opensAt: '2026-12-01T10:00:00.000Z',
    closesAt: '2027-12-02T10:00:00.000Z',
    currentVersion: 1,
    role: 'professor',
    practice: false,
    ...exam,
  },
  joinCode: 'TEST-CODE',
  settings: DEFAULT_SETTINGS,
  draft: {
    schemaVersion: 1,
    tasks: [
      {
        id: '00000000-0000-4000-8000-000000000121',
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
  draftRev: 0,
  finalVersionTasks: [],
  versions: [],
  adjustments: [],
  criterionAdjustments: [],
});

/** What the API does by default; a test replaces a key to make it fail or wait. */
let handlers: Record<string, (args: { body?: unknown }) => unknown>;
const calls = (key: string) => apiMock.mock.calls.filter(([name]) => name === key);

beforeEach(() => {
  server = detail();
  statusMock.status = {};
  statusMock.serverOffsetMs = 0;
  statusMock.error = null;
  statusEnabled.mockReset();
  handlers = {
    'exams.get': () => server,
    'exams.saveDraft': ({ body }) => {
      server = { ...server, draft: body as ExamForProfessor['draft'] };
      return { savedAt: '2026-12-01T09:00:00.000Z' };
    },
    'exams.updateSettings': () => server.exam,
    'exams.newVersion': () => server.exam,
    'exams.publish': () => ({ version: 1 }),
  };
  apiMock.mockReset();
  apiMock.mockImplementation(async (key: string, args: { body?: unknown }) => {
    const handler = handlers[key];
    if (!handler) throw new Error(`Unexpected ${key}`);
    return handler(args);
  });
  confirm.mockReset().mockReturnValue(true);
  vi.stubGlobal('confirm', confirm);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openExam(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  { onTasks = true } = {},
) {
  const router = createMemoryRouter(
    createRoutesFromElements(
      <>
        <Route path="/" element={<Link to={`/exams/${examId}`}>Open the exam</Link>} />
        <Route path="/exams/:examId" element={<ExamPage />}>
          <Route index element={<></>} />
          <Route path="preview" element={<p>The preview</p>} />
        </Route>
        <Route path="/exams/:examId/students" element={<p>students page</p>} />
      </>,
    ),
    { initialEntries: ['/', `/exams/${examId}`], initialIndex: 1 },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const tasks = await screen.findByRole('tab', { name: 'exams.tasks' });
  if (onTasks) {
    fireEvent.mouseDown(tasks);
    await screen.findByLabelText(taskTitle);
  }
  return { client, router };
}

const show = (tab: 'exams.overview.tab' | 'exams.tasks' | 'exams.settings') =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: tab }));
const typeTask = (value: string) => {
  show('exams.tasks');
  fireEvent.change(screen.getByLabelText(taskTitle), { target: { value } });
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const typeSetting = (field: string, value: string) => {
  show('exams.settings');
  fireEvent.change(screen.getByLabelText(`exams.fields.${field}`), { target: { value } });
};
const setting = (field: string) =>
  screen.getByLabelText<HTMLInputElement>(`exams.fields.${field}`).value;
const fail = () => {
  throw new ApiClientError('INTERNAL', 500, 'broken');
};
/** The page-level messages, not the messages under the fields. */
const pageAlerts = () => [...document.querySelectorAll('[data-slot=alert][role=alert]')];

describe('a closed exam', () => {
  it('keeps the editor when the reload after EXAM_CLOSED fails', async () => {
    const { client } = await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('EXAM_CLOSED', 409, 'closed');
    };
    handlers['exams.get'] = () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    };
    typeTask('New title');
    press('exams.saveDraft');
    await waitFor(() => expect(client.getQueryState(['exam', examId])?.status).toBe('error'));
    expect((screen.getByLabelText(taskTitle) as HTMLInputElement).value).toBe('New title');
  });

  it('opens the preview without saving the draft', async () => {
    server = detail({ state: 'closed' });
    await openExam();
    typeTask('New title');
    press('exams.preview');
    expect(await screen.findByText('The preview')).toBeTruthy();
    expect(calls('exams.saveDraft')).toHaveLength(0);
  });

  it('is shown as closed after a draft the server refuses as invalid', async () => {
    await openExam();
    handlers['exams.saveDraft'] = () => {
      server = detail({ state: 'closed' });
      throw new ApiClientError('BAD_REQUEST', 400, 'invalid');
    };
    typeTask('New title');
    press('exams.saveDraft');
    expect(await screen.findByText('exams.closedNotice')).toBeTruthy();
  });

  it('is shown as closed when a new version finds it closed', async () => {
    await openExam();
    expect(screen.queryByText('exams.closedNotice')).toBeNull();
    handlers['exams.newVersion'] = () => {
      server = detail({ state: 'closed' });
      throw new ApiClientError('EXAM_CLOSED', 409, 'closed');
    };
    show('exams.overview.tab');
    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Fix' } });
    press('exams.newVersion');
    show('exams.tasks'); // the overview has no editor, so no notice about it
    expect(await screen.findByText('exams.closedNotice')).toBeTruthy();
  });

  it('is shown as closed when a settings save finds it closed', async () => {
    await openExam();
    handlers['exams.updateSettings'] = () => {
      server = detail({ state: 'closed' });
      throw new ApiClientError('EXAM_CLOSED', 409, 'closed');
    };
    typeSetting('closesAt', '2027-12-05T10:00');
    press('exams.saveSettings');
    expect(await screen.findByText('exams.closedNotice')).toBeTruthy();
  });

  it('is shown as closed once the status poll says so', async () => {
    statusMock.status = null;
    await openExam();
    statusMock.status = { state: 'open' };
    typeTask('Title'); // the next render reads the status
    expect(calls('exams.get')).toHaveLength(1); // the same state: nothing to load
    server = detail({ state: 'closed' });
    statusMock.status = { state: 'closed' };
    typeTask('New title');
    expect(await screen.findByText('exams.closedNotice')).toBeTruthy();
  });
});

describe('AI drafts', () => {
  const withInstructions = (state: 'open' | 'closed') => {
    const exam = detail({ state });
    exam.draft.tasks[0]!.instructions = 'Print the sum.';
    return exam;
  };

  it('saves the draft before it asks the AI, which reads the saved one', async () => {
    server = withInstructions('open');
    handlers['grading.draft'] = () => ({ part: 'tests', tests: [], neuronsUsed: 0, model: 'fake' });
    await openExam();
    typeTask('New title');
    press('aiDraft.tests');
    await waitFor(() => expect(calls('grading.draft')).toHaveLength(1));
    const order = apiMock.mock.calls.map(([name]) => name);
    expect(order.indexOf('exams.saveDraft')).toBeGreaterThan(-1);
    expect(order.indexOf('exams.saveDraft')).toBeLessThan(order.indexOf('grading.draft'));
  });

  it('asks the AI nothing when that save fails, and says so', async () => {
    server = withInstructions('open');
    handlers['grading.draft'] = () => ({ part: 'tests', tests: [], neuronsUsed: 0, model: 'fake' });
    await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    };
    typeTask('New title');
    press('aiDraft.tests');
    // the AI would draft from the old saved instructions, or not find a new task
    await waitFor(() =>
      expect(screen.getAllByRole('alert').some((a) => a.textContent === 'errors.INTERNAL')).toBe(
        true,
      ),
    );
    expect(calls('grading.draft')).toHaveLength(0);
  });

  it('offers none on a closed exam, whose draft cannot be saved', async () => {
    server = withInstructions('closed');
    await openExam();
    expect(screen.queryByRole('button', { name: 'aiDraft.tests' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'aiDraft.rubric' })).toBeNull();
  });
});

describe('leaving and signing out', () => {
  it('shows a failed save under the header, on both tabs', async () => {
    await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    };
    typeTask('New title');
    fireEvent.click(screen.getByRole('link', { name: 'common.back' }));
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    show('exams.settings');
    expect(pageAlerts()).toHaveLength(1);
    // in the part that stays on the screen while the page scrolls
    expect(screen.getByRole('heading', { level: 1 }).closest('.sticky')).toBe(
      pageAlerts()[0]!.closest('.sticky'),
    );
    expect(pageAlerts()[0]!.closest('.sticky')).not.toBeNull();
    expect(screen.queryByText('Open the exam')).toBeNull();
  });

  it('says that the draft is saved only until the next change', async () => {
    await openExam();
    typeTask('New title');
    press('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');
    typeTask('Newer title');
    expect(screen.queryByText('exams.saveSuccess')).toBeNull();
  });

  it('drops the error of a refused save once the draft is changed back to what is saved', async () => {
    await openExam();
    const before = screen.getByLabelText<HTMLInputElement>(taskTitle).value;
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('BAD_REQUEST', 400, 'refused');
    };
    typeTask('New title');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    typeTask('Newer title');
    expect(pageAlerts()).toHaveLength(1);
    typeTask(before);
    expect(pageAlerts()).toHaveLength(0);
  });

  it('saves what was typed while the save before leaving ran', async () => {
    await openExam();
    const first = Promise.withResolvers<void>();
    handlers['exams.saveDraft'] = ({ body }) => {
      const saved = body as ExamForProfessor['draft'];
      server = { ...server, draft: saved };
      return calls('exams.saveDraft').length === 1
        ? first.promise.then(() => ({ savedAt: '' }))
        : { savedAt: '' };
    };
    typeTask('New title');
    fireEvent.click(screen.getByRole('link', { name: 'common.back' }));
    await waitFor(() => expect(calls('exams.saveDraft')).toHaveLength(1));
    typeTask('Newer title');
    await act(async () => first.resolve());
    await screen.findByText('Open the exam');
    expect(server.draft.tasks[0]?.title).toBe('Newer title');
  });

  it('asks before signing out, saves the draft, and asks again when the save fails', async () => {
    await openExam();
    typeTask('New title');
    confirm.mockReturnValueOnce(false);
    expect(await signOutGuard.current!()).toBe(false);
    expect(calls('exams.saveDraft')).toHaveLength(0);

    expect(await signOutGuard.current!()).toBe(true);
    expect(calls('exams.saveDraft')).toHaveLength(1);
    expect(server.draft.tasks[0]?.title).toBe('New title');

    typeTask('Newer title');
    handlers['exams.saveDraft'] = fail;
    confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await signOutGuard.current!()).toBe(false);
    expect(confirm).toHaveBeenLastCalledWith('exams.signOutUnsavedConfirm');
    // with an expired session no save works, and signing out still must
    expect(await signOutGuard.current!()).toBe(true);
  });

  it('asks nothing more while the page closes after a sign-out', async () => {
    const { client } = await openExam();
    typeSetting('title', 'New exam');
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(true);
    client.setQueryData(ME_QUERY_KEY, null);
    expect(closing()).toBe(false);
  });

  it('shows on the preview why a failed settings save keeps the professor there', async () => {
    await openExam();
    const saving = Promise.withResolvers<ExamForProfessor['exam']>();
    handlers['exams.updateSettings'] = () => saving.promise;
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    press('exams.preview');
    await screen.findByText('The preview');
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => saving.reject(new ApiClientError('INTERNAL', 500, 'broken')));
    expect((await screen.findByRole('alert')).textContent).toBe('errors.INTERNAL');
  });

  it('asks nothing when signing out without changes', async () => {
    await openExam();
    expect(await signOutGuard.current!()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('says that a running settings save still completes, and stays when it fails', async () => {
    await openExam();
    const saving = Promise.withResolvers<ExamForProfessor['exam']>();
    handlers['exams.updateSettings'] = () => saving.promise;
    show('exams.settings');
    fireEvent.change(screen.getByLabelText('exams.fields.title'), {
      target: { value: 'New exam' },
    });
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(1));
    fireEvent.click(screen.getByRole('link', { name: 'common.back' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0]![0]).toContain('exams.unsavedChangesSettingsSaving');

    await act(async () => saving.reject(new ApiClientError('INTERNAL', 500, 'broken')));
    await waitFor(() => expect(pageAlerts().length).toBeGreaterThan(0));
    expect(screen.queryByText('Open the exam')).toBeNull();
  });
});

describe('the header', () => {
  it('tells its height to what starts below it, until the page is left', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly tell: () => void) {}
        observe() {
          this.tell();
        }
        disconnect() {}
      },
    );
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(73);
    await openExam();
    const page = document.documentElement.style;
    expect(page.getPropertyValue('--sticky-header')).toBe('73px');
    expect(page.scrollPaddingTop).toBe('var(--sticky-header)');
    cleanup();
    expect(page.getPropertyValue('--sticky-header')).toBe('');
    expect(page.scrollPaddingTop).toBe('');
    height.mockRestore();
  });

  it('publishes only after the dialog is confirmed, and shows a failed publish', async () => {
    server = detail({ state: 'draft' });
    handlers['exams.publish'] = () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    };
    await openExam();
    press('exams.publish');
    const dialog = await screen.findByRole('dialog');
    expect(calls('exams.publish')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls('exams.publish')).toHaveLength(0);

    press('exams.publish');
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'exams.publish' }),
    );
    await waitFor(() => expect(calls('exams.publish')).toHaveLength(1));
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
  });

  it('keeps Students and Review but no Save draft on a closed exam, and no join code on a draft', async () => {
    server = detail({ state: 'closed' });
    await openExam();
    expect(screen.getByRole('button', { name: 'accounts.members.open' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'review.open' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'exams.saveDraft' })).toBeNull();
    expect(screen.getByText('TEST-CODE')).toBeTruthy();
    cleanup();

    server = detail({ state: 'draft' });
    await openExam();
    expect(screen.queryByText('TEST-CODE')).toBeNull();
    expect(screen.queryByRole('button', { name: 'accounts.members.open' })).toBeNull();
  });
});

describe('the task list', () => {
  const twoTasks = () => {
    server = detail();
    const [first] = server.draft.tasks;
    server.draft.tasks.push({
      ...first!,
      id: '00000000-0000-4000-8000-000000000122',
      title: 'Second',
    });
  };
  const savedTitles = () => server.draft.tasks.map((task) => task.title);

  it('edits only the chosen task', async () => {
    twoTasks();
    await openExam();
    fireEvent.click(screen.getByRole('button', { name: /exams\.task 2/ }));
    typeTask('Second, changed');
    press('exams.saveDraft');
    await waitFor(() => expect(savedTitles()).toEqual(['Old title', 'Second, changed']));
  });

  it('locks the language of a published task, and not of one added later', async () => {
    twoTasks();
    server.finalVersionTasks = [
      { id: server.draft.tasks[0]!.id, title: 'Old title', criteria: [] },
    ];
    await openExam();
    const picker = () => screen.getByRole('group', { name: 'exams.fields.language' });
    expect(picker()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: /exams\.task 2/ }));
    expect(picker()).toHaveProperty('disabled', false);
  });

  it('removes only the chosen task, and opens the one that is left', async () => {
    twoTasks();
    await openExam();
    press('exams.removeTask: Old title');
    expect(screen.getByLabelText<HTMLInputElement>(taskTitle).value).toBe('Second');
    press('exams.saveDraft');
    await waitFor(() => expect(savedTitles()).toEqual(['Second']));
  });
});

describe('Close now', () => {
  it('sends the server time and says the exam is closing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T10:30:00.000Z');
    statusMock.serverOffsetMs = 5_000;
    await openExam();
    show('exams.settings');
    press('exams.closeNow');
    await screen.findByText('exams.closingNow');
    expect(calls('exams.updateSettings')[0]![1]).toMatchObject({
      body: { closesAt: '2026-12-01T10:30:05.000Z' },
    });
    expect(screen.queryByText('exams.settingsSaveSuccess')).toBeNull();
  });

  it('says so only while it is true: not after a later closing time, and not once closed', async () => {
    const { client } = await openExam();
    show('exams.settings');
    press('exams.closeNow');
    await screen.findByText('exams.closingNow');
    typeSetting('closesAt', '2027-12-05T10:00');
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(2));
    expect(screen.queryByText('exams.closingNow')).toBeNull();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'exams.closeNow' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    press('exams.closeNow');
    await screen.findByText('exams.closingNow');
    server = detail({ state: 'closed' });
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await screen.findByText('exams.closedNotice');
    expect(screen.queryByText('exams.closingNow')).toBeNull();
  });

  it('replaces the message of the save before it', async () => {
    handlers['exams.updateSettings'] = () => (server = detail({ title: 'New exam' })).exam;
    await openExam();
    show('exams.settings');
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await screen.findByText('exams.settingsSaveSuccess');
    press('exams.closeNow');
    await screen.findByText('exams.closingNow');
    expect(screen.queryByText('exams.settingsSaveSuccess')).toBeNull();
  });

  it('says only that it is saved on a draft, which no student can be in', async () => {
    server = detail({ state: 'draft', opensAt: '2026-12-01T10:00:00.000Z' });
    await openExam();
    show('exams.settings');
    press('exams.closeNow');
    expect(await screen.findByText('exams.settingsSaveSuccess')).toBeTruthy();
    expect(screen.queryByText('exams.closingNow')).toBeNull();
  });

  it('keeps the closing time when it fails, so the next save does not close the exam', async () => {
    await openExam();
    show('exams.settings');
    const before = setting('closesAt');
    handlers['exams.updateSettings'] = fail;
    press('exams.closeNow');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    expect(setting('closesAt')).toBe(before);

    handlers['exams.updateSettings'] = () => server.exam;
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(2));
    expect(calls('exams.updateSettings')[1]![1]).toMatchObject({ body: { title: 'New exam' } });
    expect(calls('exams.updateSettings')[1]![1].body).not.toHaveProperty('closesAt');
  });

  it('shows the time the server stored, but not over one typed while it ran', async () => {
    const closing = Promise.withResolvers<void>();
    handlers['exams.updateSettings'] = async () => {
      await closing.promise;
      server = detail({ closesAt: '2026-12-10T10:00:00.000Z' });
      return server.exam;
    };
    await openExam();
    show('exams.settings');
    press('exams.closeNow');
    typeSetting('closesAt', '2027-12-05T10:00');
    await act(async () => closing.resolve());
    await screen.findByText('exams.closingNow');
    expect(setting('closesAt')).toBe('2027-12-05T10:00');

    press('exams.closeNow');
    await waitFor(() => expect(setting('closesAt')).toBe('2026-12-10T11:00'));
  });

  it('keeps the old closing time typed back while it ran', async () => {
    const closing = Promise.withResolvers<void>();
    handlers['exams.updateSettings'] = async () => {
      await closing.promise;
      return (server = detail({ closesAt: '2026-12-10T10:00:00.000Z' })).exam;
    };
    await openExam();
    show('exams.settings');
    const before = setting('closesAt');
    typeSetting('closesAt', '2027-12-05T10:00');
    press('exams.closeNow');
    typeSetting('closesAt', before);
    await act(async () => closing.resolve());
    await screen.findByText('exams.closingNow');
    expect(setting('closesAt')).toBe(before);
  });

  it('is off, with the reason, while the status request fails', async () => {
    statusMock.status = null;
    statusMock.error = new ApiClientError('INTERNAL', 500, 'broken');
    await openExam();
    expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['errors.INTERNAL']);
    cleanup();
    statusMock.status = {}; // a later failed poll keeps the last good answer
    await openExam();
    expect(pageAlerts()).toHaveLength(0);
  });

  it("asks for the status only once the page is known to be the professor's", async () => {
    await openExam();
    expect(statusEnabled.mock.calls[0]).toEqual([false]);
    expect(statusEnabled.mock.lastCall).toEqual([true]);
  });

  it('is off until the first status answer', async () => {
    statusMock.status = null;
    await openExam();
    show('exams.settings');
    expect(screen.getByRole('button', { name: 'exams.closeNow' })).toHaveProperty('disabled', true);
  });

  it.each([
    ['a draft that opens later', '2999-01-01T10:00:00.000Z', false],
    ['a draft that has opened', '2026-12-01T10:00:00.000Z', true],
  ])('on %s', async (_, opensAt, shown) => {
    server = detail({ state: 'draft', opensAt, closesAt: '3000-01-01T10:00:00.000Z' });
    await openExam();
    show('exams.settings');
    expect(screen.queryByRole('button', { name: 'exams.closeNow' }) !== null).toBe(shown);
  });
});

describe('a reload of the exam', () => {
  const closedOnServer = () => {
    server = detail({ state: 'closed' });
    throw new ApiClientError('EXAM_CLOSED', 409, 'closed');
  };
  it.each<[string, () => void]>([
    [
      'after Save settings',
      () => {
        typeSetting('title', 'New exam');
        press('exams.saveSettings');
      },
    ],
    [
      'after Close now',
      () => {
        show('exams.settings');
        press('exams.closeNow');
      },
    ],
    [
      'after a settings save that finds it closed',
      () => {
        handlers['exams.updateSettings'] = closedOnServer;
        typeSetting('title', 'New exam');
        press('exams.saveSettings');
      },
    ],
    [
      'after a draft save that finds it closed',
      () => {
        handlers['exams.saveDraft'] = closedOnServer;
        typeTask('New title');
        press('exams.saveDraft');
      },
    ],
    [
      'after the status poll says it closed',
      () => {
        server = detail({ state: 'closed' });
        statusMock.status = { state: 'closed' };
        typeTask('New title');
      },
    ],
  ])('%s leaves other exams alone', async (_, act) => {
    const { client } = await openExam();
    client.setQueryData(['exam', 'another'], {});
    act();
    await waitFor(() => expect(calls('exams.get')).toHaveLength(2));
    expect(client.getQueryState(['exam', 'another'])?.isInvalidated).toBe(false);
  });

  it('after a draft save does not start other failed requests again', async () => {
    const { client } = await openExam();
    const another = vi.fn().mockRejectedValue(new Error('broken'));
    await client.prefetchQuery({ queryKey: ['exam', 'another'], queryFn: another });
    typeTask('New title');
    press('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');
    expect(another).toHaveBeenCalledOnce();
  });

  it('is not needed when a settings save fails for another reason', async () => {
    await openExam();
    handlers['exams.updateSettings'] = fail;
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await screen.findByText('errors.INTERNAL');
    expect(calls('exams.get')).toHaveLength(1);
  });
});

describe('the draft', () => {
  const savedTitles = () =>
    calls('exams.saveDraft').map(
      ([, args]) => (args as { body: ExamForProfessor['draft'] }).body.tasks[0]?.title,
    );

  it('is saved once, 2 seconds after the last of several changes', async () => {
    await openExam();
    vi.useFakeTimers();
    typeTask('First');
    await act(() => vi.advanceTimersByTimeAsync(1500));
    typeTask('Second');
    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(savedTitles()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(savedTitles()).toEqual(['Second']);
  });

  it('is never saved into another exam that is still loading', async () => {
    server = detail({ state: 'closed' }); // a closed exam is left without saving its draft
    const { router } = await openExam();
    typeTask('Typed after closing');
    handlers['exams.get'] = () => new Promise(() => undefined);
    vi.useFakeTimers();
    const anotherId = '00000000-0000-4000-8000-000000000999';
    await act(() => router.navigate(`/exams/${anotherId}`));
    expect(calls('exams.get').at(-1)![1]).toEqual({ params: { examId: anotherId } });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(savedTitles()).toEqual([]);
  });

  it('saved after a failed reload is what the next visit shows', async () => {
    const { client } = await openExam();
    handlers['exams.get'] = fail;
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(client.getQueryState(['exam', examId])?.status).toBe('error'));
    handlers['exams.get'] = () => new Promise(() => undefined); // the new reload never answers
    typeTask('New title');
    press('exams.saveDraft');
    await waitFor(() =>
      expect(client.getQueryData(['exam', examId])).toHaveProperty(
        'draft.tasks.0.title',
        'New title',
      ),
    );
  });
});

describe('a draft that is also open somewhere else', () => {
  const conflict = () => {
    throw new ApiClientError('CONFLICT', 409, 'older draft');
  };
  const sentRevs = () =>
    calls('exams.saveDraft').map(([, args]) => (args as { query: { rev: number } }).query.rev);
  const stored = (title: string, draftRev: number): ExamForProfessor => ({
    ...server,
    draftRev,
    draft: { ...server.draft, tasks: [{ ...server.draft.tasks[0]!, title }] },
  });
  const taskField = () => screen.getByLabelText<HTMLInputElement>('exams.fields.taskTitle');
  const closingAsks = () => {
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    return beforeUnload.defaultPrevented;
  };

  it('sends the revision it started from, then the one of its last save', async () => {
    server = { ...detail(), draftRev: 4 };
    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 5 });
    await openExam();
    typeTask('First');
    press('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');
    typeTask('Second');
    press('exams.saveDraft');
    await waitFor(() => expect(sentRevs()).toEqual([4, 5]));
  });

  it('says so and keeps what was typed when someone else saved a newer one', async () => {
    await openExam();
    server = stored('Their title', 1);
    handlers['exams.saveDraft'] = conflict;
    typeTask('My title');
    press('exams.saveDraft');
    await waitFor(() =>
      expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['exams.draftConflict']),
    );
    expect(taskField().value).toBe('My title');
  });

  it('takes over a newer draft while nothing was changed here', async () => {
    const { client } = await openExam();
    server = stored('Their title', 1);
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(taskField().value).toBe('Their title'));
  });

  it('keeps the open task when it takes a newer draft over', async () => {
    const [first] = server.draft.tasks;
    const second = { ...first!, id: crypto.randomUUID(), title: 'Second task' };
    server = { ...server, draft: { ...server.draft, tasks: [first!, second] } };
    const { client } = await openExam();
    fireEvent.click(screen.getByRole('button', { name: /^exams\.task 2/ }));
    expect(taskField().value).toBe('Second task');
    const theirs = { ...second, title: 'Their second task' };
    server = { ...server, draftRev: 1, draft: { ...server.draft, tasks: [first!, theirs] } };
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(taskField().value).toBe('Their second task'));
  });

  it('is not published when the page shows an older one: it shows the newer one and says so', async () => {
    const publish = async () => {
      press('exams.publish');
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'exams.publish' }),
      );
    };
    server = detail({ state: 'draft' });
    await openExam();
    server = stored('Their title', 1);
    handlers['exams.saveDraft'] = () =>
      sentRevs().at(-1) === 1 ? { savedAt: '', rev: 2 } : conflict();
    await publish();
    await waitFor(() =>
      expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['exams.draftTakenOver']),
    );
    expect(taskField().value).toBe('Their title');
    expect(calls('exams.publish')).toHaveLength(0);

    await publish();
    await waitFor(() => expect(calls('exams.publish')).toHaveLength(1));
    expect(sentRevs()).toEqual([0, 1]);
    expect(pageAlerts()).toEqual([]);
  });

  it('is not saved by itself after a conflict, until the page has the newer one', async () => {
    const { client } = await openExam();
    server = stored('Their title', 1);
    handlers['exams.saveDraft'] = conflict;
    typeTask('My title');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    vi.useFakeTimers();
    typeTask('My second title');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(sentRevs()).toEqual([0]);

    typeTask('Old title'); // as it was when the page opened, so there is nothing left to lose
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(taskField().value).toBe('Their title');
    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 2 });
    typeTask('My title on top');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(sentRevs()).toEqual([0, 1]);
    expect(pageAlerts()).toEqual([]);
  });

  it.each([
    ['the next one', 0],
    ['another one that never arrived', 1],
  ])(
    'goes on with %s after a save that arrived although its answer was lost',
    async (_, offline) => {
      await openExam();
      handlers['exams.saveDraft'] = ({ body }) => {
        server = { ...server, draftRev: 1, draft: body as ExamForProfessor['draft'] };
        throw new NetworkError('lost');
      };
      typeTask('First');
      press('exams.saveDraft');
      await waitFor(() => expect(pageAlerts()).toHaveLength(1));
      if (offline) {
        handlers['exams.saveDraft'] = () => {
          throw new NetworkError('offline');
        };
        typeTask('Never arrives');
        press('exams.saveDraft');
        await waitFor(() => expect(sentRevs()).toHaveLength(2));
        await waitFor(() => expect(pageAlerts()).toHaveLength(1));
      }
      handlers['exams.saveDraft'] = () =>
        sentRevs().at(-1) === 1 ? { savedAt: '', rev: 2 } : conflict();
      typeTask('Second');
      press('exams.saveDraft');
      await waitFor(() => expect(sentRevs()).toEqual([0, ...(offline ? [0] : []), 0, 1]));
      await waitFor(() => expect(pageAlerts()).toEqual([]));
    },
  );

  it("doesn't replace someone else's draft after a save that never arrived", async () => {
    await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new NetworkError('offline');
    };
    typeTask('Never arrives');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    server = stored('Their title', 1);
    handlers['exams.saveDraft'] = () =>
      sentRevs().at(-1) === 1 ? { savedAt: '', rev: 2 } : conflict();
    typeTask('My title');
    press('exams.saveDraft');
    await waitFor(() =>
      expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['exams.draftConflict']),
    );
    expect(sentRevs()).toEqual([0, 0]);
    expect(taskField().value).toBe('My title');
  });

  it('keeps a change that was undone after a save whose answer was lost', async () => {
    const { client } = await openExam();
    handlers['exams.saveDraft'] = ({ body }) => {
      server = { ...server, draftRev: 1, draft: body as ExamForProfessor['draft'] };
      throw new NetworkError('lost');
    };
    typeTask('Sent, then undone');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    typeTask('Old title');
    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 2 });
    vi.useFakeTimers();
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await act(() => vi.advanceTimersByTimeAsync(1)); // the page takes the answer over
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(taskField().value).toBe('Old title');
    expect(sentRevs()).toEqual([0, 1]);
    expect(calls('exams.saveDraft').at(-1)![1]).toHaveProperty('body.tasks.0.title', 'Old title');
  });

  it('saves a change that was undone after a save whose answer was lost, and only then', async () => {
    await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new NetworkError('lost');
    };
    vi.useFakeTimers();
    typeTask('Sent, then undone');
    await act(() => vi.advanceTimersByTimeAsync(2001));
    expect(pageAlerts()).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(sentRevs()).toEqual([0]); // not again by itself

    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 1 });
    typeTask('Old title');
    expect(pageAlerts()).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(2001));
    expect(calls('exams.saveDraft').at(-1)![1]).toHaveProperty('body.tasks.0.title', 'Old title');
    expect(pageAlerts()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(sentRevs()).toEqual([0, 0]);
    expect(closingAsks()).toBe(false);
  });

  it('still knows a save without an answer after the server refused the next one', async () => {
    await openExam();
    handlers['exams.saveDraft'] = ({ body }) => {
      server = { ...server, draftRev: 1, draft: body as ExamForProfessor['draft'] };
      throw new NetworkError('lost');
    };
    typeTask('Arrived');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('BAD_REQUEST', 400, 'refused'); // and the page loads the exam again
    };
    typeTask('Refused');
    press('exams.saveDraft');
    await waitFor(() => expect(calls('exams.get')).toHaveLength(2));
    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 2 });
    typeTask('Old title');
    press('exams.saveDraft');
    await waitFor(() => expect(sentRevs()).toEqual([0, 0, 1]));
    expect(taskField().value).toBe('Old title');
    expect(calls('exams.saveDraft').at(-1)![1]).toHaveProperty('body.tasks.0.title', 'Old title');
  });

  it.each([
    ['never arrived', false],
    ['arrived', true],
  ])('knows what is stored once the exam closes after a save that %s', async (_, arrived) => {
    const { client } = await openExam();
    handlers['exams.saveDraft'] = ({ body }) => {
      if (arrived) server = { ...server, draftRev: 1, draft: body as ExamForProfessor['draft'] };
      throw new NetworkError('lost');
    };
    typeTask('Sent, then undone');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    typeTask('Old title');
    expect(closingAsks()).toBe(true);
    server = { ...server, exam: { ...server.exam, state: 'closed' } };
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(pageAlerts()).toEqual([]));
    expect(closingAsks()).toBe(arrived); // then the server keeps the change that was undone here
  });

  it('goes on after the closing save when the browser brings the page back', async () => {
    await openExam();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        server = { ...server, draftRev: 1, draft: JSON.parse(init.body as string) };
        return Promise.resolve(new Response(null, { status: 200 }));
      }),
    );
    typeTask('Typed before leaving');
    window.dispatchEvent(new Event('pagehide'));
    handlers['exams.saveDraft'] = () =>
      sentRevs().at(-1) === 1 ? { savedAt: '', rev: 2 } : conflict();
    typeTask('Typed after coming back');
    press('exams.saveDraft');
    await waitFor(() => expect(sentRevs()).toEqual([0, 1]));
    await screen.findByText('exams.saveSuccess');
    expect(pageAlerts()).toEqual([]);
  });

  it('keeps a change undone after coming back, although the closing save has arrived', async () => {
    const { client } = await openExam();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        server = { ...server, draftRev: 1, draft: JSON.parse(init.body as string) };
        return Promise.resolve(new Response(null, { status: 200 }));
      }),
    );
    typeTask('Typed before leaving');
    window.dispatchEvent(new Event('pagehide')); // without beforeunload, as on a phone
    typeTask('Old title');
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(closingAsks()).toBe(true)); // it differs from the stored one again
    expect(taskField().value).toBe('Old title');
    await waitFor(() => expect(sentRevs()).toEqual([1]));
  });

  it.each(['the running save', 'the closing save'])(
    'goes on after coming back when %s arrived first',
    async (first) => {
      await openExam();
      // the rule of the server (api.md #14), for saves of this page only
      const store = (rev: number, draft: unknown, closing = false) => {
        if (rev !== server.draftRev && !(closing && server.draftRev === rev + 1)) return conflict();
        server = {
          ...server,
          draftRev: server.draftRev + 1,
          draft: draft as ExamForProfessor['draft'],
        };
        return { savedAt: '', rev: server.draftRev };
      };
      const answer = Promise.withResolvers<void>();
      handlers['exams.saveDraft'] = async (args) => {
        const { query, body } = args as { query: { rev: number }; body: unknown };
        const { rev } = query;
        if (first === 'the running save') {
          const saved = store(rev, body);
          await answer.promise;
          return saved;
        }
        await answer.promise;
        return store(rev, body);
      };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: RequestInit) => {
          store(0, JSON.parse(init.body as string), true);
          return new Response(null, { status: 200 });
        }),
      );
      typeTask('Typed before leaving');
      closingAsks();
      await waitFor(() => expect(sentRevs()).toEqual([0]));
      window.dispatchEvent(new Event('pagehide'));
      answer.resolve();
      await screen.findByText('exams.saveSuccess');
      typeTask('Typed after coming back');
      press('exams.saveDraft');
      await waitFor(() => expect(server.draft.tasks[0]!.title).toBe('Typed after coming back'));
      await screen.findByText('exams.saveSuccess');
      expect(pageAlerts()).toEqual([]);
    },
  );

  it('sends a change undone while a save ran that got no answer either', async () => {
    await openExam();
    vi.useFakeTimers();
    const answer = Promise.withResolvers<never>();
    handlers['exams.saveDraft'] = () => answer.promise;
    typeTask('Sent, then undone');
    await act(() => vi.advanceTimersByTimeAsync(2001));
    typeTask('Old title');
    answer.reject(new NetworkError('lost'));
    await act(() => vi.advanceTimersByTimeAsync(1));
    handlers['exams.saveDraft'] = () => ({ savedAt: '', rev: 1 });
    await act(() => vi.advanceTimersByTimeAsync(2001));
    expect(sentRevs()).toEqual([0, 0]);
    expect(calls('exams.saveDraft').at(-1)![1]).toHaveProperty('body.tasks.0.title', 'Old title');
    expect(pageAlerts()).toEqual([]);
  });

  it('does not take the old draft for the stored one when the reload of a closed exam fails', async () => {
    const { client } = await openExam();
    handlers['exams.saveDraft'] = ({ body }) => {
      server = { ...server, draftRev: 1, draft: body as ExamForProfessor['draft'] };
      throw new NetworkError('lost');
    };
    typeTask('Sent, then undone');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    typeTask('Old title');
    const load = handlers['exams.get'];
    handlers['exams.get'] = () => {
      throw new NetworkError('offline');
    };
    handlers['exams.updateSettings'] = () =>
      (server = { ...server, exam: { ...server.exam, title: 'New exam', state: 'closed' } }).exam;
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await waitFor(() => expect(client.getQueryState(['exam', examId])?.status).toBe('error'));
    expect(closingAsks()).toBe(true);
    handlers['exams.get'] = load!;
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    show('exams.tasks');
    await waitFor(() => expect(pageAlerts()).toEqual([]));
    expect(taskField().value).toBe('Old title'); // the page still knows the stored one is its own
  });

  it('shows why Publish stopped when the server refuses an unchanged draft', async () => {
    server = detail({ state: 'draft' });
    await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('UNAUTHENTICATED', 401, 'signed out');
    };
    press('exams.publish');
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'exams.publish' }),
    );
    await waitFor(() =>
      expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['errors.UNAUTHENTICATED']),
    );
    expect(calls('exams.publish')).toHaveLength(0);
  });

  it("takes someone else's newer draft over after such a change was undone", async () => {
    const { client } = await openExam();
    handlers['exams.saveDraft'] = () => {
      throw new NetworkError('offline');
    };
    typeTask('Never arrives');
    press('exams.saveDraft');
    await waitFor(() => expect(pageAlerts()).toHaveLength(1));
    typeTask('Old title');
    server = stored('Their title', 1);
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(taskField().value).toBe('Their title'));
    expect(pageAlerts()).toEqual([]);
    expect(sentRevs()).toEqual([0]);
    expect(closingAsks()).toBe(false); // nothing is left to save
  });

  it('says only that the page is behind when a second newer one follows the first', async () => {
    server = detail({ state: 'draft' });
    await openExam();
    server = stored('Their title', 1);
    handlers['exams.saveDraft'] = conflict;
    press('exams.publish');
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'exams.publish' }),
    );
    await screen.findByText('exams.draftTakenOver');
    typeTask('My title');
    press('exams.saveDraft');
    await waitFor(() =>
      expect(pageAlerts().map((alert) => alert.textContent)).toEqual(['exams.draftConflict']),
    );
  });
});

describe('the overview of a published exam', () => {
  it('is the first thing shown, with the join code and no draft buttons', async () => {
    await openExam(undefined, { onTasks: false });
    expect(screen.getByText(server.joinCode)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'exams.saveDraft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'exams.preview' })).toBeNull();
  });

  it('saves only the closing time, and keeps another unsaved setting unsaved', async () => {
    handlers['exams.updateSettings'] = () => server.exam;
    await openExam();
    typeSetting('title', 'Not saved yet');
    show('exams.overview.tab');
    fireEvent.change(screen.getByLabelText('exams.fields.closesAt'), {
      target: { value: '2027-12-05T10:00' },
    });
    press('exams.overview.saveClosing');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(1));
    expect(calls('exams.updateSettings')[0]![1]).toMatchObject({
      body: { closesAt: '2027-12-05T09:00:00.000Z' },
    });
    expect(calls('exams.updateSettings')[0]![1]).not.toHaveProperty('body.title');
  });

  it('checks the closing time against the stored opening time, not an unsaved one', async () => {
    server = detail({
      state: 'scheduled',
      opensAt: '2027-12-01T09:00:00.000Z',
      closesAt: '2027-12-02T09:00:00.000Z',
    });
    await openExam();
    typeSetting('opensAt', '2027-12-10T10:00');
    show('exams.overview.tab');
    fireEvent.change(screen.getByLabelText('exams.fields.closesAt'), {
      target: { value: '2027-12-05T10:00' },
    });
    expect(screen.getByRole('button', { name: 'exams.overview.saveClosing' })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.queryByText('exams.validation.closingAfterOpening')).toBeNull();
  });

  it.each([
    ['copies the join code', () => Promise.resolve(), 'exams.overview.copied'],
    [
      'says when the code can not be copied',
      () => Promise.reject(new Error('no')),
      'exams.overview.copyFailed',
    ],
  ])('%s', async (_, writeText, message) => {
    const write = vi.fn(writeText);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } });
    await openExam();
    show('exams.overview.tab');
    press('exams.overview.copyCode');
    expect(await screen.findByText(message)).toBeTruthy();
    expect(write).toHaveBeenCalledWith(server.joinCode);
  });
});

describe('the settings form', () => {
  it.each<[string, () => void, object]>([
    [
      'opening time',
      () => typeSetting('opensAt', '2027-12-01T12:00'),
      { opensAt: '2027-12-01T11:00:00.000Z' },
    ],
    [
      'scale',
      () => typeSetting('scale', 'points'),
      { settings: { ...DEFAULT_SETTINGS, scale: 'points' } },
    ],
    [
      'autocomplete',
      () => {
        show('exams.settings');
        fireEvent.click(screen.getByRole('checkbox', { name: 'exams.autocomplete' }));
      },
      { settings: { ...DEFAULT_SETTINGS, autocomplete: false } },
    ],
    [
      'threshold',
      () => {
        show('exams.settings');
        fireEvent.change(screen.getAllByRole('spinbutton')[0]!, { target: { value: '55' } });
      },
      { settings: { ...DEFAULT_SETTINGS, thresholds: { ...DEFAULT_SETTINGS.thresholds, 6: 55 } } },
    ],
  ])('sends a changed %s, and nothing that did not change', async (_, change, body) => {
    server = detail({ state: 'scheduled', opensAt: '2027-12-01T10:00:00.000Z' });
    await openExam();
    change();
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(1));
    expect(calls('exams.updateSettings')[0]![1]).toEqual({ params: { examId }, body });
  });

  it.each([
    ['opensAt', 'draft', '2027-12-01T12:00'],
    ['opensAt', 'scheduled', '2027-12-01T12:00'],
    ['scale', 'closed', 'points'],
  ] as const)('keeps a typed %s when a %s exam changes elsewhere', async (field, state, typed) => {
    const opensAt = '2027-12-01T10:00:00.000Z';
    server = detail({ state, opensAt });
    const { client } = await openExam();
    typeSetting(field, typed);
    server = detail({ state, opensAt, title: 'Renamed' });
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await screen.findByRole('heading', { name: 'Renamed' });
    expect(setting('title')).toBe('Renamed');
    expect(setting(field)).toBe(typed);
  });

  it('saves a practice exam a second time when the reload after the first failed', async () => {
    server = detail({ practice: true, closesAt: null });
    const { client } = await openExam();
    handlers['exams.get'] = fail;
    typeSetting('title', 'First');
    press('exams.saveSettings');
    await waitFor(() => expect(client.getQueryState(['exam', examId])?.status).toBe('error'));
    typeSetting('title', 'Second');
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(2));
    expect(calls('exams.updateSettings')[1]![1]).toEqual({
      params: { examId },
      body: { title: 'Second' },
    });
  });

  it('takes the closing time another tab set, and the note is cleared after a new version', async () => {
    const { client } = await openExam();
    show('exams.settings');
    const closesAt = () => screen.getByLabelText<HTMLInputElement>('exams.fields.closesAt').value;
    expect(closesAt()).toBe('2027-12-02T11:00');
    server = detail({ closesAt: '2027-12-03T10:00:00.000Z' });
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    await waitFor(() => expect(closesAt()).toBe('2027-12-03T11:00'));
    expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
      'disabled',
      true,
    );

    show('exams.overview.tab');
    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Fix' } });
    press('exams.newVersion');
    await waitFor(() => expect(calls('exams.newVersion')).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('exams.versionNote').value).toBe(''),
    );
  });

  it('keeps a field changed back while its save ran', async () => {
    await openExam();
    const saving = Promise.withResolvers<void>();
    handlers['exams.updateSettings'] = async ({ body }) => {
      await saving.promise;
      server = detail(body as { title: string });
      return server.exam;
    };
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(1));
    typeSetting('title', 'Exam');
    await act(async () => saving.resolve());
    await waitFor(() => expect(calls('exams.get')).toHaveLength(2));
    expect(setting('title')).toBe('Exam');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
  });

  it('keeps a closing time typed while the save ran', async () => {
    const saving = Promise.withResolvers<void>();
    handlers['exams.updateSettings'] = async () => {
      await saving.promise;
      return (server = detail({ title: 'New exam' })).exam;
    };
    await openExam();
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    typeSetting('closesAt', '2027-12-05T10:00');
    saving.resolve();
    await screen.findByRole('heading', { name: 'New exam' });
    expect(setting('closesAt')).toBe('2027-12-05T10:00');
  });

  it('runs one save at a time, because leaving waits for one', async () => {
    await openExam();
    const saving = Promise.withResolvers<ExamForProfessor['exam']>();
    handlers['exams.updateSettings'] = () => saving.promise;
    const off = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name }).disabled;
    typeSetting('title', 'New exam');
    press('exams.saveSettings');
    await waitFor(() => expect(off('exams.closeNow')).toBe(true));
    await act(async () => saving.reject(new ApiClientError('INTERNAL', 500, 'broken')));
    await waitFor(() => expect(off('exams.closeNow')).toBe(false));

    handlers['exams.updateSettings'] = () => new Promise(() => undefined);
    press('exams.closeNow');
    await waitFor(() => expect(off('exams.saveSettings')).toBe(true));
  });

  it('drops an unsaved time the server refuses once the exam has opened or closed', async () => {
    server = detail({ state: 'scheduled', opensAt: '2027-12-01T10:00:00.000Z' });
    const { client } = await openExam();
    typeSetting('opensAt', '2027-12-01T12:00');
    typeSetting('closesAt', '2027-12-05T10:00');
    const reload = async (state: 'open' | 'closed') => {
      server = detail({ state, opensAt: '2027-12-01T10:00:00.000Z' });
      await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    };
    const save = () =>
      screen.getByRole<HTMLButtonElement>('button', { name: 'exams.saveSettings' });
    await reload('open');
    await waitFor(() => expect(screen.queryByLabelText('exams.fields.opensAt')).toBeNull());
    expect(setting('closesAt')).toBe('2027-12-05T10:00');
    press('exams.saveSettings');
    await waitFor(() => expect(calls('exams.updateSettings')).toHaveLength(1));
    expect(calls('exams.updateSettings')[0]![1]).toEqual({
      params: { examId },
      body: { closesAt: '2027-12-05T09:00:00.000Z' },
    });
    await waitFor(() => expect(setting('closesAt')).toBe('2027-12-02T11:00'));

    typeSetting('closesAt', '2027-12-06T10:00');
    await reload('closed');
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it('keeps a version note typed while the last new version ran', async () => {
    await openExam();
    const versioning = Promise.withResolvers<void>();
    handlers['exams.newVersion'] = async () => {
      await versioning.promise;
      return server.exam;
    };
    show('exams.overview.tab');
    const note = () => screen.getByLabelText<HTMLInputElement>('exams.versionNote');
    fireEvent.change(note(), { target: { value: 'Fix' } });
    press('exams.newVersion');
    await waitFor(() => expect(calls('exams.newVersion')).toHaveLength(1));
    expect(calls('exams.newVersion')[0]![1]).toMatchObject({ body: { note: 'Fix' } });
    fireEvent.change(note(), { target: { value: 'Second fix' } });
    await act(async () => versioning.resolve());
    await waitFor(() => expect(calls('exams.get')).toHaveLength(2));
    expect(note().value).toBe('Second fix');
  });

  it('compares the closing time with the server clock, not the browser clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T10:30:00.000Z');
    statusMock.serverOffsetMs = 3_600_000; // the server is an hour ahead
    server = detail({ state: 'open', opensAt: '2026-12-01T11:00:00.000Z' });
    await openExam();
    // 11:45 in Ljubljana is 10:45 UTC. It is past for the server (11:30 UTC), which stores it as
    // now, after the opening at 11:00 UTC. For this browser (10:30 UTC) it is before the opening.
    typeSetting('closesAt', '2026-12-01T11:45');
    expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
      'disabled',
      false,
    );
  });
});

describe('the code of the module', () => {
  it('uses no raw colours', () => {
    const colours = /-(red|orange|amber|yellow|green|emerald|blue|sky|gray|slate|zinc)-\d{2,3}|\[#/;
    const files = Object.entries(
      import.meta.glob<string>(['./*.tsx', '!./*.test.tsx'], {
        query: '?raw',
        import: 'default',
        eager: true,
      }),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const [name, source] of files) expect(source, name).not.toMatch(colours);
  });
});
