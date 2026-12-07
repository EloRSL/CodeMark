// @vitest-environment jsdom
import type { ExamStatus, MyResults, Notice } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
import { ResultsPage } from './ResultsPage';

const { apiMock, statusOptions, statusResult } = vi.hoisted(() => ({
  apiMock: vi.fn(),
  statusOptions: [] as { onNotice?: (notice: Notice) => void }[],
  statusResult: { status: null as Partial<ExamStatus> | null, error: null as Error | null },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: object) => (options ? `${key} ${JSON.stringify(options)}` : key),
  }),
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));
vi.mock('@/lib/status', () => ({
  useExamStatus: (_examId: string, options: { onNotice?: (notice: Notice) => void }) => {
    statusOptions.push(options);
    return { ...statusResult, serverOffsetMs: 0, refresh: () => {} };
  },
}));

const EXAM = '00000000-0000-4000-8000-0000000000e1';
const id = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;

const notReleased: MyResults = {
  released: false,
  tasks: [],
  total: 0,
  max: 0,
  percent: 0,
  grade: null,
};
const released: MyResults = {
  released: true,
  tasks: [
    {
      taskId: id('a1'),
      title: 'Sum of digits',
      removed: false,
      keepAsBonus: false,
      check: { passed: 2, total: 3 },
      criteria: [
        {
          criterionId: id('c1'),
          name: 'Uses a loop over the digits',
          kind: 'ai',
          maxPoints: 2,
          points: 1.5,
          reason: 'The loop is right.',
          comment: 'Negative numbers are scored separately.',
        },
        {
          criterionId: id('c2'),
          name: 'Runs',
          kind: 'runs',
          maxPoints: 3,
          points: null,
          reason: null,
          comment: null,
        },
      ],
    },
    {
      taskId: id('a2'),
      title: 'Bonus task',
      removed: true,
      keepAsBonus: true,
      check: null,
      criteria: [],
    },
    {
      taskId: id('a3'),
      title: 'Removed task',
      removed: true,
      keepAsBonus: false,
      check: null,
      criteria: [],
    },
  ],
  total: 1.5,
  max: 5,
  percent: 30,
  grade: 5,
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/exams/${EXAM}/results`]}>
        <Routes>
          <Route path="/exams/:examId/results" element={<ResultsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());
beforeEach(() => {
  apiMock.mockReset();
  statusOptions.length = 0;
  statusResult.status = null;
  statusResult.error = null;
});

describe('ResultsPage', () => {
  it('says the results are not released yet, without a grade', async () => {
    apiMock.mockResolvedValue(notReleased);
    renderPage();
    expect(await screen.findByText('results.notReleased')).toBeTruthy();
    expect(screen.queryByText(/^results\.grade/)).toBeNull();
    expect(apiMock).toHaveBeenCalledWith('review.myResults', { params: { examId: EXAM } });
  });

  it('shows the grade, the total, and each task with its check result and criteria', async () => {
    apiMock.mockResolvedValue(released);
    renderPage();

    expect(await screen.findByText('results.label')).toBeTruthy();
    expect(screen.getByText('results.grade {"grade":5}')).toBeTruthy();
    expect(screen.getByText('results.total {"total":1.5,"max":5,"percent":30}')).toBeTruthy();
    expect(screen.getByText('results.check {"passed":2,"total":3}')).toBeTruthy();
    expect(screen.getByText('results.points {"points":1.5,"max":2}')).toBeTruthy();
    expect(screen.getByText('The loop is right.')).toBeTruthy();
    expect(screen.getByText('Negative numbers are scored separately.')).toBeTruthy();
    expect(screen.getByText('results.notYet')).toBeTruthy(); // "Runs" isn't released yet
    expect(screen.getByText('results.bonus')).toBeTruthy();
    expect(screen.getByText('results.removed')).toBeTruthy();
    expect(screen.getAllByText('results.checkMissing')).toHaveLength(2);
  });

  it('loads the results again on each notice', async () => {
    apiMock.mockResolvedValueOnce(notReleased).mockResolvedValue(released);
    renderPage();
    await screen.findByText('results.notReleased');

    const notice = (kind: Notice['kind']) =>
      ({ id: 1, kind, payload: {}, createdAt: '2026-12-02T09:00:00.000Z' }) as Notice;
    act(() => statusOptions.at(-1)!.onNotice!(notice('results_released')));
    expect(await screen.findByText('results.label')).toBeTruthy();

    act(() => statusOptions.at(-1)!.onNotice!(notice('late_decision')));
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(3));
  });

  it('loads the results again when the poll says released but they were read before', async () => {
    apiMock.mockResolvedValueOnce(notReleased).mockResolvedValue(released);
    statusResult.status = { state: 'released' };
    renderPage();
    expect(await screen.findByText('results.label')).toBeTruthy();
    expect(apiMock).toHaveBeenCalledTimes(2);
  });

  it('shows a failed read, and a failed poll with the results it has', async () => {
    apiMock
      .mockRejectedValueOnce(new ApiClientError('NOT_FOUND', 404, 'no'))
      .mockResolvedValue(released);
    renderPage();
    expect(await screen.findByText('errors.NOT_FOUND')).toBeTruthy();
    cleanup();

    statusResult.error = new ApiClientError('INTERNAL', 500, 'down');
    renderPage();
    expect(await screen.findByText('results.label')).toBeTruthy();
    expect(screen.getByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getByText('student.statusOutdated')).toBeTruthy();
  });
});
