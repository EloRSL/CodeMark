// @vitest-environment jsdom
import {
  type ExamContent,
  DEFAULT_SETTINGS,
  type ExamForProfessor,
  type UpdateSettingsBody,
} from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { PAGE_ID } from './useDraftSaving';
import { ApiClientError, NetworkError } from '@/lib/api';

// Issue #110: edits lost or brought back when the professor leaves the exam editor.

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

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));

const examId = '00000000-0000-4000-8000-000000000110';
const taskTitle = 'exams.fields.taskTitle';
const examTitle = 'exams.fields.title';
let server: ExamForProfessor;
let savedDrafts: ExamForProfessor['draft'][];
const confirm = vi.fn<(question: string) => boolean>();

beforeEach(() => {
  server = {
    role: 'professor',
    exam: {
      id: examId,
      title: 'Old exam title',
      state: 'open',
      opensAt: '2026-12-01T10:00:00.000Z',
      closesAt: '2027-12-02T10:00:00.000Z',
      currentVersion: 1,
      role: 'professor',
      practice: false,
    },
    joinCode: 'TEST-CODE',
    settings: DEFAULT_SETTINGS,
    draft: {
      schemaVersion: 1,
      tasks: [
        {
          id: '00000000-0000-4000-8000-000000000111',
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
  };
  savedDrafts = [];
  apiMock.mockReset();
  apiMock.mockImplementation(
    async (key: string, args: { body: ExamForProfessor['draft'] & UpdateSettingsBody }) => {
      if (key === 'exams.get') return server;
      if (key === 'exams.updateSettings') {
        server = {
          ...server,
          exam: { ...server.exam, title: args.body.title ?? server.exam.title },
        };
        return server.exam;
      }
      if (key !== 'exams.saveDraft') throw new Error(`Unexpected ${key}`);
      savedDrafts.push(args.body);
      server = { ...server, draft: args.body };
      return { savedAt: '2026-12-01T09:00:00.000Z' };
    },
  );
  confirm.mockReset().mockReturnValue(true);
  vi.stubGlobal('confirm', confirm);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens the editor as if the professor came from the exam list, so the browser's Back goes there. */
async function openExam(client?: QueryClient) {
  const opened = renderExam(client);
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'exams.tasks' }));
  await screen.findByLabelText(taskTitle);
  return opened;
}

/** openExam, without waiting for the editor. */
function renderExam(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const router = createMemoryRouter(
    createRoutesFromElements(
      <>
        <Route path="/" element={<Link to={`/exams/${examId}`}>Open the exam</Link>} />
        <Route path="/exams/:examId" element={<ExamPage />}>
          <Route index element={<></>} />
          <Route path="preview" element={<p>The preview</p>} />
        </Route>
      </>,
    ),
    { initialEntries: ['/', `/exams/${examId}`], initialIndex: 1 },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}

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
const type = (label: string, value: string) => {
  showFieldOf(label);
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const click = (name: string) => {
  if (name === 'exams.saveSettings' || name === 'exams.closeNow') show('exams.settings');
  if (name === 'exams.back')
    return fireEvent.click(screen.getByRole('link', { name: 'common.back' }));
  fireEvent.click(screen.getByRole('button', { name }));
};
const valueOf = (label: string) => {
  showFieldOf(label);
  return screen.getByLabelText<HTMLInputElement>(label).value;
};
/** Long enough for the router to leave, if nothing stops it. */
const staysHere = async () => {
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByText('Open the exam')).toBeNull();
};
const saves = () => apiMock.mock.calls.filter(([key]) => key === 'exams.saveDraft');
/** Holds the next API call until the returned function is called; then the fake server answers it. */
function holdNextCall() {
  const hold = Promise.withResolvers<void>();
  const answer = apiMock.getMockImplementation()!;
  apiMock.mockImplementationOnce(async (...args: unknown[]) => {
    await hold.promise;
    return answer(...args);
  });
  return () => act(async () => hold.resolve());
}
const browserBack = (router: ReturnType<typeof createMemoryRouter>) =>
  act(() => router.navigate(-1));

describe("the browser's Back", () => {
  it('asks, then saves the edited task before it leaves', async () => {
    const { router } = await openExam();
    type(taskTitle, 'New title');
    confirm.mockReturnValueOnce(false);

    await browserBack(router);
    expect(confirm).toHaveBeenLastCalledWith('exams.unsavedChangesConfirm');
    expect(valueOf(taskTitle)).toBe('New title'); // the professor stayed
    expect(saves()).toHaveLength(0);

    const finishSave = holdNextCall();
    await browserBack(router);
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.[1]).toHaveProperty('body.tasks.0.title', 'New title');
    expect(screen.queryByText('Open the exam')).toBeNull(); // the save isn't done yet
    await finishSave();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });

  it('stays, with the error, when the save fails', async () => {
    const { router } = await openExam();
    type(taskTitle, 'New title');
    apiMock.mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'broken'));

    await browserBack(router);
    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(valueOf(taskTitle)).toBe('New title');
    expect(screen.queryByText('Open the exam')).toBeNull();
  });

  it('asks nothing without changes', async () => {
    const { router } = await openExam();
    await browserBack(router);
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('sends no draft when only the settings changed', async () => {
    const { router } = await openExam();
    type(examTitle, 'New exam title');
    await browserBack(router);
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).toHaveBeenCalledOnce();
    expect(saves()).toHaveLength(0);
  });

  it("asks before another exam's editor", async () => {
    const { router } = await openExam();
    type(taskTitle, 'New title');
    confirm.mockReturnValueOnce(false);

    await act(() => router.navigate('/exams/00000000-0000-4000-8000-000000000999'));
    expect(confirm).toHaveBeenCalledOnce();
    expect(valueOf(taskTitle)).toBe('New title');
  });

  it('asks nothing while another exam is still loading', async () => {
    const { router } = await openExam();
    const finishLoading = holdNextCall();
    await act(() => router.navigate('/exams/00000000-0000-4000-8000-000000000999'));
    expect(await screen.findByText('common.loading')).toBeTruthy();

    await browserBack(router);
    expect(await screen.findByLabelText(taskTitle)).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    await finishLoading();
  });
});

describe('leaving after someone else saved a newer draft', () => {
  const question = 'exams.unsavedChangesConflictConfirm';
  const asked = () => confirm.mock.calls.map(([text]) => text);
  /** Every draft save from now on is refused; the server's own draft stays. */
  function refuseSaves() {
    const answer = apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async (key: string, ...args: unknown[]) => {
      if (key === 'exams.saveDraft') throw new ApiClientError('CONFLICT', 409, 'older draft');
      return answer(key, ...args);
    });
  }

  it('asks whether to lose the changes, and once that is known asks only that', async () => {
    await openExam();
    refuseSaves();
    type(taskTitle, 'New title');
    confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
    click('exams.back');
    await waitFor(() => expect(asked()).toEqual(['exams.unsavedChangesConfirm', question]));
    await staysHere();
    expect(valueOf(taskTitle)).toBe('New title');

    click('exams.back');
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(asked()).toEqual(['exams.unsavedChangesConfirm', question, question]);
    expect(saves()).toHaveLength(1);
  });

  it('asks the same before signing out, and sends nothing when the tab closes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);
    await openExam();
    refuseSaves();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await screen.findByText('exams.draftConflict');

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true); // the browser still asks
    window.dispatchEvent(new Event('pagehide'));
    expect(await act(() => signOutGuard.current!())).toBe(true);
    expect(asked()).toEqual([question]);
    expect(saves()).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the page's Back while a save runs", () => {
  it('waits, then saves a change undone during that save', async () => {
    await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(taskTitle, 'Old title');

    click('exams.back');
    await staysHere(); // waits for the save
    await finishSave();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(server.draft.tasks[0]?.title).toBe('Old title');
    expect(confirm).not.toHaveBeenCalled(); // nothing was unsaved when Back was clicked
  });
});

