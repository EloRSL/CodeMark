// @vitest-environment jsdom
import {
  DEFAULT_SETTINGS,
  type ExamForProfessor,
  type ReviewQueue,
  type SubmissionReview,
} from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
import type { CodeEditorProps } from '@/lib/editor';
import { ReviewLayout, ReviewPage } from './ReviewPage';
import { SubmissionReviewPage } from './SubmissionReviewPage';

const { apiMock, checkMounts } = vi.hoisted(() => ({
  apiMock: vi.fn(),
  checkMounts: { count: 0 },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: object) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));
vi.mock('@/modules/submissions/HiddenTestCheck', async () => {
  const { useEffect } = await import('react');
  return {
    HiddenTestCheck: ({ examId, onDone }: { examId: string; onDone?: () => void }) => {
      // Each mount starts the check again, so the test counts them.
      useEffect(() => {
        checkMounts.count += 1;
      }, []);
      return <button onClick={onDone}>hidden-test check of {examId}</button>;
    },
  };
});
vi.mock('@/modules/grading', () => ({
  AiStatusPanel: ({ examId }: { examId: string }) => <p>AI status of {examId}</p>,
}));
vi.mock('@/lib/editor', () => ({
  CodeEditor: ({ value, highlightLines }: CodeEditorProps) => (
    <pre data-testid="code" data-lines={highlightLines?.join()}>
      {value}
    </pre>
  ),
}));

const EXAM = '00000000-0000-4000-8000-0000000000e1';
const TASK = '00000000-0000-4000-8000-0000000000a1';
const TASK2 = '00000000-0000-4000-8000-0000000000a2';
const id = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;
const [S0, S1, S2] = [id('50'), id('51'), id('52')] as const;
const [C1, C2, C3] = [id('c1'), id('c2'), id('c3')] as const;
const [R1, R2] = [id('d1'), id('d2')] as const;

function exam(state: ExamForProfessor['exam']['state']): ExamForProfessor {
  return {
    role: 'professor',
    exam: {
      id: EXAM,
      title: 'Digits exam',
      state,
      opensAt: '2026-12-01T10:00:00.000Z',
      closesAt: '2026-12-01T11:00:00.000Z',
      currentVersion: 1,
      role: 'professor',
      practice: false,
    },
    joinCode: 'JOIN',
    settings: DEFAULT_SETTINGS,
    draft: { schemaVersion: 1, tasks: [] },
    finalVersionTasks: [
      { id: TASK, title: 'Digits' },
      { id: TASK2, title: 'Sums' },
    ],
    versions: [],
    adjustments: [],
  };
}

const item = (
  submissionId: string,
  studentName: string,
  fields: Partial<ReviewQueue['items'][number]> = {},
): ReviewQueue['items'][number] => ({
  submissionId,
  taskId: TASK,
  studentName,
  enrolmentNo: '63240001',
  late: false,
  checked: true,
  ai: 'done',
  confirmed: 0,
  criteria: 3,
  disagrees: false,
  rounds: 0,
  ...fields,
});
// The two rows differ in every field, so a value shown in the wrong row fails a test.
const firstPage: ReviewQueue = {
  items: [
    item(S0, 'Ana'),
    item(S1, 'Bor', {
      taskId: TASK2,
      enrolmentNo: '63240002',
      late: true,
      checked: false,
      ai: 'manual',
      confirmed: 2,
      criteria: 4,
    }),
  ],
  nextCursor: 'page-2',
  notChecked: 1,
};

