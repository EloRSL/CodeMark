// @vitest-environment jsdom
import type { ExamStatus, MyResults, Notice } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
vi.mock('@/components/ui/app-header', () => ({
  HeaderSlot: ({ back }: { back?: string }) => <a href={back}>back</a>,
}));
vi.mock('@/lib/editor', () => ({
  CodeEditor: ({
    value,
    language,
    label,
  }: {
    value: string;
    language?: string;
    label?: string;
  }) => (
    <pre data-testid="code" data-language={language} aria-label={label}>
      {value}
    </pre>
  ),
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
  grading: [],
  tasks: [],
  total: 0,
  max: 0,
  percent: 0,
  grade: null,
};
const released: MyResults = {
  released: true,
  grading: [],
  tasks: [
    {
      taskId: id('a1'),
      title: 'Sum of digits',
      removed: false,
      keepAsBonus: false,
      check: { passed: 2, total: 3 },
      code: 'print(1)\n',
      criteria: [
        {
          criterionId: id('c1'),
          name: 'Uses a loop over the digits',
          kind: 'ai',
          maxPoints: 2,
          removed: false,
          keepAsBonus: false,
          points: 1.5,
          reason: 'The loop is right.',
          comment: 'Negative numbers are scored separately.',
        },
        {
          criterionId: id('c2'),
          name: 'Runs',
          kind: 'runs',
          maxPoints: 3,
          removed: false,
          keepAsBonus: false,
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
      check: { passed: 1, total: 4 },
      code: 'print(2)\n',
      criteria: [
        {
          criterionId: id('c3'),
          name: 'Reads the input once',
          kind: 'ai',
          maxPoints: 1,
          removed: false,
          keepAsBonus: false,
          points: 0.5,
          reason: 'Reads it twice.',
          comment: 'Store the first read.',
        },
      ],
    },
    {
      taskId: id('a3'),
      title: 'Removed task',
      removed: true,
      keepAsBonus: false,
      check: null,
      code: null,
      criteria: [],
    },
  ],
  total: 1.5,
  max: 5,
  percent: 30,
  grade: 5,
};

function renderPage(path = `/exams/${EXAM}/results`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/exams/:examId/results/:taskId?" element={<ResultsPage />} />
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

/** The reads of the results; the page also reads the exam, for its name. */
const reads = () => apiMock.mock.calls.filter(([key]) => key === 'review.myResults');

describe('ResultsPage', () => {
  it('says the results are not released yet, without a grade', async () => {
    apiMock.mockResolvedValue(notReleased);
    renderPage();
    expect(await screen.findByText('results.notReleased')).toBeTruthy();
    expect(screen.queryByText(/^results\.grade/)).toBeNull();
    expect(document.title).toMatch(/^results\.title · /);
    expect(apiMock).toHaveBeenCalledWith('review.myResults', { params: { examId: EXAM } });
  });

  it('shows the grade, the total, and each task with its check result and criteria', async () => {
    apiMock.mockResolvedValue(released);
    renderPage();

    expect(await screen.findByText('results.label')).toBeTruthy();
    expect(screen.getByText('results.grade {"grade":5}')).toBeTruthy();
    expect(screen.getByText('results.total {"total":1.5,"max":5,"percent":30}')).toBeTruthy();

    // Each task's notes, check result and rows (criterion, points, reason, comment).
    const task = (title: string) => {
      const section = within(screen.getByRole('heading', { name: title }).closest('section')!);
      return {
        notes: section.getAllByRole('paragraph').map((p) => p.textContent),
        rows: section
          .queryAllByRole('row')
          .slice(1)
          .map((row) =>
            within(row)
              .getAllByRole('cell')
              .map((cell) => cell.textContent),
          ),
      };
    };
    expect(task('Sum of digits')).toEqual({
      notes: ['results.check {"passed":2,"total":3}'],
      rows: [
        [
          'Uses a loop over the digits',
          'results.points {"points":1.5,"max":2}',
          'The loop is right.',
          'Negative numbers are scored separately.',
        ],
        ['Runs', 'results.noPoints', '—', ''], // no released points: not confirmed, or never coming
      ],
    });
    expect(task('Bonus task')).toEqual({
      notes: ['results.bonus', 'results.check {"passed":1,"total":4}'],
      rows: [
        [
          'Reads the input once',
          'results.points {"points":0.5,"max":1}',
          'Reads it twice.',
          'Store the first read.',
        ],
      ],
    });
    expect(task('Removed task')).toEqual({
      notes: ['results.removed', 'results.checkMissing'],
      rows: [],
    });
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
    await waitFor(() => expect(reads()).toHaveLength(3));
  });

  it('loads the results again when the poll says released but they were read before', async () => {
    apiMock.mockResolvedValueOnce(notReleased).mockResolvedValue(released);
    statusResult.status = { state: 'released' };
    renderPage();
    expect(await screen.findByText('results.label')).toBeTruthy();
    expect(reads()).toHaveLength(2);
  });

  it('keeps the results on screen when a reload fails', async () => {
    apiMock
      .mockResolvedValueOnce(released)
      .mockRejectedValue(new ApiClientError('INTERNAL', 500, 'down'));
    renderPage();
    await screen.findByText('results.label');

    const notice = { id: 1, kind: 'grade_changed', payload: {}, createdAt: '' } as Notice;
    act(() => statusOptions.at(-1)!.onNotice!(notice));
    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getByText('results.grade {"grade":5}')).toBeTruthy();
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

  it('opens one task with its code, points and criteria, from the card that has code', async () => {
    apiMock.mockResolvedValue(released);
    renderPage(`/exams/${EXAM}/results`);
    const link = await screen.findByRole('link', { name: /results\.code.*Sum of digits/ });
    expect(link.getAttribute('href')).toBe(`/exams/${EXAM}/results/${id('a1')}`);
    cleanup();

    apiMock.mockImplementation(async (key: string) =>
      key === 'exams.get' ? { exam: { title: 'Programming 1' } } : released,
    );
    renderPage(`/exams/${EXAM}/results/${id('a1')}`);
    expect((await screen.findByTestId('code')).textContent).toBe('print(1)\n');
    // the exam's title next to the task number (#198)
    expect(await screen.findByText(/Programming 1 · student\.task/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sum of digits');
    expect(document.title).toMatch(/^Sum of digits · /);
    expect(screen.getByTestId('code').getAttribute('aria-label')).toBe('results.submittedCode');
    expect(screen.getByRole('link', { name: 'back' }).getAttribute('href')).toBe(
      `/exams/${EXAM}/results`,
    );
    expect(screen.getByTestId('code').dataset.language).toBeUndefined();
    cleanup();

    const view = { tasks: [{ id: id('a2') }, { id: id('a1'), language: 'sql' }] };
    apiMock.mockImplementation(async (key: string) =>
      key === 'exams.get' ? { role: 'student', exam: { title: 'Programming 1' }, view } : released,
    );
    renderPage(`/exams/${EXAM}/results/${id('a1')}`);
    await waitFor(() => expect(screen.getByTestId('code').dataset.language).toBe('sql'));
    // one criterion has no points yet, so the task has none either: the task and that criterion
    expect(screen.getAllByText('results.noPoints')).toHaveLength(2);
    cleanup();

    renderPage(`/exams/${EXAM}/results/${id('a2')}`);
    // the task's total and its one criterion
    expect(await screen.findAllByText('results.points {"points":0.5,"max":1}')).toHaveLength(2);
  });

  it.each([
    ['removed without bonus and never confirmed', { points: null }, 1.5, 2],
    ['removed without bonus after its confirm', { points: 3 }, 1.5, 2],
    ['kept as a bonus', { points: 3, keepAsBonus: true }, 4.5, 2],
  ])(
    "counts a criterion %s as the grade does in the task's points (S50)",
    async (_, fields, points, max) => {
      const [task] = released.tasks;
      const [loop, runs] = task!.criteria;
      const criteria = [loop!, { ...runs!, removed: true, ...fields }];
      apiMock.mockImplementation(async (key: string) =>
        key === 'exams.get'
          ? { exam: { title: 'Programming 1' } }
          : { ...released, tasks: [{ ...task!, criteria }] },
      );
      renderPage(`/exams/${EXAM}/results/${id('a1')}`);
      const heading = await screen.findByText(`results.points {"points":${points},"max":${max}}`, {
        selector: 'p',
      });
      expect(heading).toBeTruthy();
    },
  );

  it('marks a removed criterion, and a task with none left as removed (S50)', async () => {
    const [task] = released.tasks;
    const [loop, runs] = task!.criteria;
    const gone = { removed: true, keepAsBonus: false };
    const bonus = { removed: true, keepAsBonus: true };
    apiMock.mockResolvedValue({
      ...released,
      tasks: [
        {
          ...task!,
          criteria: [
            { ...loop!, ...bonus },
            { ...runs!, ...gone },
          ],
        },
        { ...task!, taskId: id('a2'), title: 'None left', criteria: [{ ...loop!, ...gone }] },
      ],
    });
    renderPage();
    const section = async (title: string) =>
      within((await screen.findByRole('heading', { name: title })).closest('section')!);

    const first = await section('Sum of digits');
    expect(first.getByText('results.criterionBonus')).toBeTruthy();
    expect(first.getByText('results.criterionRemoved')).toBeTruthy();
    expect(first.queryByText('results.removed')).toBeNull();
    expect(first.queryByText('results.bonus')).toBeNull();
    const second = await section('None left');
    expect(second.getByText('results.removed')).toBeTruthy();
    expect(second.getByText('results.criterionRemoved')).toBeTruthy();
  });

  it.each([
    ['a bonus criterion of a task removed without bonus', false, true],
    ['the only criterion, removed, of a task kept as a bonus', true, false],
  ])('says no points count for %s (S50)', async (_, taskBonus, criterionBonus) => {
    const [task] = released.tasks;
    const criterion = { ...task!.criteria[0]!, removed: true, keepAsBonus: criterionBonus };
    apiMock.mockResolvedValue({
      ...released,
      tasks: [{ ...task!, removed: true, keepAsBonus: taskBonus, criteria: [criterion] }],
    });
    renderPage();
    expect(await screen.findByText('results.removed')).toBeTruthy();
    expect(screen.getByText('results.criterionRemoved')).toBeTruthy();
    expect(screen.queryByText(/bonus/i)).toBeNull();
  });

  it('says a task in the address is unknown, and its links still open the right task', async () => {
    apiMock.mockResolvedValue(released);
    renderPage(`/exams/${EXAM}/results/${id('a9')}`);
    expect(await screen.findByText('errors.NOT_FOUND')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /results\.code.*Sum of digits/ }).getAttribute('href'),
    ).toBe(`/exams/${EXAM}/results/${id('a1')}`);
  });
});