describe('Back clicked again', () => {
  /** A draft save that fails when the test says so. */
  function failingSave() {
    const save = Promise.withResolvers<never>();
    apiMock.mockImplementationOnce(() => save.promise);
    return () => save.reject(new ApiClientError('INTERNAL', 500, 'broken'));
  }

  it('asks again right after a failed save, before the page has redrawn', async () => {
    await openExam();
    const fail = failingSave();
    type(taskTitle, 'New title');
    click('exams.back');
    await waitFor(() => expect(saves()).toHaveLength(1));

    await act(async () => {
      fail();
      await new Promise((resolve) => setTimeout(resolve)); // the page stays, and isn't drawn yet
      screen.getByRole('link', { name: 'common.back' }).click();
    });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(server.draft.tasks[0]?.title).toBe('New title');
  });

  it('asks and saves once while the first save still runs', async () => {
    await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.back');
    await waitFor(() => expect(saves()).toHaveLength(1));
    click('exams.back');
    await staysHere();
    await finishSave();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).toHaveBeenCalledOnce();
    expect(saves()).toHaveLength(1);
  });
});

describe('the preview', () => {
  /** Preview saves first; a title typed during that save is still unsaved on the preview. */
  async function openPreviewWithAChange() {
    const opened = await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.preview');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(taskTitle, 'Newer title');
    await finishSave();
    await screen.findByText('The preview');
    return opened;
  }

  it('opens and closes without a question', async () => {
    const { router } = await openPreviewWithAChange();
    await browserBack(router);
    expect(valueOf(taskTitle)).toBe('Newer title');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('shows the error when leaving from it fails to save', async () => {
    const { router } = await openPreviewWithAChange();
    apiMock.mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'broken'));

    await act(() => router.navigate(-2));
    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getByText('The preview')).toBeTruthy();
  });
});

