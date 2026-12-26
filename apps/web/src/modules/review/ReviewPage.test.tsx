// @vitest-environment jsdom
import {
  DEFAULT_SETTINGS,
  type ExamForProfessor,
  type ReviewQueue,
  type SubmissionReview,
} from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, NetworkError } from '@/lib/api';
import type { CodeEditorProps } from '@/lib/editor';
import { ReviewLayout, ReviewPage } from './ReviewPage';
import { SubmissionReviewPage } from './SubmissionReviewPage';

const { apiMock, checkMounts, signOut, fakeBlocker } = vi.hoisted(() => ({
  apiMock: vi.fn(),
  // a blocker that stays "blocked", for the test of what a render while leaving does
  fakeBlocker: { current: null as null | Record<string, unknown> },
  checkMounts: { count: 0 },
  // the page's guard, which the header's sign-out runs
  signOut: { guard: null as null | (() => Promise<boolean>) },
}));

vi.mock('react-router', async (original) => {
  const actual = await original<typeof import('react-router')>();
  return {
    ...actual,
    useBlocker: (...args: Parameters<typeof actual.useBlocker>) =>
      fakeBlocker.current ?? actual.useBlocker(...args),
  };
});
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: object) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' },
  }),
}));
// the header belongs to AppFrame: its parts render in place here
vi.mock('@/components/ui/app-header', () => ({
  HeaderSlot: ({ title, actions }: { title?: ReactNode; actions?: ReactNode }) => (
    <header>
      {title}
      {actions}
    </header>
  ),
  useSignOutGuard: (guard: () => Promise<boolean>) => {
    signOut.guard = guard;
  },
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
  needsReview: 2,
  confirmed: 1,
  total: 5,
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

// The routes as App.tsx has them; a data router, so the page can block leaving.
function renderAt(entry: string | { pathname: string; state: unknown }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    createRoutesFromElements(
      <Route path="/exams/:examId/review" element={<ReviewLayout />}>
        <Route index element={<ReviewPage />} />
        <Route path=":submissionId" element={<SubmissionReviewPage />} />
      </Route>,
    ),
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const callsOf = (key: string) =>
  apiMock.mock.calls.filter(([called]) => called === key).map(([, args]) => args);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fakeBlocker.current = null;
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
            ? {
                items: [item(S2, 'Cvetka')],
                nextCursor: null,
                notChecked: 1,
                needsReview: 2,
                confirmed: 1,
                total: 5,
              }
            : firstPage,
        );
      throw new Error(`unexpected ${key}`);
    });
  });

  it('lists the queue by student with task titles and links that carry the page for Next', async () => {
    renderAt(`/exams/${EXAM}/review`);
    // the students' graded counts come with the header's
    await screen.findByText(/review\.gradedTotal/);

    expect((await screen.findByRole('link', { name: /Digits/ })).getAttribute('href')).toBe(
      `/exams/${EXAM}/review/${S0}`,
    );
    const student = (name: string) =>
      screen.getByRole('link', { name: new RegExp(`^${name}`) }).closest('li')!.textContent;
    expect(student('Ana')).toBe(
      'Ana63240001review.gradedCount {"graded":0,"total":1}' +
        'student.task {"number":1} · Digits' +
        'review.confirmedCount {"confirmed":0,"criteria":3}' +
        'review.checked · review.ai.done',
    );
    expect(student('Bor')).toBe(
      'Bor63240002 · review.latereview.gradedCount {"graded":0,"total":1}' +
        'student.task {"number":2} · Sums' +
        'review.confirmedCount {"confirmed":2,"criteria":4}' +
        'review.notCheckedYet · review.ai.manual',
    );
    expect(screen.getByText('review.notCheckedCount {"count":1}')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'review.filters.needs-review: 2',
      'review.filters.not-checked: 1',
      'review.filters.confirmed: 1',
      'review.filters.all: 5',
    ]);
    expect(screen.getByRole('button', { name: `hidden-test check of ${EXAM}` })).toBeTruthy();
    expect(screen.getByText(`AI status of ${EXAM}`)).toBeTruthy();
    expect(callsOf('review.queue')).toContainEqual({
      params: { examId: EXAM },
      query: { filter: 'needs-review', cursor: undefined },
    });
  });

  it('counts the graded submissions of every page in the header', async () => {
    apiMock.mockImplementation((key: string, args: { query?: { cursor?: string } }) =>
      Promise.resolve(
        key === 'exams.get'
          ? exam('closed')
          : args.query?.cursor
            ? {
                items: [item(S2, 'Cvetka', { confirmed: 3, criteria: 3 })],
                nextCursor: null,
                notChecked: 0,
                needsReview: 2,
                confirmed: 1,
                total: 5,
              }
            : firstPage,
      ),
    );
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('review.gradedTotal {"graded":1,"total":3}')).toBeTruthy();
  });

  it('says the graded counts failed when a page of all the work fails, and keeps the queue', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { query?: { cursor?: string } }) =>
      key === 'review.queue' && args.query?.cursor
        ? Promise.reject(new NetworkError())
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    const alert = await screen.findByText('review.countsFailed');
    expect(alert.parentElement?.textContent).toBe('review.countsFailedcommon.networkError');
    expect(screen.getByRole('link', { name: /^Ana/ })).toBeTruthy();
    expect(screen.queryByText(/review\.gradedTotal/)).toBeNull();
  });

  it('counts what a student has graded from all their work, not the filtered page', async () => {
    apiMock.mockImplementation((key: string, args: { query?: { filter: string } }) =>
      Promise.resolve(
        key === 'exams.get'
          ? exam('closed')
          : {
              items: [
                item(S0, 'Ana'),
                ...(args.query?.filter === 'all'
                  ? [item(S2, 'Ana', { taskId: TASK2, confirmed: 3 })]
                  : []),
              ],
              nextCursor: null,
              notChecked: 0,
              needsReview: 2,
              confirmed: 1,
              total: 5,
            },
      ),
    );
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('review.gradedCount {"graded":1,"total":2}')).toBeTruthy();
  });

  it('warns about gradings that disagree and counts the ones that are in', async () => {
    apiMock.mockImplementation((key: string) =>
      Promise.resolve(
        key === 'exams.get'
          ? exam('closed')
          : {
              items: [item(S0, 'Ana', { rounds: 2, disagrees: true }), item(S1, 'Bor')],
              nextCursor: null,
              notChecked: 0,
              needsReview: 2,
              confirmed: 1,
              total: 5,
            },
      ),
    );
    renderAt(`/exams/${EXAM}/review`);
    const ana = (await screen.findByRole('link', { name: /^Ana/ })).closest('li')!;
    expect(ana.textContent).toContain('review.rounds {"rounds":2,"total":3}');
    expect(ana.textContent).toContain('review.disagrees');
    const bor = screen.getByRole('link', { name: /^Bor/ }).closest('li')!;
    expect(bor.textContent).not.toContain('review.rounds');
    expect(bor.textContent).not.toContain('review.disagrees');
  });

  it("shows each student's tasks together, as the queue comes, and steps through them", async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) => {
      // the server's order (api.md #28, rule 4): enrolment number, then task
      if (key === 'review.queue')
        return Promise.resolve({
          items: [
            item(S0, 'Ana'),
            item(S2, 'Ana', { taskId: TASK2 }),
            item(S1, 'Bor', { enrolmentNo: '63240002' }),
          ],
          nextCursor: null,
          notChecked: 0,
          needsReview: 2,
          confirmed: 1,
          total: 5,
        });
      // nothing left to accept, so the green button only steps on
      if (key === 'review.submission')
        return Promise.resolve({ ...review, scoreRecords: [review.scoreRecords[1]] });
      return base(key, args);
    });
    renderAt(`/exams/${EXAM}/review`);
    await screen.findByText(/review\.gradedTotal/);

    const students = screen.getAllByRole('link', { name: /^(Ana|Bor)/ });
    expect(students.map((link) => link.textContent?.slice(0, 3))).toEqual(['Ana', 'Bor']);
    const ana = students[0]!.closest('li')!;
    expect(ana.textContent).toContain('student.task {"number":1} · Digits');
    expect(ana.textContent).toContain('student.task {"number":2} · Sums');
    expect(ana.textContent).toContain('review.gradedCount {"graded":0,"total":2}');

    fireEvent.click(screen.getAllByRole('link', { name: /Digits/ })[0]!);
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S2 } }),
    );
  });

  it('opens a submission with Next to the following one of the page', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission' ? Promise.resolve(review) : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('link', { name: /^Ana/ }));
    expect(await screen.findByRole('button', { name: 'review.confirmAndNext' })).toBeTruthy();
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
    expect(await screen.findByRole('link', { name: /^Cvetka/ })).toBeTruthy();
    expect(callsOf('review.queue').at(-1)).toMatchObject({ query: { cursor: 'page-2' } });

    fireEvent.click(screen.getByRole('button', { name: 'exams.previousPage' }));
    expect(await screen.findByRole('link', { name: /^Ana/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'exams.nextPage' }));
    await screen.findByRole('link', { name: /^Cvetka/ });
    fireEvent.click(screen.getByRole('tab', { name: /filters\.all/ }));
    // A new filter starts again from its first page.
    await waitFor(() =>
      expect(callsOf('review.queue').at(-1)).toEqual({
        params: { examId: EXAM },
        query: { filter: 'all', cursor: undefined },
      }),
    );
    expect(screen.getByRole('tab', { name: /filters\.all/ }).ariaSelected).toBe('true');
  });

  const confirmRelease = () =>
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'review.release' }),
    );

  it('shows the not-ready counts when the release fails, and the time when it succeeds', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(callsOf('review.release')).toHaveLength(0);

    fireEvent.click(release);
    confirmRelease();
    expect(
      await screen.findByText('review.notReady {"notChecked":1,"notConfirmed":2}'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'review.backToQueue' }));

    ready = true;
    fireEvent.click(await screen.findByRole('button', { name: 'review.release' }));
    confirmRelease();
    // 09:00 UTC is 10:00 in Ljubljana.
    expect(
      await screen.findByText('review.releasedAt {"time":"2 December 2026 10:00"}'),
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
    confirmRelease();

    expect(await screen.findByText('errors.INTERNAL')).toBeTruthy();
    expect(screen.getByText(/^review\.releasedAt/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Ana/ })).toBeTruthy();
  });

  it('shows the error code when a release fails without the counts', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.release'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'conflict'))
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: 'review.release' }));
    confirmRelease();
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();
  });

  it('reloads the queue once the hidden-test check is done', async () => {
    renderAt(`/exams/${EXAM}/review`);
    fireEvent.click(await screen.findByRole('button', { name: `hidden-test check of ${EXAM}` }));
    const lists = () =>
      callsOf('review.queue').filter(
        (args) => (args as { query: { filter: string } }).query.filter === 'needs-review',
      );
    await waitFor(() => expect(lists()).toHaveLength(2));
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
      // the queue and the header's graded count
      if (key === 'review.queue')
        return Promise.resolve({
          items: [],
          nextCursor: null,
          notChecked: 0,
          needsReview: 2,
          confirmed: 1,
          total: 5,
        });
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
      'Digits · review.arrivedAt {"time":"1 December 2026 11:11"}',
    );
    expect(screen.getByText('review.check {"passed":2,"total":3}')).toBeTruthy();
    // the field holds the suggested points, so they aren't said twice
    expect(screen.queryByText('review.suggested {"points":1}')).toBeNull();
    expect(screen.getByText('The loop skips the last digit.')).toBeTruthy();
    expect(screen.getByText('review.flagged')).toBeTruthy();
    expect(screen.getByText('review.noSuggestion')).toBeTruthy();
    expect(screen.getByText('review.confirmedState')).toBeTruthy();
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

  const leave = (field: HTMLElement, value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
  };

  it('stores what was changed when the field is left, and only a changed comment', async () => {
    renderAt(fromQueue(S1));
    const [first, second] = await screen.findAllByLabelText('review.points');

    fireEvent.blur(first!); // untouched: nothing is confirmed by passing through
    expect(callsOf('review.confirm')).toHaveLength(0);

    fireEvent.change(first!, { target: { value: '2' } });
    // still inside the criterion: nothing is stored yet
    fireEvent.blur(first!, { relatedTarget: screen.getAllByLabelText('review.comment')[0] });
    expect(callsOf('review.confirm')).toHaveLength(0);
    fireEvent.blur(first!);
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
    expect(callsOf('review.confirm')[0]).toEqual({
      params: { scoreRecordId: R1 },
      body: { points: 2, comment: undefined },
    });

    const [, comment] = screen.getAllByLabelText('review.comment');
    expect(comment!.getAttribute('maxLength')).toBe('1000'); // ConfirmBody's limit
    leave(comment!, '');
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(2));
    expect(callsOf('review.confirm')[1]).toEqual({
      params: { scoreRecordId: R2 },
      body: { points: 0.5, comment: '' },
    });

    // no points, too many and a quarter point are refused at the field
    for (const value of ['', '9', '0.25']) {
      leave(second!, value);
      expect(screen.getByText('review.pointsInvalid {"max":1}')).toBeTruthy();
    }
    expect(callsOf('review.confirm')).toHaveLength(2);
  });

  it('drops the focus on a wheel, which would change the points', async () => {
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    points!.focus();
    fireEvent.wheel(points!);
    expect(document.activeElement).not.toBe(points);
  });

  it('names the suggested points only once the field says otherwise', async () => {
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    const named = () => screen.queryByText('review.suggested {"points":1}');
    fireEvent.change(points!, { target: { value: '1' } });
    expect(named()).toBeNull();
    fireEvent.change(points!, { target: { value: '2' } });
    expect(named()).toBeTruthy();
  });

  it('adds up the points the rows show', async () => {
    renderAt(fromQueue(S1));
    expect(await screen.findByText('review.total {"total":1.5,"max":6}')).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText('review.points')[0]!, { target: { value: '2' } });
    expect(screen.getByText('review.total {"total":2.5,"max":6}')).toBeTruthy();
  });

  it('accepts nothing over refused points, and asks before leaving them', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.queue'
        ? Promise.resolve({
            items: [item(S0, 'Ana')],
            nextCursor: null,
            notChecked: 0,
            needsReview: 2,
            confirmed: 1,
            total: 5,
          })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    leave((await screen.findAllByLabelText('review.points'))[0]!, '9');

    fireEvent.click(screen.getByRole('button', { name: 'review.confirmAndNext' }));
    expect(callsOf('review.confirmAll')).toHaveLength(0);

    fireEvent.click(await screen.findByRole('link', { name: /^Ana/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('review.unsavedConfirm'));
    expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S1 } });

    // asked again on the next try, and a yes leaves
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: /^Ana/ }));
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S0 } }),
    );
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('signs out after a score on its way is stored, without asking', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    let store = () => {};
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) => {
      const stored = { ...review.scoreRecords[0]!, state: 'confirmed' as const, points: 2 };
      if (key === 'review.confirm')
        return new Promise((resolve) => {
          store = () => resolve(stored);
        });
      if (key === 'review.submission' && callsOf('review.confirm').length > 0)
        return Promise.resolve({ ...review, scoreRecords: [stored, review.scoreRecords[1]] });
      return base(key, args);
    });
    renderAt(fromQueue(S1));
    // clicking Sign out leaves the field, so the save starts first
    leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
    const signingOut = signOut.guard!();
    store();
    expect(await signingOut).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before signing out from points that cannot be stored', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    renderAt(fromQueue(S1));
    leave((await screen.findAllByLabelText('review.points'))[0]!, '9');
    expect(await signOut.guard!()).toBe(false);
    expect(confirm).toHaveBeenCalledWith('review.unsavedConfirm');
  });

  it('leaves after a score on its way is stored, without asking', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    let store = () => {};
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) => {
      const stored = { ...review.scoreRecords[0]!, state: 'confirmed' as const, points: 2 };
      if (key === 'review.queue')
        return Promise.resolve({
          items: [item(S0, 'Ana')],
          nextCursor: null,
          notChecked: 0,
          needsReview: 2,
          confirmed: 1,
          total: 5,
        });
      if (key === 'review.confirm')
        return new Promise((resolve) => {
          store = () => resolve(stored);
        });
      if (key === 'review.submission' && callsOf('review.confirm').length > 0)
        return Promise.resolve({ ...review, scoreRecords: [stored, review.scoreRecords[1]] });
      return base(key, args);
    });
    renderAt(fromQueue(S1));
    leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
    // the save is still on its way when the professor clicks
    fireEvent.click(await screen.findByRole('link', { name: /^Ana/ }));
    store();
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S0 } }),
    );
    expect(callsOf('review.confirm')).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('leaves only once, however often the page renders while the router still says blocked', async () => {
    vi.stubGlobal('confirm', () => true);
    const proceed = vi.fn();
    fakeBlocker.current = { state: 'blocked', proceed, reset: vi.fn(), location: undefined };
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1));
    fireEvent.change(points!, { target: { value: '1' } }); // renders the page again
    fireEvent.change(points!, { target: { value: '2' } });
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('warns before the tab closes on points that cannot be stored', async () => {
    renderAt(fromQueue(S1));
    leave((await screen.findAllByLabelText('review.points'))[0]!, '9');
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
  });

  it('keeps what is typed while a save is on its way', async () => {
    let store = () => {};
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.confirm'
        ? new Promise((resolve) => {
            store = () => resolve(review.scoreRecords[0]);
          })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [field] = await screen.findAllByLabelText('review.points');
    leave(field!, '2');
    await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
    fireEvent.change(field!, { target: { value: '1.5' } });
    store();
    await waitFor(() => expect(callsOf('review.submission').length).toBeGreaterThan(1));
    expect((field as HTMLInputElement).value).toBe('1.5');
  });

  it('does not accept all over points whose save failed', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.confirm'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'changed'))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    leave(points!, '2');
    // clicked while the save is still on its way
    fireEvent.click(screen.getByRole('button', { name: 'review.confirmAndNext' }));

    await waitFor(() => expect(document.activeElement).toBe(points));
    expect(callsOf('review.confirmAll')).toHaveLength(0);
    expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S1 } });
  });

  it('confirms a new suggestion with the points the professor keeps', async () => {
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmNew' }));
    await waitFor(() =>
      expect(callsOf('review.confirm')).toEqual([
        { params: { scoreRecordId: R2 }, body: { points: 0.5, comment: undefined } },
      ]),
    );
  });

  it('lists the score history with its criterion, newest first', async () => {
    const base = apiMock.getMockImplementation()!;
    const entry = { scoreRecordId: R1, oldPoints: null, oldState: null, note: null };
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({
            ...review,
            history: [
              {
                ...entry,
                newPoints: 2,
                newState: 'confirmed',
                note: 'Good.',
                actorName: 'Demo Professor',
                at: '2026-12-01T12:00:00.000Z',
              },
              {
                ...entry,
                scoreRecordId: R2,
                newPoints: 0.5,
                newState: 'suggested',
                actorName: 'Tests',
                at: '2026-12-01T11:00:00.000Z',
                note: 'tests',
              },
            ],
          })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.history' }));
    expect(
      within(screen.getByRole('dialog'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Demo Professor · Uses a loop1 December 2026 13:00 · review.confirmed {"points":2} · Good.',
      'review.actorTests · Handles negatives1 December 2026 12:00 · review.suggested {"points":0.5}',
    ]);
  });

  it('shows each test under its result, and the points of gradings that disagree', async () => {
    const base = apiMock.getMockImplementation()!;
    const run = { timedOut: false, stderr: '', durationMs: 5 };
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({
            ...review,
            task: {
              ...review.task,
              tests: [
                { id: id('71'), input: '1', expectedOutput: '1', visibility: 'public' },
                { id: id('72'), input: '22', expectedOutput: '44', visibility: 'hidden' },
              ],
            },
            check: {
              version: 1,
              passed: 1,
              total: 2,
              tests: [
                { ...run, testId: id('71'), passed: true, exitCode: 0, stdout: '1' },
                { ...run, testId: id('72'), passed: false, exitCode: 1, stdout: '7' },
              ],
            },
            rounds: [1, 2].map((points, index) => ({
              round: index + 1,
              points: [{ criterionId: C1, points }],
              at: '2026-12-01T12:00:00.000Z',
            })),
            disagreeing: [C1],
          })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [shown, failed] = await screen.findAllByRole('article');
    expect(shown!.textContent).toContain('student.publicTest {"number":1}');
    expect(failed!.textContent).toContain('review.hiddenTest {"number":2}');
    expect(failed!.textContent).toContain('student.expectedOutput:44');
    expect(failed!.textContent).toContain('student.actualOutput:7');
    expect(failed!.textContent).toContain('review.testCrashed');
    expect(screen.getByText('review.disagreesPoints {"points":"1 · 2"}')).toBeTruthy();
    expect(screen.getByText('review.rounds {"rounds":2,"total":3}')).toBeTruthy();
  });

  it('accepts all and steps to the next submission of the queue page', async () => {
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    await waitFor(() =>
      expect(callsOf('review.confirmAll')).toEqual([{ params: { submissionId: S1 } }]),
    );
    await waitFor(() =>
      expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S2 } }),
    );
    // S2 is the last of the page, so the button no longer steps on.
    expect(await screen.findByRole('button', { name: 'review.acceptAll' })).toBeTruthy();
  });

  // a third criterion's record that the AI left without a suggestion
  const open = {
    ...review.scoreRecords[0]!,
    id: id('d3'),
    criterionId: C3,
    suggestion: null,
  } satisfies SubmissionReview['scoreRecords'][number];

  it('stays at a criterion without points after accepting the others', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) =>
      key === 'review.submission'
        ? base(key, args).then((got: SubmissionReview) => ({
            ...got,
            scoreRecords: [...got.scoreRecords, open],
          }))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    await waitFor(() => expect(document.activeElement?.id).toBe(`criterion-${C3}-points`));
    expect(callsOf('review.confirmAll')).toHaveLength(1);
    expect(callsOf('review.submission').map((call) => call.params.submissionId)).not.toContain(S2);
  });

  it('stays at a criterion without points when nothing is left to accept', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({ ...review, scoreRecords: [review.scoreRecords[1], open] })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    await waitFor(() => expect(document.activeElement?.id).toBe(`criterion-${C3}-points`));
    expect(callsOf('review.confirmAll')).toHaveLength(0);
    expect(callsOf('review.submission').map((call) => call.params.submissionId)).not.toContain(S2);
  });

  it('has no Next when opened without a queue page', async () => {
    renderAt(`/exams/${EXAM}/review/${S1}`);
    await screen.findByTestId('code');
    expect(screen.queryByRole('button', { name: 'review.confirmAndNext' })).toBeNull();
  });

  it('turns Accept all off when no record has a suggestion left to confirm', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({ ...review, scoreRecords: [review.scoreRecords[1]] })
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review/${S1}`);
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
    leave(points!, '1');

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
    leave(points!, '2');
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();
    // A failed confirm keeps what the professor typed.
    expect(points!.value).toBe('2');
  });

  it('shows the error of Accept all and stays on the submission', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.confirmAll'
        ? Promise.reject(new ApiClientError('CONFLICT', 409, 'changed'))
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    expect(await screen.findByText('errors.CONFLICT')).toBeTruthy();
    expect(callsOf('review.submission').at(-1)).toEqual({ params: { submissionId: S1 } });
  });
});
