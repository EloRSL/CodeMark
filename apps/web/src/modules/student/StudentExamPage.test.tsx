// @vitest-environment jsdom
import {
  LIMITS,
  type ExamForStudent,
  type ExamStatus,
  type Receipt,
  type StudentTask,
} from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import '../../i18n';
import { api, NetworkError } from '@/lib/api';
import { StudentExamPage } from './StudentExamPage';

import { useCountdown } from './useCountdown';

vi.mock('./useCountdown', () => ({
  useCountdown: vi.fn(),
}));

vi.mock('@/lib/api', { spy: true });

const { examStatus } = vi.hoisted(() => ({
  examStatus: { current: null as Partial<ExamStatus> | null },
}));

vi.mock('@/lib/status', () => ({
  useExamStatus: () => ({
    status: examStatus.current,
    serverOffsetMs: 0,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock('@/lib/editor/CodeEditor', () => ({
  CodeEditor: () => null,
}));

const examId = crypto.randomUUID();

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

function renderPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  render(
    <QueryClientProvider client={client}>
      <StudentExamPage detail={detail} />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  examStatus.current = null;
  vi.mocked(useCountdown).mockReturnValue(null);
  vi.stubEnv('TZ', 'UTC');
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('StudentExamPage', () => {
  it('links to the results once they are released, and not before', async () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    const renderIn = (state: 'closed' | 'released') => {
      examStatus.current = { state, closesAt: detail.exam.closesAt };
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[`/exams/${examId}`]}>
            <Routes>
              <Route path="/exams/:examId" element={<StudentExamPage detail={detail} />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    };

    renderIn('closed');
    expect(await screen.findByText('Task A')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See your results' })).toBeNull();
    cleanup();

    renderIn('released');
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

    const [panelA, panelB] = screen.getAllByRole('article');

    expect(within(panelA!).getByText('Task A')).toBeTruthy();
    expect(within(panelA!).getByText(receiptA.submissionId)).toBeTruthy();
    expect(within(panelA!).getByText('Submitted at 11:15')).toBeTruthy();

    expect(within(panelB!).getByText('Task B')).toBeTruthy();
    expect(within(panelB!).getByText(receiptBNew.submissionId)).toBeTruthy();
    expect(within(panelB!).getByText('Submitted at 11:30')).toBeTruthy();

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

    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderPage();

    const panelB = screen.getAllByRole('article')[1]!;

    fireEvent.click(within(panelB).getByRole('button', { name: 'Submit for grading' }));

    await screen.findByText(receiptBNew.submissionId);

    expect(api).toHaveBeenCalledWith('submissions.create', {
      params: { examId, taskId: taskB.id },
      body: {
        code: 'print(42)',
        version: 3,
        retryKey: expect.any(String),
      },
    });
  });
  it('warns about a late submission when the countdown reaches zero', () => {
    submissionsApi.mockResolvedValue({ receipts: [] });
    vi.mocked(useCountdown).mockReturnValue(0);
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderPage();

    expect(screen.getByText('00:00:00')).toBeTruthy();
    expect(screen.getByText('Time is up')).toBeTruthy();

    const panel = screen.getAllByRole('article')[0]!;

    fireEvent.click(within(panel).getByRole('button', { name: 'Submit for grading' }));

    expect(window.confirm).toHaveBeenCalledWith(
      'Time is up. Your submission may be marked late. Are you sure you want to submit your code for grading?',
    );
  });
});