describe('a page opened again', () => {
  it('waits for a draft save still running, and shows what it saved', async () => {
    const { client } = await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));

    cleanup(); // the page closes while the save runs, then opens again
    const reopened = openExam(client);
    expect(await screen.findByText('common.loading')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'common.back' })).toBeNull();
    await finishSave();
    await reopened;
    expect(valueOf(taskTitle)).toBe('New title');

    type('exams.fields.tips', 'A tip');
    click('exams.saveDraft');
    await waitFor(() => expect(savedDrafts).toHaveLength(2));
    expect(savedDrafts[1]?.tasks[0]).toMatchObject({ title: 'New title', tips: 'A tip' });
  });

  it('is left without a question while it still waits for that save', async () => {
    const { client } = await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));

    cleanup();
    const { router } = renderExam(client);
    expect(await screen.findByText('common.loading')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]); // the page itself, not a list on it
    await browserBack(router);
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    await finishSave();
  });

  it('waits for Close now', async () => {
    const { client } = await openExam();
    const finish = holdNextCall();
    click('exams.closeNow');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));

    cleanup();
    renderExam(client);
    expect(await screen.findByText('common.loading')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
    await finish();
    expect(await screen.findByRole('tab', { name: 'exams.tasks' })).toBeTruthy();
  });

  it('waits for the reload after Save settings, and shows the saved settings', async () => {
    const { client } = await openExam();
    type(examTitle, 'New exam title');
    const reload = Promise.withResolvers<ExamForProfessor>();
    const get = apiMock.getMockImplementation()!;
    apiMock.mockImplementationOnce(get); // exams.updateSettings
    apiMock.mockReturnValueOnce(reload.promise); // the exams.get after it
    click('exams.saveSettings');
    await waitFor(() =>
      expect(apiMock.mock.calls.filter(([key]) => key !== 'submissions.list')).toHaveLength(3),
    );

    cleanup();
    const reopened = openExam(client);
    reload.resolve(server);
    await reopened;
    expect(valueOf(examTitle)).toBe('New exam title');
    expect(screen.getByRole('button', { name: 'exams.saveSettings' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('leaves only when the settings save ends, and shows the saved settings', async () => {
    const { client } = await openExam();
    type(examTitle, 'New exam title');
    const finishSave = holdNextCall(); // exams.updateSettings
    click('exams.saveSettings');
    click('exams.back'); // the exam list doesn't show the exam
    await staysHere(); // waits for the save
    await finishSave();
    await screen.findByText('Open the exam');
    await waitFor(() => expect(client.isMutating()).toBe(0));

    fireEvent.click(screen.getByText('Open the exam'));
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'exams.tasks' }));
    await screen.findByLabelText(taskTitle);
    expect(valueOf(examTitle)).toBe('New exam title');
  });
});