const review: SubmissionReview = {
  submission: {
    submissionId: S1,
    taskId: TASK,
    version: 1,
    sha256: 'a'.repeat(64),
    arrivedAt: '2026-12-01T10:11:00.000Z',
    late: false,
    code: 'n = int(input())\nprint(n)\nprint(n)',
    studentName: 'Bor',
    enrolmentNo: '63240002',
  },
  task: {
    id: TASK,
    title: 'Digits',
    instructions: '',
    tips: '',
    starterCode: '',
    timeLimitMs: 2000,
    criteria: [
      { id: C1, name: 'Uses a loop', description: '', maxPoints: 2, kind: 'ai' },
      { id: C2, name: 'Handles negatives', description: '', maxPoints: 1, kind: 'ai' },
      { id: C3, name: 'Runs', description: '', maxPoints: 3, kind: 'runs' },
    ],
    tests: [],
  },
  check: { version: 1, passed: 2, total: 3, tests: [] },
  scoreRecords: [
    {
      id: R1,
      submissionId: S1,
      criterionId: C1,
      state: 'suggested',
      points: null,
      suggestion: {
        points: 1,
        reason: 'The loop skips the last digit.',
        quotes: [
          { line: 2, text: 'print(n)' },
          { line: 3, text: 'print(n)' },
        ],
        source: 'ai',
        flagged: true,
      },
      newSuggestion: false,
      comment: null,
      confirmedAt: null,
      releasedAt: null,
    },
    {
      id: R2,
      submissionId: S1,
      criterionId: C2,
      state: 'confirmed',
      points: 0.5,
      suggestion: null,
      newSuggestion: true,
      comment: 'Half',
      confirmedAt: '2026-12-01T12:00:00.000Z',
      releasedAt: null,
    },
  ],
  history: [],
  rounds: [],
  disagreeing: [],
};

// The routes as App.tsx has them.
function renderAt(entry: string | { pathname: string; state: unknown }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/exams/:examId/review" element={<ReviewLayout />}>
            <Route index element={<ReviewPage />} />
            <Route path=":submissionId" element={<SubmissionReviewPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const callsOf = (key: string) =>
  apiMock.mock.calls.filter(([called]) => called === key).map(([, args]) => args);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  apiMock.mockReset();
  checkMounts.count = 0;
});

