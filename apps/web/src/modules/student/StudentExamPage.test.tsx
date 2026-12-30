// @vitest-environment jsdom
import { sha256Hex } from '@codemark/core';
import { LIMITS, type ExamForStudent, type Receipt, type StudentTask } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import '../../i18n';
import { api, ApiClientError, NetworkError } from '@/lib/api';
import { StudentExamPage } from './StudentExamPage';
import { useExamStatus } from '@/lib/status';
import type { ExamStatus } from '@codemark/contracts';
import { ME_QUERY_KEY } from '@/lib/me';
import {
  createMemoryRouter,
  createRoutesFromElements,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
} from 'react-router';
import { useCountdown } from './useCountdown';
import { createFakeRunner } from '@/lib/runner/createFakeRunner';
import { useRunner } from '@/lib/runner/useRunner';
import { savedCodeKey } from './useCodeAutosave';
import { ExamPage } from '@/modules/exams/ExamPage';

vi.mock('@/lib/runner/useRunner', () => ({
  useRunner: vi.fn(),
}));

vi.mock('./useCountdown', () => ({
  useCountdown: vi.fn(),
}));

vi.mock('@/lib/api', { spy: true });

// The frame's header is tested in app-header.test.tsx; here the title and buttons stay in the page.
vi.mock('@/components/ui/app-header', () => ({
  HeaderSlot: (props: {
    title?: React.ReactNode;
    actions?: React.ReactNode;
    endActions?: React.ReactNode;
  }) => (
    <>
      {props.title && <h1>{props.title}</h1>}
      {props.actions}
      {props.endActions}
    </>
  ),
  // ExamPage may ask the frame about signing out; there is no frame here
  useSignOutGuard: () => undefined,
}));

vi.mock('@/lib/status', () => ({
  useExamStatus: vi.fn(),
}));