describe('Close now', () => {
  it('is waited for when leaving, like Save settings', async () => {
    await openExam();
    const finish = holdNextCall(); // exams.updateSettings with the closing time
    click('exams.closeNow');
    await waitFor(() =>
      expect(apiMock.mock.calls.some(([key]) => key === 'exams.updateSettings')).toBe(true),
    );
    click('exams.back');
    await staysHere(); // waits for the closing
    await finish();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });
});

describe('Publish, New version and a change of a published task', () => {
  /** Holds every call of this endpoint until the returned function is called, then answers it. */
  function hold(key: string, answer: () => unknown) {
    const held = Promise.withResolvers<void>();
    const other = apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async (...args: unknown[]) => {
      if (args[0] !== key) return other(...args);
      await held.promise;
      return answer();
    });
    return () => act(async () => held.resolve());
  }
  const sent = (key: string) => apiMock.mock.calls.some(([called]) => called === key);

  it('are waited for when leaving', async () => {
    const finish = hold('exams.newVersion', () => ({}));
    await openExam();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'exams.overview.tab' }));
    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Typo' } });
    click('exams.newVersion');
    await waitFor(() => expect(sent('exams.newVersion')).toBe(true));

    click('exams.back');
    await staysHere(); // waits for the new version
    await finish();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keep the professor here, with the error, when one fails', async () => {
    server = { ...server, exam: { ...server.exam, state: 'draft' } };
    const finish = hold('exams.publish', () => {
      throw new ApiClientError('INTERNAL', 500, 'broken');
    });
    await openExam();
    click('exams.publish');
    fireEvent.click(screen.getAllByRole('button', { name: 'exams.publish' }).at(-1)!); // the dialog's
    await waitFor(() => expect(sent('exams.publish')).toBe(true));

    click('exams.back');
    await finish();
    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    await staysHere();
    click('exams.back'); // a failure keeps the professor here once, not for good
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });

  it('are waited for also while Publish still saves the draft', async () => {
    server = { ...server, exam: { ...server.exam, state: 'draft' } };
    const saved = hold('exams.saveDraft', () => ({ savedAt: '2026-12-01T09:00:00.000Z' }));
    const published = hold('exams.publish', () => ({}));
    await openExam();
    type(taskTitle, 'New title');
    click('exams.publish');
    fireEvent.click(screen.getAllByRole('button', { name: 'exams.publish' }).at(-1)!);
    await waitFor(() => expect(sent('exams.saveDraft')).toBe(true));

    click('exams.back');
    await saved();
    await waitFor(() => expect(sent('exams.publish')).toBe(true));
    await staysHere(); // waits for the publish too
    await published();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });

  it('are all waited for, when the exam closes while New version runs', async () => {
    const versioned = hold('exams.newVersion', () => ({}));
    const { client } = await openExam();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'exams.overview.tab' }));
    fireEvent.change(screen.getByLabelText('exams.versionNote'), { target: { value: 'Typo' } });
    click('exams.newVersion');
    await waitFor(() => expect(sent('exams.newVersion')).toBe(true));
    // closed by the clock meanwhile: the grade buttons show, and a change ends first
    const taskId = server.draft.tasks[0]!.id;
    server = {
      ...server,
      exam: { ...server.exam, state: 'closed' },
      finalVersionTasks: [{ id: taskId, title: 'Sum', criteria: [] }],
    };
    await act(() => client.invalidateQueries({ queryKey: ['exam', examId] }));
    const adjusted = hold('exams.adjustTask', () => ({}));
    fireEvent.click(await screen.findByRole('button', { name: 'Sum: exams.removeForGrade' }));
    await adjusted();

    click('exams.back');
    await staysHere(); // New version still runs
    await versioned();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });

  it('make closing the tab ask', async () => {
    const taskId = server.draft.tasks[0]!.id;
    server = {
      ...server,
      exam: { ...server.exam, state: 'closed' },
      finalVersionTasks: [{ id: taskId, title: 'Sum', criteria: [] }],
    };
    const finish = hold('exams.adjustTask', () => ({}));
    renderExam();
    fireEvent.click(await screen.findByRole('button', { name: 'Sum: exams.removeForGrade' }));
    await waitFor(() => expect(sent('exams.adjustTask')).toBe(true));
    // one change at a time, so leaving waits for each and each error shows
    expect(screen.getByRole('button', { name: 'Sum: exams.keepAsBonus' })).toHaveProperty(
      'disabled',
      true,
    );

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    await finish();
  });

  it('send a criterion to its own endpoint (S50)', async () => {
    const criterionId = crypto.randomUUID();
    const taskId = server.draft.tasks[0]!.id;
    server = {
      ...server,
      exam: { ...server.exam, state: 'closed' },
      finalVersionTasks: [
        { id: taskId, title: 'Sum', criteria: [{ id: criterionId, name: 'Loop', maxPoints: 2 }] },
      ],
    };
    const finish = hold('exams.adjustCriterion', () => ({}));
    renderExam();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Sum, Loop: exams.removeForGrade',
        hidden: true,
      }),
    );
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith('exams.adjustCriterion', {
        params: { examId, taskId, criterionId },
        body: { removed: true, keepAsBonus: false },
      }),
    );
    expect(sent('exams.adjustTask')).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Sum, Loop: exams.keepAsBonus', hidden: true }),
    ).toHaveProperty('disabled', true);
    await finish();
  });
});

