// @vitest-environment jsdom
// The behaviour of issue #127 on the exam editor: what closing, saving and leaving do.
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryRouter,
  createRoutesFromElements,
  Link,
  Route,
  RouterProvider,
} from 'react-router';
import { ApiClientError } from '@/lib/api';
import { ExamPage } from './ExamPage';

const { apiMock, signOutGuard, statusMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
  signOutGuard: { current: null as (() => Promise<boolean>) | null },
  statusMock: { status: {} as object | null, serverOffsetMs: 0 },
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
  useExamStatus: () => ({ ...statusMock, error: null, refresh: () => undefined }),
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
  finalVersionTasks: [],
  versions: [],
  adjustments: [],
});

/** What the API does by default; a test replaces a key to make it fail or wait. */
let handlers: Record<string, (args: { body?: unknown }) => unknown>;
const calls = (key: string) => apiMock.mock.calls.filter(([name]) => name === key);

beforeEach(() => {
  server = detail();
  statusMock.status = {};
  statusMock.serverOffsetMs = 0;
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
  await screen.findByLabelText(taskTitle);
  return { client, router };
}

const show = (tab: 'exams.tasks' | 'exams.settings') =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: tab }));
const typeTask = (value: string) => {
  show('exams.tasks');
  fireEvent.change(screen.getByLabelText(taskTitle), { target: { value } });
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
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
    handlers['exams.newVersion'] = () => {
      server = detail({ state: 'closed' });
      throw new ApiClientError('EXAM_CLOSED', 409, 'closed');
    };
    show('exams.settings');
    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Fix' } });
    press('exams.newVersion');
    expect(await screen.findByText('exams.closedNotice')).toBeTruthy();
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
    expect(screen.queryByText('Open the exam')).toBeNull();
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

  it('asks before signing out, saves the draft, and stays when the save fails', async () => {
    await openExam();
    typeTask('New title');
    confirm.mockReturnValueOnce(false);
    expect(await signOutGuard.current!()).toBe(false);
    expect(calls('exams.saveDraft')).toHaveLength(0);

    expect(await signOutGuard.current!()).toBe(true);
    expect(calls('exams.saveDraft')).toHaveLength(1);
    expect(server.draft.tasks[0]?.title).toBe('New title');

    typeTask('Newer title');
    handlers['exams.saveDraft'] = () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    };
    expect(await signOutGuard.current!()).toBe(false);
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

describe('the settings form', () => {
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

    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Fix' } });
    press('exams.newVersion');
    await waitFor(() => expect(calls('exams.newVersion')).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('exams.versionNote').value).toBe(''),
    );
  });

  it('compares the closing time with the server clock, not the browser clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T10:30:00.000Z');
    statusMock.serverOffsetMs = 3_600_000; // the server is an hour ahead
    server = detail({ state: 'open', opensAt: '2026-12-01T10:00:00.000Z' });
    await openExam();
    show('exams.settings');
    // 11:10 in Ljubljana is 10:10 UTC: past for the server (11:30 UTC), future for this browser (10:30)
    fireEvent.change(screen.getByLabelText('exams.fields.closesAt'), {
      target: { value: '2026-12-01T11:10' },
    });
    expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
      'disabled',
      false,
    );
    // a past time is stored as now: still after the opening at 10:00 UTC
    fireEvent.change(screen.getByLabelText('exams.fields.closesAt'), {
      target: { value: '2026-12-01T10:30' },
    });
    expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
      'disabled',
      false,
    );
  });
});

describe('the code of the module', () => {
  it('uses no raw colours', () => {
    const colours = /text-red-700|text-blue-700|(emerald|amber|red)-\d{2,3}/;
    const files = readdirSync(__dirname).filter(
      (name) => /\.tsx?$/.test(name) && !name.includes('.test.'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      expect(readFileSync(`${__dirname}/${name}`, 'utf8'), name).not.toMatch(colours);
    }
  });
});