vi.mock('@/lib/editor/CodeEditor', () => ({
  CodeEditor: ({
    value,
    onChange,
    label,
    language,
  }: {
    value: string;
    onChange: (value: string) => void;
    label?: string;
    language?: string;
  }) => (
    <textarea
      aria-label={label}
      data-language={language}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

const examId = crypto.randomUUID();
const studentA = {
  id: crypto.randomUUID(),
  email: 'ana@example.com',
  name: 'Ana',
  role: 'student' as const,
  enrolmentNo: null,
  locale: 'en' as const,
  demo: true,
};

const studentB = {
  ...studentA,
  id: crypto.randomUUID(),
  email: 'bor@example.com',
  name: 'Bor',
};

function makeTask(title: string): StudentTask {
  return {
    id: crypto.randomUUID(),
    title,
    instructions: '',
    tips: '',
    starterCode: 'print(42)',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [],
    publicTests: [],
    hiddenTestCount: 0,
  };
}

const taskA = makeTask('Task A');
const taskB = makeTask('Task B');

const detail: ExamForStudent = {
  role: 'student',
  exam: {
    id: examId,
    title: 'Test exam',
    state: 'open',
    opensAt: '2026-12-08T09:00:00.000Z',
    closesAt: '2026-12-08T12:00:00.000Z',
    currentVersion: 3,
    role: 'student',
    practice: false,
  },
  autocomplete: true,
  view: {
    schemaVersion: 1,
    tasks: [taskA, taskB],
  },
  finishedAt: null,
};

function makeReceipt(taskId: string, arrivedAt: string): Receipt {
  return {
    submissionId: crypto.randomUUID(),
    taskId,
    version: 3,
    sha256: 'a'.repeat(64),
    arrivedAt,
    late: false,
  };
}

const receiptA = makeReceipt(taskA.id, '2026-12-08T10:15:00.000Z');
const receiptBNew = makeReceipt(taskB.id, '2026-12-08T10:30:00.000Z');
const receiptBOld = makeReceipt(taskB.id, '2026-12-08T10:00:00.000Z');

const submissionsApi = vi.mocked(api<'submissions.mine'>);

function renderPage(examDetail: ExamForStudent = detail) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  client.setQueryData(ME_QUERY_KEY, studentA);
  const invalidate = vi.spyOn(client, 'invalidateQueries');

  const page = render(
    <QueryClientProvider client={client}>
      <StudentExamPage detail={examDetail} />
    </QueryClientProvider>,
  );

  return {
    client,
    invalidate,
    rerenderPage: (updatedDetail: ExamForStudent = examDetail, detailError: Error | null = null) =>
      page.rerender(
        <QueryClientProvider client={client}>
          <StudentExamPage detail={updatedDetail} detailError={detailError} />{' '}
        </QueryClientProvider>,
      ),
  };
}

function nextTask() {
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
}

function submitFrom(panel: HTMLElement) {
  fireEvent.click(within(panel).getByRole('button', { name: 'Submit for grading' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit for grading' }),
  );
}

beforeEach(async () => {
  vi.resetAllMocks();

  vi.mocked(useExamStatus).mockReturnValue({
    status: null,
    serverOffsetMs: 0,
    error: null,
    refresh: vi.fn(),
  });

  vi.mocked(useCountdown).mockReturnValue(null);
  vi.mocked(useRunner).mockReturnValue(createFakeRunner());

  vi.stubEnv('TZ', 'UTC');
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  localStorage.clear(); // after the unmount, which saves
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const openStatus: ExamStatus = {
  serverTime: '2026-12-08T10:00:00.000Z',
  state: 'open',
  opensAt: detail.exam.opensAt,
  closesAt: detail.exam.closesAt,
  version: 3,
  notices: [],
  latestNoticeId: 0,
};
describe('StudentExamPage', () => {
  it('tells a screen reader when little time is left, once for each mark, and when it is up', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });
    const said = (remainingMs: number | null) => {
      vi.mocked(useCountdown).mockReturnValue(remainingMs);
      page.rerenderPage();
      return announcement()!.textContent;
    };
    const announcement = () => document.querySelector('p.sr-only[role=status]');
    const page = renderPage();
    const region = announcement();
    const minute = 60_000;
    expect(said(null)).toBe('');
    expect(said(10 * minute + 1)).toBe('');
    expect(said(10 * minute)).toBe('Less than 10 minutes left.');
    expect(said(5 * minute + 1)).toBe('Less than 10 minutes left.');
    expect(said(5 * minute)).toBe('Less than 5 minutes left.');
    expect(said(minute)).toBe('Less than 1 minute left.');
    expect(said(0)).toBe('Time is up');
    expect(announcement()).toBe(region); // the same element all along

    // who has finished has no time left to run out
    page.rerenderPage({ ...detail, finishedAt: '2026-12-08T11:00:00.000Z' });
    expect(announcement()!.textContent).toBe('');
  });

  it('reloads failed exam details after status recovery without losing code', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(api<'exams.get'>).mockResolvedValueOnce(detail);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(ME_QUERY_KEY, studentA);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    const renderExam = () => (
      <QueryClientProvider client={client}>
        <RouterProvider
          router={createMemoryRouter(
            createRoutesFromElements(<Route path="/exams/:examId" element={<ExamPage />} />),
            { initialEntries: [`/exams/${examId}`] },
          )}
        />
      </QueryClientProvider>
    );

    const page = render(renderExam());
    const editors = await screen.findAllByRole('textbox');

    fireEvent.change(editors[0]!, {
      target: { value: 'print(123)' },
    });

    const error = new ApiClientError('UNAUTHENTICATED', 401, 'Session expired');

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error,
      refresh: vi.fn(),
    });

    page.rerender(renderExam());

    vi.mocked(api<'exams.get'>).mockRejectedValueOnce(error);

    await act(async () => {
      await client.invalidateQueries({
        queryKey: ['exam', examId],
      });
    });

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);

    vi.mocked(api<'exams.get'>).mockResolvedValueOnce(detail);
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    page.rerender(renderExam());

    const recovered = await screen.findAllByRole('textbox');

    expect(recovered[0]).toHaveProperty('value', 'print(123)');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('links to the results once they are released, and not before', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const client = new QueryClient();
    client.setQueryData(ME_QUERY_KEY, studentA);

    const renderExam = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/exams/${examId}`]}>
          <Routes>
            <Route path="/exams/:examId" element={<StudentExamPage detail={detail} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus, state: 'closed' },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    const page = render(renderExam());

    expect(screen.queryByRole('link', { name: 'See your results' })).toBeNull();

    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus, state: 'released' },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    page.rerender(renderExam());

    expect(
      (await screen.findByRole('link', { name: 'See your results' })).getAttribute('href'),
    ).toBe(`/exams/${examId}/results`);
  });

  it('displays the latest receipt for each task', async () => {
    submissionsApi.mockResolvedValueOnce({
      receipts: [receiptBNew, receiptA, receiptBOld],
    });

    renderPage();

    await screen.findByText(receiptBNew.submissionId);

    const panelA = screen.getByRole('article');

    expect(within(panelA).getByText('Task A')).toBeTruthy();
    expect(within(panelA).getByText(receiptA.submissionId)).toBeTruthy();
    expect(within(panelA).getByText('Submitted at 11:15')).toBeTruthy();

    nextTask();
    const panelB = screen.getByRole('article');

    expect(within(panelB).getByText('Task B')).toBeTruthy();
    expect(within(panelB).getByText(receiptBNew.submissionId)).toBeTruthy();
    expect(within(panelB).getByText('Submitted at 11:30')).toBeTruthy();

    expect(screen.queryByText(receiptBOld.submissionId)).toBeNull();

    expect(api).toHaveBeenCalledWith('submissions.mine', {
      params: { examId },
    });
  });

  it('explains when earlier submissions could not be loaded', async () => {
    submissionsApi.mockRejectedValueOnce(new NetworkError('Connection lost'));

    renderPage();

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain(
      "The server isn't answering. Check your connection and try again.",
    );

    expect(alert.textContent).toContain(
      "Your earlier submissions couldn't be loaded. They are stored; reload to see their receipts.",
    );
  });

  it('submits using the current exam version', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });

    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptBNew);

    submissionsApi.mockResolvedValue({
      receipts: [receiptBNew],
    });

    renderPage();

    nextTask();
    submitFrom(screen.getByRole('article'));

    await screen.findByRole('dialog', { name: 'Submitted at 11:30' });

    expect(api).toHaveBeenCalledWith('submissions.create', {
      params: { examId, taskId: taskB.id },
      body: {
        code: 'print(42)',
        version: 3,
        retryKey: expect.any(String),
      },
    });
  });

  it('reloads the exam when the state changes', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const scheduledDetail: ExamForStudent = {
      ...detail,
      exam: { ...detail.exam, state: 'scheduled' },
      view: null,
    };

    const { invalidate, rerenderPage } = renderPage(scheduledDetail);

    expect(screen.queryByRole('article')).toBeNull();

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['exam', examId],
    });
  });

  it('reloads the exam when the version changes', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus, version: 4 },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    const { invalidate } = renderPage();

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['exam', examId],
    });
  });

  it('does not reload when the state and version match', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    const { invalidate } = renderPage();

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('shows the task-change banner with the professor note', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();

    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;

    expect(onNotice).toBeDefined();

    act(() => {
      onNotice!({
        id: 1,
        kind: 'task_changed',
        payload: {
          version: 4,
          note: 'Instructions have been updated.',
        },
        createdAt: openStatus.serverTime,
      });
    });

    expect(screen.getByText('The exam tasks have changed.')).toBeTruthy();
    expect(screen.getByText('Instructions have been updated.')).toBeTruthy();

    rerenderPage();

    expect(screen.getByText('Instructions have been updated.')).toBeTruthy();
  });

  it('warns only students who submitted an older version', async () => {
    submissionsApi.mockResolvedValue({
      receipts: [receiptA],
    });

    const { rerenderPage } = renderPage();

    await screen.findByText(receiptA.submissionId);

    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;

    expect(onNotice).toBeDefined();

    act(() => {
      onNotice!({
        id: 1,
        kind: 'task_changed',
        payload: {
          version: 4,
          note: 'Updated instructions.',
        },
        createdAt: openStatus.serverTime,
      });
    });
    expect(screen.queryByText('This task changed. You can submit again.')).toBeNull();
    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
    });

    const panelA = screen.getByRole('article');

    expect(within(panelA).getByText('This task changed. You can submit again.')).toBeTruthy();

    nextTask();

    expect(
      within(screen.getByRole('article')).queryByText('This task changed. You can submit again.'),
    ).toBeNull();
  });

  it('ignores notices unrelated to task changes', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    renderPage();

    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;

    expect(onNotice).toBeDefined();

    act(() => {
      onNotice!({
        id: 1,
        kind: 'results_released',
        payload: {},
        createdAt: openStatus.serverTime,
      });
    });

    expect(screen.queryByText('The exam tasks have changed.')).toBeNull();
  });

  it('preserves student code when the exam version changes', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();

    const panel = screen.getAllByRole('article')[0]!;

    const editor = within(panel).getByRole('textbox', {
      name: 'Your code',
    });

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });

    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
      view: {
        schemaVersion: 1,
        tasks: [{ ...taskA, instructions: 'New instructions.' }, taskB],
      },
    });

    const updatedPanel = screen.getAllByRole('article')[0]!;

    expect(within(updatedPanel).getByText('New instructions.')).toBeTruthy();

    const updatedEditor = within(updatedPanel).getByRole('textbox', {
      name: 'Your code',
    }) as HTMLTextAreaElement;

    expect(updatedEditor.value).toBe('print(123)');
  });

  it('removes the task-change warning after resubmission', async () => {
    submissionsApi.mockResolvedValue({
      receipts: [receiptA],
    });

    const { rerenderPage } = renderPage();

    await screen.findByText(receiptA.submissionId);

    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;

    expect(onNotice).toBeDefined();

    act(() => {
      onNotice!({
        id: 1,
        kind: 'task_changed',
        payload: {
          version: 4,
          note: 'Updated instructions.',
        },
        createdAt: openStatus.serverTime,
      });
    });

    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
    });

    const panel = screen.getAllByRole('article')[0]!;

    expect(within(panel).getByText('This task changed. You can submit again.')).toBeTruthy();

    const newReceipt: Receipt = {
      ...receiptA,
      submissionId: crypto.randomUUID(),
      version: 4,
    };

    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(newReceipt);

    submissionsApi.mockResolvedValue({
      receipts: [newReceipt],
    });

    submitFrom(panel);

    await screen.findByRole('dialog');
    expect(api).toHaveBeenCalledWith('submissions.create', {
      params: { examId, taskId: taskA.id },
      body: {
        code: 'print(42)',
        version: 4,
        retryKey: expect.any(String),
      },
    });
    expect(within(panel).queryByText('This task changed. You can submit again.')).toBeNull();
  });

  it('preserves each task code when tasks are reordered', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();

    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(111)' },
    });
    nextTask();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(222)' },
    });

    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
      view: {
        schemaVersion: 1,
        tasks: [taskB, taskA],
      },
    });

    // the student stays on task B, which is now the first
    const panelB = screen.getByRole('article');
    expect(within(panelB).getByText('Task B')).toBeTruthy();
    expect(within(panelB).getByRole('textbox', { name: 'Your code' })).toHaveProperty(
      'value',
      'print(222)',
    );

    nextTask();
    const panelA = screen.getByRole('article');
    expect(within(panelA).getByText('Task A')).toBeTruthy();
    expect(within(panelA).getByRole('textbox', { name: 'Your code' })).toHaveProperty(
      'value',
      'print(111)',
    );
  });
  it.each([
    new ApiClientError('UNAUTHENTICATED', 401, 'Session expired'),
    new ApiClientError('FORBIDDEN', 403, 'Access denied'),
    new ApiClientError('NOT_FOUND', 404, 'Exam not found'),
  ])('hides student tasks when status polling fails with %s', async (error) => {
    submissionsApi.mockResolvedValue({
      receipts: [receiptA],
    });

    const { rerenderPage } = renderPage();

    await screen.findByText(receiptA.submissionId);

    expect(screen.getAllByRole('article')).toHaveLength(1);
    const editor = screen.getAllByRole('textbox', { name: 'Your code' })[0]!;

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error,
      refresh: vi.fn(),
    });

    rerenderPage();

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    const editors = await screen.findAllByRole('textbox', {
      name: 'Your code',
    });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(editors[0]).toHaveProperty('value', 'print(123)');
  });
  it.each([
    new NetworkError('Connection lost'),
    new ApiClientError('INTERNAL', 500, 'Server error'),
    new ApiClientError('INTERNAL', 503, 'Service unavailable'),
  ])('preserves student code when status polling fails with %s', async (error) => {
    submissionsApi.mockResolvedValue({
      receipts: [receiptA],
    });

    const { rerenderPage } = renderPage();

    await screen.findByText(receiptA.submissionId);

    const editor = screen.getAllByRole('textbox', {
      name: 'Your code',
    })[0]!;

    fireEvent.change(editor, {
      target: { value: 'print(123)' },
    });
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error,
      refresh: vi.fn(),
    });

    rerenderPage();

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(1);

    expect(
      screen.getAllByRole('textbox', {
        name: 'Your code',
      })[0],
    ).toBe(editor);

    expect(editor).toHaveProperty('value', 'print(123)');
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();
    await screen.findAllByRole('textbox', {
      name: 'Your code',
    });
    expect(screen.queryByRole('alert')).toBeNull();

    expect(
      screen.getAllByRole('textbox', {
        name: 'Your code',
      })[0],
    ).toBe(editor);

    expect(editor).toHaveProperty('value', 'print(123)');
  });

  it('does not repeat a status warning already shown by the parent', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new NetworkError('Connection lost'),
      refresh: vi.fn(),
    });

    const client = new QueryClient();
    client.setQueryData(ME_QUERY_KEY, studentA);

    render(
      <QueryClientProvider client={client}>
        <StudentExamPage detail={detail} showStatusError={false} />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('updates starter code only in an untouched editor', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();
    const [editorA, editorB] = screen.getAllByRole('textbox', { hidden: true });

    fireEvent.change(editorB!, {
      target: { value: 'print(123)' },
    });

    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
      view: {
        schemaVersion: 1,
        tasks: [
          { ...taskA, starterCode: 'print(99)' },
          { ...taskB, starterCode: 'print(99)' },
        ],
      },
    });

    expect(editorA).toHaveProperty('value', 'print(99)');
    expect(editorB).toHaveProperty('value', 'print(123)');
  });

  it('warns about a late submission when the countdown reaches zero', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(useCountdown).mockReturnValue(0);
    renderPage();

    expect(screen.getByText('00:00')).toBeTruthy();
    // under the countdown, and in the text for a screen reader
    expect(screen.getAllByText('Time is up')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    expect(
      within(screen.getByRole('dialog')).getByText(
        'Time is up. Your submission may be marked late. Are you sure you want to submit your code for grading?',
      ),
    ).toBeTruthy();
  });
  it.each(
    [
      new ApiClientError('UNAUTHENTICATED', 401, 'Session expired'),
      new NetworkError('Connection lost'),
      new ApiClientError('INTERNAL', 500, 'Server error'),
      new ApiClientError('INTERNAL', 503, 'Service unavailable'),
    ].flatMap((error) => [
      { error, student: studentA, expectedCode: 'print(123)' },
      { error, student: studentB, expectedCode: 'print(42)' },
    ]),
  )(
    'restores the editor safely for $student.name after $error',
    async ({ error, student, expectedCode }) => {
      submissionsApi.mockResolvedValue({ receipts: [] });
      submissionsApi.mockResolvedValueOnce({ receipts: [receiptA] });

      const { rerenderPage } = renderPage();

      await screen.findByText(receiptA.submissionId);

      fireEvent.change(screen.getAllByRole('textbox')[0]!, {
        target: { value: 'print(123)' },
      });

      vi.mocked(useExamStatus).mockReturnValue({
        status: openStatus,
        serverOffsetMs: 0,
        error,
        refresh: vi.fn(),
      });

      rerenderPage();

      if (error instanceof ApiClientError && error.status === 401) {
        expect(screen.queryAllByRole('textbox')).toHaveLength(0);
      } else {
        expect(screen.getAllByRole('textbox')[0]).toHaveProperty('value', 'print(123)');
        expect(screen.getAllByRole('button', { name: 'Submit for grading' })[0]).toHaveProperty(
          'disabled',
          true,
        );
      }
      let resolveMe!: (value: typeof studentA) => void;

      vi.mocked(api<'me.get'>).mockReturnValueOnce(
        new Promise<typeof studentA>((resolve) => {
          resolveMe = resolve;
        }),
      );
      vi.mocked(useExamStatus).mockReturnValue({
        status: openStatus,
        serverOffsetMs: 0,
        error: null,
        refresh: vi.fn(),
      });

      rerenderPage();
      expect(screen.queryAllByRole('textbox')).toHaveLength(0);

      await act(async () => {
        resolveMe(student);
      });
      const editors = await screen.findAllByRole('textbox');

      expect(api).toHaveBeenCalledWith('me.get', {});
      expect(editors[0]).toHaveProperty('value', expectedCode);
      if (student.id !== studentA.id) {
        expect(screen.queryByText(receiptA.submissionId)).toBeNull();
      }
    },
  );
  it('verifies identity after an exam detail request fails', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();

    fireEvent.change(screen.getAllByRole('textbox')[0]!, {
      target: { value: 'print(123)' },
    });

    rerenderPage(detail, new NetworkError('Connection lost'));

    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentB);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    const editors = await screen.findAllByRole('textbox');

    expect(api).toHaveBeenCalledWith('me.get', {});
    expect(editors[0]).toHaveProperty('value', 'print(42)');
  });

  it('keeps the editor hidden when identity verification fails', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    submissionsApi.mockResolvedValueOnce({ receipts: [receiptA] });

    const { rerenderPage } = renderPage();

    await screen.findByText(receiptA.submissionId);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new NetworkError('Connection lost'),
      refresh: vi.fn(),
    });

    rerenderPage();

    vi.mocked(api<'me.get'>).mockRejectedValueOnce(new NetworkError('Connection lost'));

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    await screen.findByRole('alert');

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(api).toHaveBeenCalledWith('me.get', {});

    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentB);

    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    const editors = await screen.findAllByRole('textbox');

    expect(editors[0]).toHaveProperty('value', 'print(42)');
  });

  it('keeps the editor hidden until both requests recover after access denial', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();

    fireEvent.change(screen.getAllByRole('textbox')[0]!, {
      target: { value: 'print(123)' },
    });

    const detailError = new ApiClientError('UNAUTHENTICATED', 401, 'Session expired');

    rerenderPage(detail, detailError);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new NetworkError('Connection lost'),
      refresh: vi.fn(),
    });

    rerenderPage(detail, detailError);
    rerenderPage();

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);

    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentB);

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    const editors = await screen.findAllByRole('textbox');

    expect(editors[0]).toHaveProperty('value', 'print(42)');
  });

  it('discards outstanding receipt requests during account recovery', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [receiptA] });

    const { client, rerenderPage } = renderPage();
    const receiptKey = ['my-submissions', examId, studentA.id];

    await screen.findByText(receiptA.submissionId);

    let resolveReceipts!: (value: { receipts: Receipt[] }) => void;

    submissionsApi.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveReceipts = resolve;
      }),
    );

    await act(async () => {
      void client.refetchQueries({ queryKey: receiptKey });
    });

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new NetworkError('Connection lost'),
      refresh: vi.fn(),
    });

    rerenderPage();

    await act(async () => {
      resolveReceipts({ receipts: [receiptBNew] });
    });

    expect(client.getQueryData(receiptKey)).toEqual({
      receipts: [receiptA],
    });

    await act(async () => {
      await client.invalidateQueries({ queryKey: receiptKey });
    });

    expect(vi.mocked(api).mock.calls.filter(([name]) => name === 'submissions.mine')).toHaveLength(
      2,
    );

    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentB);
    submissionsApi.mockResolvedValue({ receipts: [receiptBNew] });

    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });

    rerenderPage();

    await screen.findByText(receiptBNew.submissionId);

    expect(screen.queryByText(receiptA.submissionId)).toBeNull();
  });

  it('still says after a reload that a changed task can be submitted again', async () => {
    submissionsApi.mockResolvedValue({ receipts: [{ ...receiptA, version: 2 }] });

    renderPage();

    expect(await screen.findByText('This task changed. You can submit again.')).toBeTruthy();
  });

  it('lists every task with its state in the picker and opens the chosen one', async () => {
    submissionsApi.mockResolvedValue({ receipts: [receiptA] });

    renderPage();
    await screen.findByText(receiptA.submissionId);
    nextTask();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Task 2' }), { key: 'Enter' });

    const [first, second] = screen.getAllByRole('menuitem');
    expect(first!.textContent).toBe('Task ASubmitted');
    expect(second!.textContent).toBe('2Task BOpen');

    fireEvent.click(first!);

    expect(within(screen.getByRole('article')).getByText('Task A')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveProperty('disabled', true);
  });

  it('goes to the next task from the receipt of a submission', async () => {
    const receipt = makeReceipt(taskA.id, '2026-12-08T10:45:00.000Z');
    // one `api` mock for both calls: the list first, then the submission, then the list again
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receipt);
    submissionsApi.mockResolvedValue({ receipts: [receipt] });

    renderPage();
    submitFrom(screen.getByRole('article'));

    const dialog = await screen.findByRole('dialog', { name: 'Submitted at 11:45' });
    expect(within(dialog).getByText(receipt.submissionId)).toBeTruthy();
    expect(within(dialog).getByText('Deadline: 13:00')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Next task' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('article')).getByText('Task B')).toBeTruthy();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Task 2' })),
    );
  });

  it('does not show the receipt dialog of a task that was left while it was submitting', async () => {
    let finish: (value: Receipt) => void = () => {};
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );
    submissionsApi.mockResolvedValue({ receipts: [] });

    renderPage();
    submitFrom(screen.getByRole('article'));
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith('submissions.create', expect.anything()),
    );
    nextTask();
    await act(async () => finish(makeReceipt(taskA.id, '2026-12-08T10:45:00.000Z')));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says on the other tasks that a submission failed, and opens that task', async () => {
    let fail: (error: Error) => void = () => {};
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject)),
    );
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderPage();
    submitFrom(screen.getByRole('article'));
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith('submissions.create', expect.anything()),
    );
    nextTask();
    await act(async () => fail(new ApiClientError('EXAM_CLOSED', 409, 'closed')));

    expect(screen.getByRole('alert').textContent).toContain("Task 1 couldn't be submitted.");
    fireEvent.click(screen.getByRole('button', { name: 'Open task 1' }));
    // the button goes away with the switch, so the picker gets the focus
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Task 1' })),
    );
    expect(within(screen.getByRole('article')).getByText('Task A')).toBeTruthy();
    expect(screen.queryByText("Task 1 couldn't be submitted.")).toBeNull();

    // a later submission that works takes the warning away for good
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptA);
    submitFrom(screen.getByRole('article'));
    await screen.findByRole('dialog', { name: 'Submitted at 11:15' });
    fireEvent.click(screen.getByRole('button', { name: 'Next task' }));
    expect(screen.queryByText("Task 1 couldn't be submitted.")).toBeNull();
  });

  it('says on the other tasks that a submission is being sent again, until it arrives', async () => {
    const elsewhere =
      "Connection lost. Task 1 is being submitted again, so don't close the page yet.";
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>)
      .mockRejectedValueOnce(new ApiClientError('INTERNAL', 500, 'broken'))
      .mockRejectedValueOnce(new NetworkError('Connection lost'))
      .mockResolvedValueOnce(receiptA);
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderPage();
    submitFrom(screen.getByRole('article')); // fails, so the other tasks would say so
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Submit for grading' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    submitFrom(screen.getByRole('article'));
    await screen.findByText('Connection lost. Retrying submission...');
    expect(screen.queryByText(elsewhere)).toBeNull(); // the panel says it on its own task
    nextTask();
    expect(screen.getByText(elsewhere)).toBeTruthy();
    expect(screen.queryByText("Task 1 couldn't be submitted.")).toBeNull();

    // the second try, after LIMITS.submissionRetryDelaysMs[0]
    await vi.waitFor(() => expect(screen.queryByText(elsewhere)).toBeNull(), { timeout: 4000 });
    expect(vi.mocked(api).mock.calls.filter(([key]) => key === 'submissions.create')).toHaveLength(
      3,
    );
  }, 10_000); // the real 2-second wait before the second try

  it('calls a task submitted on an older version changed in the picker, not submitted', async () => {
    submissionsApi.mockResolvedValue({ receipts: [receiptA, { ...receiptBOld, version: 2 }] });

    renderPage();
    await screen.findByText(receiptA.submissionId);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Task 1' }), { key: 'Enter' });

    const [, second] = screen.getAllByRole('menuitem');
    expect(second!.textContent).toBe('2Task BChanged, submit it again');
  });

  it('shows the rubric, the points and the tips of a task', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    const task: StudentTask = {
      ...taskA,
      tips: 'Use a loop.',
      criteria: [
        {
          id: crypto.randomUUID(),
          name: 'Correctness',
          kind: 'runs',
          description: '',
          maxPoints: 4,
        },
        { id: crypto.randomUUID(), name: 'Style', kind: 'ai', description: '', maxPoints: 2 },
      ],
    };
    renderPage({ ...detail, view: { schemaVersion: 1, tasks: [task, taskB] } });

    const panel = within(screen.getByRole('article'));
    expect(panel.getByText('Use a loop.')).toBeTruthy();
    expect(panel.getByText('Style')).toBeTruthy();
    expect(panel.getByText('4')).toBeTruthy();
    expect(panel.getByText('(6 points)')).toBeTruthy();
  });

  it('submits the code from the editor, not the starter code', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptA);
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(7)' },
    });
    submitFrom(screen.getByRole('article'));
    await screen.findByRole('dialog', { name: 'Submitted at 11:15' });
    expect(api).toHaveBeenCalledWith(
      'submissions.create',
      expect.objectContaining({ body: expect.objectContaining({ code: 'print(7)' }) }),
    );
  });

  it('shows the public test results and their note in the task', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage();
    expect(
      within(screen.getByRole('article')).getByText(
        'Public test results do not decide your grade.',
      ),
    ).toBeTruthy();
  });

  it('shows the time left on every task, not only the first', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(useCountdown).mockReturnValue(0);
    renderPage();
    nextTask();
    expect(within(screen.getByRole('article')).getByText('00:00')).toBeTruthy();
  });

  it('shows the time left before the exam opens', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(useCountdown).mockReturnValue(3_600_000);
    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus, state: 'scheduled' },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });
    renderPage({ ...detail, exam: { ...detail.exam, state: 'scheduled' }, view: null });
    expect(screen.getByText('01:00:00')).toBeTruthy();
  });

  it('closes the confirm dialog when access is lost', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    const { rerenderPage } = renderPage();
    fireEvent.click(
      within(screen.getByRole('article')).getByRole('button', { name: 'Submit for grading' }),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new ApiClientError('FORBIDDEN', 403, 'Access denied'),
      refresh: vi.fn(),
    });
    rerenderPage();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers Close, not Next task, after submitting the last task', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptBNew);
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage();
    nextTask();
    submitFrom(screen.getByRole('article'));
    const dialog = await screen.findByRole('dialog', { name: 'Submitted at 11:30' });
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('gives the deadline from the server status', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(useExamStatus).mockReturnValue({
      status: { ...openStatus, closesAt: '2026-12-08T13:00:00.000Z' },
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptA);
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage();
    submitFrom(screen.getByRole('article'));
    const dialog = await screen.findByRole('dialog', { name: 'Submitted at 11:15' });
    expect(within(dialog).getByText('Deadline: 14:00')).toBeTruthy();
  });

  it('closes the receipt dialog when access is lost', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptA);
    submissionsApi.mockResolvedValue({ receipts: [receiptA] });
    const { rerenderPage } = renderPage();
    submitFrom(screen.getByRole('article'));
    await screen.findByRole('dialog', { name: 'Submitted at 11:15' });
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new ApiClientError('FORBIDDEN', 403, 'Access denied'),
      refresh: vi.fn(),
    });
    rerenderPage();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('takes the exam title out of the frame when access is lost', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    const { rerenderPage } = renderPage();
    expect(screen.getByText('Test exam')).toBeTruthy();
    vi.mocked(api<'me.get'>).mockResolvedValueOnce(studentA);
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: new ApiClientError('FORBIDDEN', 403, 'Access denied'),
      refresh: vi.fn(),
    });
    rerenderPage();
    // the stub renders in place, so only a text query (which ignores `hidden`) sees it
    expect(screen.queryByText('Test exam')).toBeNull();
  });

  it('keeps the student on the first task when a new version puts another before it', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });

    const { rerenderPage } = renderPage();
    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
      view: { schemaVersion: 1, tasks: [taskB, taskA] },
    });

    expect(within(screen.getByRole('article')).getByText('Task A')).toBeTruthy();
  });

  it('gives no task state in the picker when the receipts could not be loaded', async () => {
    submissionsApi.mockRejectedValue(new ApiClientError('INTERNAL', 500, 'failed'));

    renderPage();
    await screen.findByText(/earlier submissions/i);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Task 1' }), { key: 'Enter' });

    const [first, second] = screen.getAllByRole('menuitem');
    expect(first!.textContent).toBe('1Task AOpen');
    expect(second!.textContent).toBe('2Task B');
  });
});

describe('StudentExamPage, finishing early (S53)', () => {
  const finishedAt = '2026-12-08T10:40:00.000Z';
  const open = () => {
    vi.mocked(useExamStatus).mockReturnValue({
      status: openStatus,
      serverOffsetMs: 0,
      error: null,
      refresh: vi.fn(),
    });
  };
  const finishButton = () => screen.queryByRole('button', { name: 'Finish exam' });

  it('shows what is missing, then finishes and keeps only the receipts', async () => {
    open();
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(
        key === 'exams.finish' ? { finishedAt } : { receipts: [receiptA] },
      )) as typeof api);
    renderPage();
    await screen.findByText(receiptA.submissionId);

    fireEvent.click(finishButton()!);
    const dialog = within(screen.getByRole('dialog'));
    const rows = await dialog.findAllByRole('listitem');
    expect(rows[0]!.textContent).toContain('Task 1 · Task A');
    expect(rows[0]!.textContent).toContain('Unsubmitted changes');
    expect(rows[1]!.textContent).toContain('Task 2 · Task B');
    expect(rows[1]!.textContent).toContain('Not submitted');
    expect(api).not.toHaveBeenCalledWith('exams.finish', expect.anything());

    fireEvent.click(dialog.getByRole('button', { name: 'Finish exam' }));
    await screen.findByText(/You finished the exam: 8 December 2026 11:40/);
    expect(api).toHaveBeenCalledWith('exams.finish', { params: { examId } });
    expect(screen.getByText(receiptA.submissionId)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(finishButton()).toBeNull();
  });

  it('shows the public test result only for the code and task that were run', async () => {
    open();
    vi.mocked(api).mockImplementation((() => Promise.resolve({ receipts: [] })) as typeof api);
    const tested: StudentTask = {
      ...taskA,
      publicTests: [{ id: crypto.randomUUID(), input: '1\n', expectedOutput: '42\n' }],
    };
    const { rerenderPage } = renderPage({
      ...detail,
      view: { schemaVersion: 1, tasks: [tested, taskB] },
    });
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));
    const rows = async () => {
      fireEvent.click(finishButton()!);
      const dialog = within(screen.getByRole('dialog'));
      const texts = (await dialog.findAllByRole('listitem')).map((row) => row.textContent);
      fireEvent.click(dialog.getByRole('button', { name: 'Back to the exam' }));
      return texts;
    };
    // runs the tests and waits for the overview to show their result
    const run = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));
      const verdict = await screen.findByText(/^(Passed|Failed)$/);
      const passed = verdict.textContent === 'Passed' ? 1 : 0;
      await vi.waitFor(async () => expect((await rows())[0]).toContain(`Tests: ${passed} of 1`));
      fireEvent.click(finishButton()!);
      const dialog = within(screen.getByRole('dialog'));
      const result = await dialog.findByText(`Tests: ${passed} of 1`);
      // a failed test shows its result in red (#198)
      expect(result.classList.contains('text-destructive')).toBe(passed === 0);
      fireEvent.click(dialog.getByRole('button', { name: 'Back to the exam' }));
    };

    const [first, second] = await rows();
    expect(first).toContain('Not checked');
    // a task without public tests says neither
    expect(second).not.toMatch(/Not checked|Tests:/);
    await run();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'print(1)' } });
    expect((await rows())[0]).toContain('Not checked');

    // the same code, run again, then a new version of the task
    await run();
    rerenderPage({
      ...detail,
      exam: { ...detail.exam, currentVersion: 4 },
      view: { schemaVersion: 1, tasks: [{ ...tested }, taskB] },
    });
    expect((await rows())[0]).toContain('Not checked');
  });

  it('keeps the overview open and says why finishing failed', async () => {
    open();
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'exams.finish'
        ? Promise.reject(new NetworkError('offline'))
        : Promise.resolve({ receipts: [] })) as typeof api);
    renderPage();
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));

    fireEvent.click(finishButton()!);
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findAllByRole('listitem');
    fireEvent.click(dialog.getByRole('button', { name: 'Finish exam' }));

    expect(await dialog.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/You finished the exam/)).toBeNull();
  });

  it('shows the finished page after a reload, without "you can submit again"', async () => {
    submissionsApi.mockResolvedValue({ receipts: [{ ...receiptA, version: 1 }] });
    renderPage({ ...detail, finishedAt });
    await screen.findByText(receiptA.submissionId);
    expect(screen.getByText(/You finished the exam/)).toBeTruthy();
    expect(screen.queryByText('This task changed. You can submit again.')).toBeNull();
  });

  it('shows no task-change banner after finishing', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage({ ...detail, finishedAt });
    await screen.findByText(/You finished the exam/);
    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;
    act(() =>
      onNotice!({
        id: 1,
        kind: 'task_changed',
        payload: { version: 4, note: 'Updated instructions.' },
        createdAt: openStatus.serverTime,
      }),
    );
    expect(screen.queryByText('The exam tasks have changed.')).toBeNull();
    expect(screen.queryByText('Updated instructions.')).toBeNull();
  });

  it('has no button in a practice exam', () => {
    open();
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage({ ...detail, exam: { ...detail.exam, practice: true, closesAt: null } });
    expect(finishButton()).toBeNull();
  });

  it('reloads the exam when a submission finds it closed for this student', async () => {
    open();
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'submissions.create'
        ? Promise.reject(new ApiClientError('EXAM_CLOSED', 409, 'finished'))
        : Promise.resolve({ receipts: [] })) as typeof api);
    const { invalidate } = renderPage();
    submitFrom(screen.getByRole('article'));
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['exam', examId] }));
  });

  it('keeps the overview open while finishing, so its answer is seen', async () => {
    open();
    let done: (value: { finishedAt: string }) => void = () => {};
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'exams.finish'
        ? new Promise<{ finishedAt: string }>((resolve) => (done = resolve))
        : Promise.resolve({ receipts: [] })) as typeof api);
    renderPage();
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));
    fireEvent.click(finishButton()!);
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findAllByRole('listitem');
    fireEvent.click(dialog.getByRole('button', { name: 'Finish exam' }));

    // the dialog put the focus on it, so it keeps that while it is off (Button)
    const back = dialog.getByRole('button', { name: 'Back to the exam' });
    await vi.waitFor(() => expect(back.getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(back);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => done({ finishedAt }));
    expect(await screen.findByText(/You finished the exam/)).toBeTruthy();
  });

  it('waits with finishing while a submission is on its way', async () => {
    open();
    let fail: (error: Error) => void = () => {};
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'submissions.create'
        ? new Promise((_, reject) => (fail = reject))
        : Promise.resolve({ receipts: [] })) as typeof api);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPage();
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));

    submitFrom(screen.getByRole('article'));
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', true));
    await act(async () => fail(new ApiClientError('CONFLICT', 409, 'refused')));
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));
  });

  it('shows no unsubmitted changes for a task whose code was submitted', async () => {
    open();
    const sent = { ...receiptA, sha256: await sha256Hex('print(1)') };
    vi.mocked(api).mockImplementation((() => Promise.resolve({ receipts: [sent] })) as typeof api);
    renderPage();
    await screen.findByText(sent.submissionId);
    const editor = screen.getByRole('textbox', { name: 'Your code' });
    const firstRow = async () => {
      fireEvent.click(finishButton()!);
      const rows = await within(screen.getByRole('dialog')).findAllByRole('listitem');
      const text = rows[0]!.textContent;
      fireEvent.click(screen.getByRole('button', { name: 'Back to the exam' }));
      return text;
    };

    fireEvent.change(editor, { target: { value: 'print(1)' } });
    expect(await firstRow()).not.toContain('Unsubmitted changes');
    fireEvent.change(editor, { target: { value: 'print(2)' } });
    expect(await firstRow()).toContain('Unsubmitted changes');
  });

  it('forgets the code saved in the browser once the student has finished', async () => {
    open();
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(key === 'exams.finish' ? { finishedAt } : { receipts: [] })) as typeof api);
    localStorage.setItem(savedCodeKey(examId, taskB.id, studentA.id), 'print("saved")');
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(1)' },
    });
    await vi.waitFor(() => expect(finishButton()).toHaveProperty('disabled', false));
    fireEvent.click(finishButton()!);
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findAllByRole('listitem');
    fireEvent.click(dialog.getByRole('button', { name: 'Finish exam' }));
    await screen.findByText(/You finished the exam/);

    // task A's code is saved when its panel goes away, and must not stay
    expect(localStorage.getItem(savedCodeKey(examId, taskA.id, studentA.id))).toBeNull();
    expect(localStorage.getItem(savedCodeKey(examId, taskB.id, studentA.id))).toBeNull();
  });
});

describe('StudentExamPage, late work (S31)', () => {
  const late = { ...receiptA, late: true };

  it.each([
    [undefined, "Waiting for the professor's decision."],
    ['accepted', 'Your late submission was accepted.'],
    ['rejected', 'Your late submission was rejected.'],
  ] as const)('shows the decision %s after a reload', async (decision, text) => {
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(
        key === 'exams.status'
          ? {
              ...openStatus,
              state: 'closed',
              notices: decision
                ? [
                    {
                      id: 1,
                      createdAt: openStatus.serverTime,
                      kind: 'late_decision',
                      payload: { submissionId: late.submissionId, taskId: taskA.id, decision },
                    },
                  ]
                : [],
            }
          : { receipts: [late] },
      )) as typeof api);
    renderPage();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(api).toHaveBeenCalledWith('exams.status', {
      params: { examId },
      query: { since: 0 },
    });
  });

  it('shows a decision that arrives while the page is open', async () => {
    let decision: 'accepted' | null = null;
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(
        key === 'exams.status'
          ? {
              ...openStatus,
              state: 'closed',
              notices: decision
                ? [
                    {
                      id: 1,
                      createdAt: openStatus.serverTime,
                      kind: 'late_decision',
                      payload: { submissionId: late.submissionId, taskId: taskA.id, decision },
                    },
                  ]
                : [],
            }
          : { receipts: [late] },
      )) as typeof api);
    renderPage();
    expect(await screen.findByText("Waiting for the professor's decision.")).toBeTruthy();

    decision = 'accepted';
    const onNotice = vi.mocked(useExamStatus).mock.calls.at(-1)?.[1]?.onNotice;
    act(() =>
      onNotice!({
        id: 1,
        createdAt: openStatus.serverTime,
        kind: 'late_decision',
        payload: { submissionId: late.submissionId, taskId: taskA.id, decision: 'accepted' },
      }),
    );
    expect(await screen.findByText('Your late submission was accepted.')).toBeTruthy();
  });

  it('gives a decision only to a late submission', async () => {
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(
        key === 'exams.status'
          ? { ...openStatus, state: 'closed', notices: [] }
          : { receipts: [late, receiptBNew] },
      )) as typeof api);
    renderPage();
    expect(
      await within(screen.getByRole('article')).findByText("Waiting for the professor's decision."),
    ).toBeTruthy();
    nextTask();
    expect(
      within(screen.getByRole('article')).queryByText("Waiting for the professor's decision."),
    ).toBeNull();
  });

  it('says which part failed when the decisions cannot be loaded', async () => {
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'exams.status'
        ? Promise.reject(new NetworkError('offline'))
        : Promise.resolve({ receipts: [late] })) as typeof api);
    renderPage();
    expect(
      await screen.findByText(
        "The professor's decisions on late submissions couldn't be loaded. Reload to see them.",
      ),
    ).toBeTruthy();
  });
});

describe('StudentExamPage, saved code (S14) and practice (S11)', () => {
  it('brings saved code back after a reload, for this user only', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    localStorage.setItem(savedCodeKey(examId, taskA.id, studentA.id), 'print("saved")');
    localStorage.setItem(savedCodeKey(examId, taskB.id, studentB.id), 'print("not mine")');
    renderPage();
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'print("saved")');
    nextTask();
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'print(42)');
  });

  it("doesn't write the loaded code back over what another tab saved since", () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    const key = savedCodeKey(examId, taskA.id, studentA.id);
    localStorage.setItem(key, 'print("saved")');
    renderPage();
    localStorage.setItem(key, 'print("newer")');
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(key)).toBe('print("newer")');
  });

  it('marks a practice exam on the task', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage({ ...detail, exam: { ...detail.exam, practice: true, closesAt: null } });
    expect(within(screen.getByRole('article')).getByText('Practice')).toBeTruthy();
  });

  it('says on the page when the code could not be saved', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(1)' },
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(screen.getByRole('alert').textContent).toMatch(/not being saved in this browser/);
    expect(within(screen.getByRole('article')).getByText('Autosave is not working')).toBeTruthy();
  });

  it("keeps the banner on another task while one task's code isn't saved", () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your code' }), {
      target: { value: 'print(1)' },
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    nextTask();
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      expect.stringMatching(/not being saved in this browser/),
    ]);

    // the first task's next save works
    setItem.mockRestore();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts an uploaded file into its own task and submits it', async () => {
    submissionsApi.mockResolvedValueOnce({ receipts: [] });
    vi.mocked(api<'submissions.create'>).mockResolvedValueOnce(receiptA);
    submissionsApi.mockResolvedValue({ receipts: [] });
    renderPage();
    const article = screen.getByRole('article');
    const chosen = Object.assign(new File([], 'a.txt'), {
      text: () => Promise.resolve('print(9)'),
    });
    fireEvent.change(article.querySelector('input[type=file]')!, { target: { files: [chosen] } });
    // it replaces the starter code
    fireEvent.click(await screen.findByRole('button', { name: 'Replace code' }));
    expect(screen.getByRole('textbox', { name: 'Your code' })).toHaveProperty('value', 'print(9)');

    submitFrom(article);
    await screen.findByRole('dialog', { name: 'Submitted at 11:15' });
    expect(api).toHaveBeenCalledWith(
      'submissions.create',
      expect.objectContaining({ body: expect.objectContaining({ code: 'print(9)' }) }),
    );
  });
});

describe('StudentExamPage, the language of a task (S55)', () => {
  const open = (task: StudentTask) => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    return renderPage({ ...detail, view: { schemaVersion: 1, tasks: [task] } });
  };
  const hint = /Write SQL queries \(SQLite\)/;
  const input = 'CREATE TABLE t(a TEXT DEFAULT "x\'y");';
  const publicTests = [{ id: crypto.randomUUID(), input, expectedOutput: 'a|NULL' }];

  it('names SQL, says where the tables are, and quotes only the text in the rows', async () => {
    open({ ...makeTask('Averages'), language: 'sql', publicTests });
    expect(await screen.findByText('SQL')).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    // the hint is one article and the test another
    const shown = screen
      .getAllByRole('article')
      .map((one) => one.textContent)
      .join();
    expect(shown).toContain(input);
    expect(shown).toContain("'a'|NULL");
    expect(screen.getByRole('textbox').dataset.language).toBe('sql');
  });

  it('says nothing about the language of a Python task', async () => {
    open({ ...makeTask('Sum'), publicTests });
    expect(await screen.findByText('"a|NULL"')).toBeTruthy();
    expect(screen.queryByText('Python')).toBeNull();
    expect(screen.queryByText(hint)).toBeNull();
  });
});