describe('ReviewPage', () => {
  beforeEach(() => {
    apiMock.mockImplementation((key: string, args: { query?: { cursor?: string } }) => {
      if (key === 'exams.get') return Promise.resolve(exam('closed'));
      if (key === 'review.queue')
        return Promise.resolve(
          args.query?.cursor
            ? { items: [item(S2, 'Cvetka')], nextCursor: null, notChecked: 1 }
            : firstPage,
        );
      throw new Error(`unexpected ${key}`);
    });
  });

  it('lists the queue with task titles and links that carry the page for Next', async () => {
    renderAt(`/exams/${EXAM}/review`);

    expect((await screen.findByRole('link', { name: 'Ana' })).getAttribute('href')).toBe(
      `/exams/${EXAM}/review/${S0}`,
    );
    const cells = (name: string) =>
      within(screen.getByRole('link', { name }).closest('tr')!)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(cells('Ana')).toEqual([
      'Ana 63240001',
      'Digits',
      'review.checked',
      'review.ai.done',
      'review.confirmedCount {"confirmed":0,"criteria":3}',
    ]);
    expect(cells('Bor')).toEqual([
      'Bor 63240002review.late',
      'Sums',
      'review.notCheckedYet',
      'review.ai.manual',
      'review.confirmedCount {"confirmed":2,"criteria":4}',
    ]);
    expect(screen.getByRole('button', { name: `hidden-test check of ${EXAM}` })).toBeTruthy();
    expect(screen.getByText(`AI status of ${EXAM}`)).toBeTruthy();
    expect(callsOf('review.queue')).toEqual([
      { params: { examId: EXAM }, query: { filter: 'needs-review', cursor: undefined } },
    ]);
  });

  it('opens a submission with Next to the following one of the page', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission' ? Promise.resolve(review) : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('link', { name: 'Ana' }));
    expect(await screen.findByRole('button', { name: 'review.next' })).toBeTruthy();
    expect(callsOf('review.submission')).toEqual([{ params: { submissionId: S0 } }]);

    // The check goes on while the professor reviews, and its results reload the submission.
    expect(checkMounts.count).toBe(1);
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    fireEvent.click(screen.getByRole('button', { name: `hidden-test check of ${EXAM}` }));
    await waitFor(() => expect(callsOf('review.submission')).toHaveLength(2));
    // It also queues grading jobs, so the AI status reloads.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['grading.aiStatus', EXAM] });
    invalidate.mockRestore();
  });

  it('shows a student no queue and runs no check', async () => {
    apiMock.mockImplementation(() => Promise.resolve({ ...exam('closed'), role: 'student' }));
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('errors.FORBIDDEN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /hidden-test check/ })).toBeNull();
    expect(screen.queryByText(/AI status/)).toBeNull();
    expect(callsOf('review.queue')).toEqual([]);
  });

  it('asks for the chosen filter and steps through the pages with the cursor', async () => {
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: 'exams.nextPage' }));
    expect(await screen.findByRole('link', { name: 'Cvetka' })).toBeTruthy();
    expect(callsOf('review.queue').at(-1)).toMatchObject({ query: { cursor: 'page-2' } });

    fireEvent.click(screen.getByRole('button', { name: 'exams.previousPage' }));
    expect(await screen.findByRole('link', { name: 'Ana' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'exams.nextPage' }));
    await screen.findByRole('link', { name: 'Cvetka' });
    fireEvent.click(screen.getByRole('tab', { name: 'review.filters.all' }));
    // A new filter starts again from its first page.
    await waitFor(() =>
      expect(callsOf('review.queue').at(-1)).toEqual({
        params: { examId: EXAM },
        query: { filter: 'all', cursor: undefined },
      }),
    );
    expect(screen.getByRole('tab', { name: 'review.filters.all' }).ariaSelected).toBe('true');
  });

  it('shows the not-ready counts when the release fails, and the time when it succeeds', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValue(true));
    const base = apiMock.getMockImplementation()!;
    let ready = false;
    apiMock.mockImplementation((key: string, args: unknown) => {
      if (key === 'exams.get' && callsOf('review.release').length === 2)
        return Promise.resolve(exam('released'));
      if (key !== 'review.release') return base(key, args);
      if (ready) return Promise.resolve({ releasedAt: '2026-12-02T09:00:00.000Z' });
      return Promise.reject(
        new ApiClientError('RELEASE_NOT_READY', 409, 'not ready', {
          notChecked: 1,
          notConfirmed: 2,
        }),
      );
    });
    renderAt(`/exams/${EXAM}/review`);
    const release = await screen.findByRole('button', { name: 'review.release' });

    fireEvent.click(release); // the professor cancels the confirmation
    expect(callsOf('review.release')).toHaveLength(0);

    fireEvent.click(release);
    expect(
      await screen.findByText('review.notReady {"notChecked":1,"notConfirmed":2}'),
    ).toBeTruthy();

    ready = true;
    fireEvent.click(release);
    // 09:00 UTC is 10:00 in Ljubljana.
    expect(
      await screen.findByText('review.releasedAt {"time":"12/2/2026, 10:00:00 AM"}'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'review.release' })).toBeNull(),
    );
    expect(screen.queryByText(/^review\.notReady/)).toBeNull();
    expect(screen.queryByText('review.released')).toBeNull();
    expect(callsOf('review.release')).toEqual([
      { params: { examId: EXAM } },
      { params: { examId: EXAM } },
    ]);
  });

  it('keeps the release time when the exam fails to load again after it', async () => {
    vi.stubGlobal('confirm', () => true);
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) => {
      if (key === 'review.release')
        return Promise.resolve({ releasedAt: '2026-12-02T09:00:00.000Z' });
      if (key === 'exams.get' && callsOf('review.release').length > 0)
        return Promise.reject(new ApiClientError('INTERNAL', 500, 'down'));
      return base(key, args);
    });
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: 'review.release' }));

    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getByText(/^review\.releasedAt/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ana' })).toBeTruthy();
  });

  it('shows the error code when a release fails without the counts', async () => {
    vi.stubGlobal('confirm', () => true);
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.release'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'conflict'))
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: 'review.release' }));
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();
  });

  it('reloads the queue once the hidden-test check is done', async () => {
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: `hidden-test check of ${EXAM}` }));
    await waitFor(() => expect(callsOf('review.queue')).toHaveLength(2));
  });

  it('waits for the exam to close before it checks or asks for the queue', async () => {
    apiMock.mockImplementation(() => Promise.resolve(exam('open')));
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('review.notClosed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /hidden-test check/ })).toBeNull();
    expect(callsOf('review.queue')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'review.release' })).toBeNull();
  });

  it('shows a released exam without the Release button', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'exams.get' ? Promise.resolve(exam('released')) : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('review.released')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'review.release' })).toBeNull();
  });
});