describe('a change undone while it is saved', () => {
  it('is saved by the 2-second save', async () => {
    await openExam();
    const finishSave = holdNextCall();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(taskTitle, 'Old title');
    await finishSave();
    expect(server.draft.tasks[0]?.title).toBe('New title');

    await waitFor(() => expect(server.draft.tasks[0]?.title).toBe('Old title'), {
      timeout: 3000,
    });
  });
});

describe('settings typed while leaving saves the draft', () => {
  it('are asked about before they are lost', async () => {
    await openExam();
    type(taskTitle, 'New title');
    const finishSave = holdNextCall();
    click('exams.back');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(confirm).toHaveBeenCalledTimes(1);
    type(examTitle, 'New exam title');
    confirm.mockReturnValueOnce(false);
    await finishSave();
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    await staysHere();
    expect(valueOf(examTitle)).toBe('New exam title');

    click('exams.back'); // known now, so one question is enough
    await screen.findByText('Open the exam');
    expect(confirm).toHaveBeenCalledTimes(3);
  });
});

describe('settings and tasks while a settings save runs', () => {
  const settingsSaves = () => apiMock.mock.calls.filter(([key]) => key === 'exams.updateSettings');
  const signOut = () => signOutGuard.current!();

  it.each(['before', 'after'])(
    'asks about a title changed back %s the click on Back',
    async (when) => {
      await openExam();
      type(examTitle, 'New exam title');
      const finish = holdNextCall();
      click('exams.saveSettings');
      await waitFor(() => expect(settingsSaves()).toHaveLength(1));
      if (when === 'after') click('exams.back');
      type(examTitle, 'Old exam title');
      if (when === 'before') click('exams.back');
      const asked = confirm.mock.calls.length;
      confirm.mockReturnValue(false);
      await finish();
      await waitFor(() => expect(confirm).toHaveBeenCalledTimes(asked + 1));
      await staysHere();
      expect(valueOf(examTitle)).toBe('Old exam title');
    },
  );

  it('asks nothing more when the save took everything', async () => {
    await openExam();
    type(examTitle, 'New exam title');
    const finish = holdNextCall();
    click('exams.saveSettings');
    await waitFor(() => expect(settingsSaves()).toHaveLength(1));
    click('exams.back');
    await finish();
    expect(await screen.findByText('Open the exam')).toBeTruthy();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('waits only for the settings save it asked about, or tasks typed later would be lost', async () => {
    await openExam();
    type(taskTitle, 'New title');
    type(examTitle, 'New exam title');
    const draftSave = Promise.withResolvers<void>();
    const answer = apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === 'exams.saveDraft') await draftSave.promise;
      if (settingsSaves().length === 2 && args[0] === 'exams.updateSettings')
        await new Promise(() => undefined); // never ends
      return answer(...args);
    });
    click('exams.saveSettings');
    click('exams.back');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(examTitle, 'Newer exam title');
    click('exams.saveSettings');
    await waitFor(() => expect(settingsSaves()).toHaveLength(2));
    await act(async () => draftSave.resolve());
    expect(await screen.findByText('Open the exam')).toBeTruthy();
  });

  it('saves the tasks also when the settings save fails', async () => {
    await openExam();
    type(taskTitle, 'New title');
    type(examTitle, 'New exam title');
    const saving = Promise.withResolvers<void>();
    apiMock.mockImplementationOnce(() => saving.promise);
    click('exams.saveSettings');
    await waitFor(() => expect(settingsSaves()).toHaveLength(1));
    const left = signOut();
    await act(async () => saving.reject(new ApiClientError('CONFLICT', 409, 'conflict')));
    expect(await left).toBe(true);
    expect(savedDrafts.map((draft) => draft.tasks[0]!.title)).toEqual(['New title']);
    expect(confirm).toHaveBeenLastCalledWith('exams.signOutUnsavedConfirm');
  });

  it('keeps the saved title when a draft save ends before the reload', async () => {
    await openExam();
    type(taskTitle, 'New title');
    const finishDraft = holdNextCall();
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(examTitle, 'New exam title');
    const reload = Promise.withResolvers<void>();
    const answer = apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === 'exams.get') await reload.promise;
      return answer(...args);
    });
    click('exams.saveSettings');
    await waitFor(() =>
      expect(apiMock.mock.calls.filter(([key]) => key === 'exams.get')).toHaveLength(2),
    );
    await finishDraft();
    expect(valueOf(examTitle)).toBe('New exam title');
    await act(async () => reload.resolve());
    expect(valueOf(examTitle)).toBe('New exam title');
  });
});

describe('a change undone after a save that got no answer', () => {
  /** The server stores the draft, but the page never hears of it; then the change is undone. */
  const loseAnswerAndUndo = async (error: Error = new NetworkError('lost')) => {
    apiMock.mockRejectedValueOnce(error);
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    await screen.findByText(/^(errors|common.networkError)/);
    type(taskTitle, 'Old title');
  };
  const sentTitles = () =>
    saves().map(([, args]) => (args as { body: ExamContent }).body.tasks[0]?.title);

  it.each([
    ['no answer', new NetworkError('lost')],
    ['a server error', new ApiClientError('INTERNAL', 500, 'broken')],
  ])('is saved before the page is left: %s', async (_case, error) => {
    await openExam();
    await loseAnswerAndUndo(error);
    click('exams.back');
    await screen.findByText('Open the exam');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sentTitles()).toEqual(['New title', 'Old title']);
  });

  it('keeps the professor here, with the error, while it still gets none', async () => {
    await openExam();
    await loseAnswerAndUndo();
    apiMock.mockRejectedValueOnce(new NetworkError('still offline'));
    click('exams.back');
    await waitFor(() => expect(saves()).toHaveLength(2));
    await staysHere();
    expect(screen.getByText(/^(errors|common.networkError)/)).toBeTruthy();
  });

  it('is saved when the tab closes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await openExam();
    await loseAnswerAndUndo();
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchMock.mock.calls[0]?.[1]?.body).toContain('Old title');
    await waitFor(() => expect(sentTitles()).toEqual(['New title', 'Old title']));
  });

  it('needs no save when the server refused the one before', async () => {
    await openExam();
    await loseAnswerAndUndo(new ApiClientError('BAD_REQUEST', 400, 'refused'));
    click('exams.back');
    await screen.findByText('Open the exam');
    expect(confirm).not.toHaveBeenCalled();
    expect(saves()).toHaveLength(1);
  });
});