describe('SubmissionReviewPage', () => {
  beforeEach(() => {
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) => {
      if (key === 'exams.get') return Promise.resolve(exam('closed'));
      if (key === 'review.submission') {
        const [first, ...rest] = review.scoreRecords;
        // After Accept all, the first record comes back confirmed, as the API returns it.
        const accepted = callsOf('review.confirmAll').length > 0;
        return Promise.resolve({
          ...review,
          submission: { ...review.submission, submissionId: args.params.submissionId },
          scoreRecords: accepted
            ? [
                {
                  ...first!,
                  state: 'confirmed',
                  points: 1,
                  confirmedAt: '2026-12-01T13:00:00.000Z',
                },
                ...rest,
              ]
            : review.scoreRecords,
        });
      }
      if (key === 'review.confirm') return Promise.resolve(review.scoreRecords[0]);
      if (key === 'review.confirmAll') return Promise.resolve({ confirmed: 1 });
      throw new Error(`unexpected ${key}`);
    });
  });
  const fromQueue = (submissionId: string) => ({
    pathname: `/exams/${EXAM}/review/${submissionId}`,
    state: { queue: [S0, S1, S2] },
  });

  it('highlights the quoted lines and shows each criterion with its suggestion', async () => {
    renderAt(fromQueue(S1));

    expect((await screen.findByTestId('code')).dataset.lines).toBe('2,3');
    // 10:11 UTC is 11:11 in Ljubljana, and the submission isn't late.
    expect(screen.getByText(/review\.arrivedAt/).textContent).toBe(
      'Digits · review.arrivedAt {"time":"12/1/2026, 11:11:00 AM"}',
    );
    expect(screen.getByText('review.check {"passed":2,"total":3}')).toBeTruthy();
    expect(screen.getByText('review.suggested {"points":1}')).toBeTruthy();
    expect(screen.getByText('The loop skips the last digit.')).toBeTruthy();
    expect(screen.getByText('review.flagged')).toBeTruthy();
    expect(screen.getByText('review.noSuggestion')).toBeTruthy();
    expect(screen.getByText('review.confirmed {"points":0.5}')).toBeTruthy();
    expect(screen.getByText('review.newSuggestion')).toBeTruthy();
    expect(screen.getByText('review.waiting')).toBeTruthy(); // "Runs" has no record yet
  });

  it('shows each record under its own criterion, whatever their order', async () => {
    const [first, second] = review.scoreRecords;
    const base = apiMock.getMockImplementation()!;
    const reordered = {
      ...review,
      scoreRecords: [
        {
          ...second!,
          suggestion: {
            points: 0,
            reason: 'No negative input is read.',
            quotes: [],
            source: 'ai',
            flagged: false,
          },
        },
        first!,
      ],
    };
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission' ? Promise.resolve(reordered) : base(key, args),
    );
    renderAt(fromQueue(S1));
    const section = async (name: string) =>
      within(
        (await screen.findByRole('heading', { name: new RegExp(`^${name}`) })).closest('section')!,
      );

    const loop = await section('Uses a loop');
    expect(loop.getByText('The loop skips the last digit.')).toBeTruthy();
    expect(loop.getByText('review.flagged')).toBeTruthy();
    expect(loop.getByLabelText<HTMLInputElement>('review.points').value).toBe('1');

    const negatives = await section('Handles negatives');
    expect(negatives.getByText('No negative input is read.')).toBeTruthy();
    expect(negatives.queryByText('review.flagged')).toBeNull();
    // The confirmed points win over the suggested ones.
    expect(negatives.getByLabelText<HTMLInputElement>('review.points').value).toBe('0.5');
  });

  it('sends the shown points and only a changed comment', async () => {
    renderAt(fromQueue(S1));
    const [first, second] = await screen.findAllByRole('button', { name: 'review.confirm' });

    fireEvent.click(first!);
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
    expect(callsOf('review.confirm')[0]).toEqual({
      params: { scoreRecordId: R1 },
      body: { points: 1, comment: undefined },
    });

    const [, points] = screen.getAllByLabelText('review.points');
    const [, comment] = screen.getAllByLabelText('review.comment');
    expect(comment!.getAttribute('maxLength')).toBe('1000'); // ConfirmBody's limit
    fireEvent.change(points!, { target: { value: '1' } });
    fireEvent.change(comment!, { target: { value: '' } });
    fireEvent.click(second!);
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(2));
    expect(callsOf('review.confirm')[1]).toEqual({
      params: { scoreRecordId: R2 },
      body: { points: 1, comment: '' },
    });

    // R2 has no suggestion, so the browser asks for points instead of sending none.
    fireEvent.change(points!, { target: { value: '' } });
    fireEvent.click(second!);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(callsOf('review.confirm')).toHaveLength(2);
  });

  it('accepts all and steps to the next submission of the queue page', async () => {
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    fireEvent.change(points!, { target: { value: '2' } }); // typed, not confirmed yet
    fireEvent.click(screen.getByRole('button', { name: 'review.acceptAll' }));
    await waitFor(() =>
      expect(callsOf('review.confirmAll')).toEqual([{ params: { submissionId: S1 } }]),
    );
    // The refetch after Accept all keeps what the professor typed.
    await waitFor(() => expect(callsOf('review.submission')).toHaveLength(2));
    expect(await screen.findByText('review.confirmed {"points":1}')).toBeTruthy();
    expect(screen.getAllByLabelText<HTMLInputElement>('review.points')[0]!.value).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'review.next' }));
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S2 } }),
    );
    // S2 is the last of the page, so there is no Next any more.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'review.next' })).toBeNull());
  });

  it('has no Next when opened without a queue page', async () => {
    renderAt(`/exams/${EXAM}/review/${S1}`);
    await screen.findByTestId('code');
    expect(screen.queryByRole('button', { name: 'review.next' })).toBeNull();
  });

  it('turns Accept all off when no record has a suggestion left to confirm', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({ ...review, scoreRecords: [review.scoreRecords[1]] })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    expect(
      (await screen.findByRole('button', { name: 'review.acceptAll' })).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('keeps the typed points when the reload after a confirm fails', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission' && callsOf('review.confirm').length > 0
        ? Promise.reject(new ApiClientError('INTERNAL', 500, 'down'))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [, points] = await screen.findAllByLabelText<HTMLInputElement>('review.points');
    fireEvent.change(points!, { target: { value: '1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'review.confirm' })[0]!);

    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getAllByLabelText<HTMLInputElement>('review.points')[1]!.value).toBe('1');
  });

  it('shows the error of a confirm', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.confirm'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'changed'))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText<HTMLInputElement>('review.points');
    fireEvent.change(points!, { target: { value: '2' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'review.confirm' })[0]!);
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();
    // A failed confirm keeps what the professor typed.
    expect(points!.value).toBe('2');
  });

  it('shows the error of Accept all, and Next leaves it behind', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.confirmAll'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'changed'))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.acceptAll' }));
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'review.next' }));
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S2 } }),
    );
    await screen.findByTestId('code');
    expect(screen.queryByText('errors.CONFLICT')).toBeNull();
  });
});