describe('closing the tab', () => {
  it('asks, and saves a change undone while the save before it still runs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await openExam();
    type(taskTitle, 'New title');
    const finishSave = holdNextCall();
    click('exams.saveDraft');
    await waitFor(() => expect(saves()).toHaveLength(1));
    type(taskTitle, 'Old title'); // what the server had, but the save that runs changes it

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toContain('Old title');
    // the same revision and page as the running save, which may arrive first (api.md #14 rule 3)
    expect(saves()[0]?.[1]).toHaveProperty('query', { rev: 0, page: PAGE_ID });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/exams/${examId}/draft?rev=0&page=${PAGE_ID}&closing=true`,
    );
    await finishSave();
    await waitFor(() => expect(server.draft.tasks[0]?.title).toBe('Old title'));
  });

  it('asks while Close now runs', async () => {
    await openExam();
    const finish = holdNextCall();
    click('exams.closeNow');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    await finish();
  });

  it('starts the save when the browser asks, and shows its error if the professor stays', async () => {
    await openExam();
    type(taskTitle, 'New title');
    apiMock.mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'broken'));

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]?.[1]).toHaveProperty('body.tasks.0.title', 'New title');
    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
  });

  it('asks when only the settings changed', async () => {
    await openExam();
    type(examTitle, 'New exam title');

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
  });

  it('asks nothing and sends nothing once the draft is saved', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await openExam();
    type(taskTitle, 'New title');
    click('exams.saveDraft');
    await screen.findByText('exams.saveSuccess');

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(false);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing once the exam closed while the page was open', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { client } = await openExam();
    type(taskTitle, 'New title');
    server = { ...server, exam: { ...server.exam, state: 'closed' } };
    await act(() => client.refetchQueries({ queryKey: ['exam', examId] }));
    await screen.findByRole('button', { name: 'review.open' });

    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    window.dispatchEvent(new Event('pagehide'));
    await act(() => Promise.resolve());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saves()).toHaveLength(0);
  });

  it('logs a save on leaving that the browser refuses', async () => {
    const refused = new TypeError('Failed to fetch'); // a keepalive body over 64 KiB
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(refused));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await openExam();
    type(taskTitle, 'New title');

    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(log).toHaveBeenCalledWith(expect.any(String), refused));
  });

  it('logs a save on leaving that the server refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await openExam();
    type(taskTitle, 'New title');

    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(log).toHaveBeenCalledWith(expect.any(String), 500));
  });

  it.each([
    ['starts anew once its save is stored', 200, () => undefined, 1],
    ['stays when its save failed', 500, () => undefined, 0],
    ['stays when more was typed since', 200, () => type(taskTitle, 'Typed since'), 0],
    ['stays when the settings are unsaved', 200, () => type(examTitle, 'New exam title'), 0],
  ])('a page that the browser brings back %s', async (_, status, change, reloads) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetchMock);
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    window.dispatchEvent(new Event('pageshow')); // the pages that the tests before this one closed
    await new Promise((resolve) => setTimeout(resolve));
    reload.mockClear();
    await openExam();
    type(taskTitle, 'New title');
    window.dispatchEvent(new Event('pagehide'));
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(reload).not.toHaveBeenCalled(); // not while the page is left
    change();
    window.dispatchEvent(new Event('pageshow'));
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(reload).toHaveBeenCalledTimes(reloads);

    // the reload asks nothing and saves nothing again
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(reloads === 0);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchMock).toHaveBeenCalledTimes(reloads === 0 ? 2 : 1);

    // but what is typed while it reloads is saved
    type(taskTitle, 'Typed during the reload');
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchMock.mock.lastCall?.[1]?.body).toContain('Typed during the reload');
  });

  it('does not reload the page that the professor went on to', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    window.dispatchEvent(new Event('pageshow')); // the pages that the tests before this one closed
    await new Promise((resolve) => setTimeout(resolve));
    reload.mockClear();
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(answer.promise));
    await openExam();
    type(taskTitle, 'New title');
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
    click('exams.back');
    await screen.findByText('Open the exam');
    answer.resolve(new Response(null, { status: 200 }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(reload).not.toHaveBeenCalled();
  });

  it('saves nothing once the exam is closed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    server = { ...server, exam: { ...server.exam, state: 'closed' } };
    await openExam();
    type(taskTitle, 'New title');

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true); // the browser still asks
    window.dispatchEvent(new Event('pagehide'));
    await act(() => Promise.resolve());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saves()).toHaveLength(0);
  });
});
