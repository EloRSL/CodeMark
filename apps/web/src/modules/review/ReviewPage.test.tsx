// @vitest-environment jsdom
import {
  DEFAULT_SETTINGS,
  type ExamForProfessor,
  type ReviewQueue,
  type SubmissionReview,
} from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
import type { CodeEditorProps } from '@/lib/editor';
import type { AiStatusPanel } from '@/modules/grading';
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
  AiStatusPanel: ({ examId, onProgress }: ComponentProps<typeof AiStatusPanel>) => (
    <>
      <p>AI status of {examId}</p>
      <button onClick={() => onProgress?.(false)}>more suggestions of {examId}</button>
      <button onClick={() => onProgress?.(true)}>last suggestions of {examId}</button>
    </>
  ),
}));
vi.mock('@/lib/editor', () => ({
  CodeEditor: ({ value, highlightLines, label }: CodeEditorProps) => (
    <pre data-testid="code" data-lines={highlightLines?.join()} aria-label={label}>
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
    draftRev: 0,
    finalVersionTasks: [
      { id: TASK, title: 'Digits', criteria: [] },
      { id: TASK2, title: 'Sums', criteria: [] },
    ],
    versions: [],
    adjustments: [],
    criterionAdjustments: [],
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
  studentGraded: 0,
  studentTotal: 1,
  identical: 0,
  identicalTo: [],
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
  graded: 0,
  total: 5,
};
const queueOf = (items: ReviewQueue['items'], fields: Partial<ReviewQueue> = {}): ReviewQueue => ({
  items,
  nextCursor: null,
  notChecked: 0,
  needsReview: 0,
  confirmed: 0,
  graded: 0,
  total: items.length,
  ...fields,
});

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
            ? queueOf([item(S2, 'Cvetka')], {
                notChecked: 1,
                needsReview: 2,
                confirmed: 1,
                total: 5,
              })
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
        'student.task {"number":1}: Digits' +
        'review.confirmedCount {"confirmed":0,"criteria":3}' +
        'review.checked, review.ai.done',
    );
    expect(student('Bor')).toBe(
      'Bor63240002, review.latereview.gradedCount {"graded":0,"total":1}' +
        'student.task {"number":2}: Sums' +
        'review.confirmedCount {"confirmed":2,"criteria":4}' +
        'review.notCheckedYet, review.ai.manual',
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

  it('shows the graded counts the server sends, and reads the queue only once for them', async () => {
    const items = [item(S0, 'Ana', { studentGraded: 1, studentTotal: 2 })];
    apiMock.mockImplementation((key: string) =>
      Promise.resolve(
        key === 'exams.get'
          ? exam('closed')
          : queueOf(items, { nextCursor: 'page-2', graded: 40, total: 153 }),
      ),
    );
    renderAt(`/exams/${EXAM}/review`);
    expect(await screen.findByText('review.gradedTotal {"graded":40,"total":153}')).toBeTruthy();
    expect(screen.getByText('review.gradedCount {"graded":1,"total":2}')).toBeTruthy();
    // each page of the queue reads the whole exam (CAP-8)
    expect(callsOf('review.queue')).toHaveLength(1);
  });

  it.each([
    ['of 300 submissions each time', 300, [2, 3, 4, 5]],
    ['of 301 every five minutes, and after the last one', 301, [1, 2, 2, 3]],
  ])('for new AI suggestions, reads the queue %s', async (_, total, reads) => {
    apiMock.mockImplementation((key: string) =>
      Promise.resolve(key === 'exams.get' ? exam('closed') : queueOf([], { total })),
    );
    const clock = vi.spyOn(Date, 'now');
    try {
      clock.mockReturnValue(1_000_000);
      renderAt(`/exams/${EXAM}/review`);
      await screen.findByText(/review\.gradedTotal/);
      const suggestions = async (minute: number, which: 'more' | 'last') => {
        clock.mockReturnValue(1_000_000 + minute * 60_000);
        fireEvent.click(screen.getByText(`${which} suggestions of ${EXAM}`));
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        return callsOf('review.queue').length;
      };
      expect([
        await suggestions(4, 'more'),
        await suggestions(5, 'more'),
        await suggestions(6, 'more'),
        await suggestions(7, 'last'),
      ]).toEqual(reads);
    } finally {
      clock.mockRestore();
    }
  });

  it("says so when the header's counts can't be read, also with another list open", async () => {
    let fails = false;
    apiMock.mockImplementation((key: string, args: { query?: { filter?: string } }) => {
      if (key === 'exams.get') return Promise.resolve(exam('closed'));
      if (fails && args.query?.filter === 'needs-review')
        return Promise.reject(new ApiClientError('INTERNAL', 500, 'broken'));
      return Promise.resolve(queueOf([item(S0, 'Ana')]));
    });
    renderAt(`/exams/${EXAM}/review`);
    await screen.findByText(/review\.gradedTotal/);
    fireEvent.click(screen.getByRole('tab', { name: /filters\.all/ }));
    fails = true;
    fireEvent.click(screen.getByText(`more suggestions of ${EXAM}`));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'review.countsFailederrors.INTERNAL',
    );
  });

  it('warns about gradings that disagree and counts the ones that are in', async () => {
    apiMock.mockImplementation((key: string) =>
      Promise.resolve(
        key === 'exams.get'
          ? exam('closed')
          : queueOf([item(S0, 'Ana', { rounds: 2, disagrees: true }), item(S1, 'Bor')]),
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
        return Promise.resolve(
          queueOf([
            item(S0, 'Ana', { studentTotal: 2 }),
            item(S2, 'Ana', { taskId: TASK2, studentTotal: 2 }),
            item(S1, 'Bor', { enrolmentNo: '63240002' }),
          ]),
        );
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
    expect(ana.textContent).toContain('student.task {"number":1}: Digits');
    expect(ana.textContent).toContain('student.task {"number":2}: Sums');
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
    // New AI suggestions may be for the open submission.
    fireEvent.click(screen.getByText(`more suggestions of ${EXAM}`));
    await waitFor(() => expect(callsOf('review.submission')).toHaveLength(3));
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

  /** Every submission is graded, so the release can be confirmed. */
  const gradeAll = () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.queue'
        ? Promise.resolve({ ...firstPage, graded: firstPage.total })
        : base(key, args),
    );
  };
  const confirmRelease = () =>
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'review.release' }),
    );

  it('asks for the missing grades instead of a release the server would refuse', async () => {
    renderAt(`/exams/${EXAM}/review`);
    await screen.findByText(/review\.gradedTotal/);
    fireEvent.click(screen.getByRole('button', { name: 'review.release' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('review.releaseMissing {"graded":0,"total":5}')).toBeTruthy();
    expect(dialog.queryByText('review.releaseConfirm')).toBeNull();
    expect(dialog.getByRole('button', { name: 'review.release' })).toHaveProperty('disabled', true);
  });

  it('leaves it to the server when something is removed from the grade', async () => {
    // the counts include the removed task, which the release doesn't wait for (api.md #32 rule 2)
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'exams.get'
        ? Promise.resolve({
            ...exam('closed'),
            adjustments: [{ taskId: TASK, removed: true, keepAsBonus: false }],
          })
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    await screen.findByText(/review\.gradedTotal/);
    fireEvent.click(screen.getByRole('button', { name: 'review.release' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('review.releaseMissing {"graded":0,"total":5}')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'review.release' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('shows the not-ready counts when the release fails, and the time when it succeeds', async () => {
    gradeAll();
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
    gradeAll();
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
    gradeAll();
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
      if (key === 'review.queue') return Promise.resolve(queueOf([]));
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
      'Digits, review.arrivedAt {"time":"1 December 2026 11:11"}',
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

  it('names the page, the code, the lines a suggestion quotes and the fields of each criterion', async () => {
    const base = apiMock.getMockImplementation()!;
    const [first, second] = review.scoreRecords;
    // out of order, one twice, and without a reason
    const quotes = [10, 2, 10].map((line) => ({ line, text: 'print(n)' }));
    const suggestion = { ...first!.suggestion!, reason: '', quotes };
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({ ...review, scoreRecords: [{ ...first!, suggestion }, second!] })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const loop = within(await screen.findByRole('group', { name: 'Uses a loop' }));
    expect(loop.getByLabelText<HTMLInputElement>('review.points').value).toBe('1');
    expect(loop.getByText('review.quotedLines {"lines":"2, 10"}')).toBeTruthy();
    const negatives = within(screen.getByRole('group', { name: 'Handles negatives' }));
    expect(negatives.getByLabelText<HTMLInputElement>('review.points').value).toBe('0.5');
    expect(negatives.queryByText(/quotedLines/)).toBeNull();

    expect(screen.getByTestId('code').getAttribute('aria-label')).toBe('review.code');
    expect(document.title).toMatch(/^Bor · Digits exam · /);
  });

  it('says that points were saved, which nothing else on the page tells a screen reader', async () => {
    renderAt(fromQueue(S1));
    const [points] = await screen.findAllByLabelText('review.points');
    const group = within(screen.getByRole('group', { name: 'Uses a loop' }));
    const saved = () => group.getByRole('status').textContent;
    expect(saved()).toBe('');
    leave(points!, '2');
    await waitFor(() => expect(saved()).toBe('review.scoreSaved {"criterion":"Uses a loop"}'));
    // typed again: not saved any more
    fireEvent.change(points!, { target: { value: '1.5' } });
    expect(saved()).toBe('');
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
      key === 'review.queue' ? Promise.resolve(queueOf([item(S0, 'Ana')])) : base(key, args),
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

  describe('a saved score', () => {
    // two records, both confirmed after the save, so the submission is graded
    const [first, second] = review.scoreRecords;
    const criteria = review.task.criteria.slice(0, 2);
    const stored = { ...first!, state: 'confirmed' as const, points: 2 };
    const bor = { studentTotal: 2, enrolmentNo: '63240002' };
    const pages = (items: ReviewQueue['items'], total = 9, newSuggestion = false) => {
      const base = apiMock.getMockImplementation()!;
      apiMock.mockImplementation((key: string, args: unknown) => {
        if (key === 'review.queue')
          return Promise.resolve(
            queueOf(items, { needsReview: 3, confirmed: 2, graded: 4, total }),
          );
        if (key === 'review.submission')
          return Promise.resolve({
            ...review,
            task: { ...review.task, criteria },
            scoreRecords: [
              callsOf('review.confirm').length > 0 ? stored : first!,
              { ...second!, newSuggestion },
            ],
          });
        return base(key, args);
      });
    };
    const openLink = () => document.querySelector(`a[aria-current="page"][href$="/review/${S1}"]`);
    const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
    const tabsOf = (needsReview: number, confirmed: number) => [
      `review.filters.needs-review: ${needsReview}`,
      'review.filters.not-checked: 0',
      `review.filters.confirmed: ${confirmed}`,
      'review.filters.all: 9',
    ];
    const saveFirst = async () => {
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
      await screen.findByText('review.gradedTotal {"graded":5,"total":9}');
    };

    it('changes the counts and the list without reading the queue again', async () => {
      pages([
        item(S1, 'Bor', { ...bor, criteria: 2, confirmed: 1 }),
        item(S2, 'Bor', { ...bor, taskId: TASK2 }),
      ]);
      await saveFirst();
      expect(screen.getByText('review.gradedCount {"graded":1,"total":2}')).toBeTruthy();
      // graded, so it no longer needs a review; the student's other task still does
      const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
      expect(links).not.toContain(`/exams/${EXAM}/review/${S1}`);
      expect(links).toContain(`/exams/${EXAM}/review/${S2}`);
      expect(tabs()).toEqual(tabsOf(2, 3));
      expect(callsOf('review.queue')).toHaveLength(1); // each read reads the whole exam (CAP-8)
    });

    it('keeps a graded submission on "needs review" while it has a new suggestion', async () => {
      pages([item(S1, 'Bor', bor), item(S2, 'Cvetka')], 9, true);
      await saveFirst();
      expect(openLink()).not.toBeNull();
      expect(tabs()).toEqual(tabsOf(3, 2));
    });

    it('counts a graded submission as confirmed once its new suggestion is decided', async () => {
      const confirmed = { ...review.scoreRecords[1]!, newSuggestion: false };
      const before = [{ ...stored, points: 1, newSuggestion: true }, confirmed];
      pages([item(S1, 'Bor', { ...bor, criteria: 2, confirmed: 2 }), item(S2, 'Cvetka')]);
      const base = apiMock.getMockImplementation()!;
      apiMock.mockImplementation((key: string, args: unknown) =>
        key === 'review.submission'
          ? Promise.resolve({
              ...review,
              task: { ...review.task, criteria },
              scoreRecords: callsOf('review.confirm').length > 0 ? [stored, confirmed] : before,
            })
          : base(key, args),
      );
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
      await waitFor(() => expect(tabs()).toEqual(tabsOf(2, 3)));
      expect(screen.getByText('review.gradedTotal {"graded":4,"total":9}')).toBeTruthy();
      expect(callsOf('review.queue')).toHaveLength(1);
    });

    it('keeps a graded submission on the other lists', async () => {
      pages([item(S1, 'Bor', bor), item(S2, 'Cvetka')]);
      renderAt(fromQueue(S1));
      fireEvent.click(await screen.findByRole('tab', { name: /filters\.all/ }));
      await waitFor(() => expect(callsOf('review.queue')).toHaveLength(2));
      const [points] = await screen.findAllByLabelText('review.points');
      await act(() => new Promise((resolve) => setTimeout(resolve, 5))); // a later millisecond
      leave(points!, '2');
      await screen.findByText('review.gradedTotal {"graded":5,"total":9}');
      expect(openLink()).not.toBeNull();
      expect(callsOf('review.queue')).toHaveLength(2);
    });

    it('reads a list again that failed to load, instead of hiding its error', async () => {
      const items = [item(S1, 'Bor', bor), item(S2, 'Cvetka')];
      pages(items);
      const base = apiMock.getMockImplementation()!;
      let fails = true;
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      const [points] = await screen.findAllByLabelText('review.points');
      apiMock.mockImplementation((key: string, args: unknown) => {
        if (key !== 'review.queue') return base(key, args);
        return fails
          ? Promise.reject(new ApiClientError('INTERNAL', 500, 'broken'))
          : Promise.resolve(queueOf([...items, item(S0, 'Ana')], { graded: 5, total: 9 }));
      });
      fireEvent.click(screen.getByText(`more suggestions of ${EXAM}`));
      await waitFor(() => expect(screen.getAllByText(/errors\.INTERNAL/)).toHaveLength(2));
      fails = false;
      leave(points!, '2');
      expect(await screen.findByRole('link', { name: /^Ana/ })).toBeTruthy(); // new meanwhile
      expect(screen.queryByText(/errors\.INTERNAL/)).toBeNull();
    });

    it('reads the list again when the saved submission itself fails to load', async () => {
      const items = [item(S1, 'Bor', bor), item(S2, 'Cvetka')];
      pages(items);
      const base = apiMock.getMockImplementation()!;
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      const [points] = await screen.findAllByLabelText('review.points');
      let fails = true;
      apiMock.mockImplementation((key: string, args: unknown) => {
        if (callsOf('review.confirm').length === 0 || key === 'review.confirm')
          return base(key, args);
        if (key === 'review.queue') return Promise.resolve(queueOf(items, { graded: 5, total: 9 }));
        return fails
          ? Promise.reject(new ApiClientError('INTERNAL', 500, 'broken'))
          : base(key, args);
      });
      leave(points!, '2');
      expect(await screen.findByText('review.gradedTotal {"graded":5,"total":9}')).toBeTruthy();

      // the next save, once all works again, doesn't count the submission a second time
      fails = false;
      await act(() => new Promise((resolve) => setTimeout(resolve, 5))); // a later millisecond
      const reads = callsOf('review.submission').length;
      leave(points!, '1.5');
      await waitFor(() => expect(callsOf('review.submission').length).toBeGreaterThan(reads));
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(screen.getByText('review.gradedTotal {"graded":5,"total":9}')).toBeTruthy();
    });

    it('counts when the professor has left the submission meanwhile', async () => {
      pages([item(S1, 'Bor', { ...bor, criteria: 2, confirmed: 1 }), item(S2, 'Cvetka')]);
      const base = apiMock.getMockImplementation()!;
      const saved = Promise.withResolvers<{ confirmed: number }>();
      apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) => {
        if (key === 'review.confirmAll') return saved.promise;
        if (key === 'review.submission' && args.params.submissionId === S1)
          return Promise.resolve({
            ...review,
            task: { ...review.task, criteria },
            scoreRecords: [
              callsOf('review.confirmAll').length > 0 ? stored : first!,
              { ...second!, newSuggestion: false },
            ],
          });
        return base(key, args);
      });
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
      await waitFor(() => expect(callsOf('review.confirmAll')).toHaveLength(1));
      fireEvent.click(screen.getByRole('link', { name: /^Cvetka/ }));
      await waitFor(() => expect(callsOf('review.submission')).toHaveLength(2));
      saved.resolve({ confirmed: 1 });
      expect(await screen.findByText('review.gradedTotal {"graded":5,"total":9}')).toBeTruthy();
      expect(callsOf('review.queue')).toHaveLength(1);
    });

    it('survives an older answer of the queue that is still on its way', async () => {
      const items = [item(S1, 'Bor', bor), item(S2, 'Bor', bor)];
      pages(items);
      const base = apiMock.getMockImplementation()!;
      const older = Promise.withResolvers<ReviewQueue>();
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":9}');
      const [points] = await screen.findAllByLabelText('review.points');
      apiMock.mockImplementation((key: string, args: unknown) => {
        if (key !== 'review.queue') return base(key, args);
        const after = callsOf('review.confirm').length > 0;
        return after ? Promise.resolve(queueOf(items, { graded: 5, total: 9 })) : older.promise;
      });
      fireEvent.click(screen.getByText(`more suggestions of ${EXAM}`));
      await waitFor(() => expect(callsOf('review.queue')).toHaveLength(2));
      leave(points!, '2');
      await screen.findByText('review.gradedTotal {"graded":5,"total":9}');
      older.resolve(queueOf(items, { graded: 4, total: 9 }));
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(screen.getByText('review.gradedTotal {"graded":5,"total":9}')).toBeTruthy();
    });

    it('counts once on a page that was read while it was being saved', async () => {
      const items = (graded: number) => [
        item(S1, 'Bor', { ...bor, studentGraded: graded }),
        item(S2, 'Cvetka'), // an empty page would be read again anyway
      ];
      pages(items(0));
      const base = apiMock.getMockImplementation()!;
      const saved = Promise.withResolvers<unknown>();
      apiMock.mockImplementation((key: string, args: { query?: { filter?: string } }) => {
        if (key === 'review.confirm') return saved.promise;
        if (key === 'review.queue' && args.query?.filter === 'all')
          return Promise.resolve(queueOf(items(1), { graded: 5, total: 9 })); // has the score
        return base(key, args);
      });
      renderAt(fromQueue(S1));
      leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
      await waitFor(() => expect(callsOf('review.confirm')).toHaveLength(1));
      await act(() => new Promise((resolve) => setTimeout(resolve, 5))); // a later millisecond
      fireEvent.click(screen.getByRole('tab', { name: /filters\.all/ }));
      await screen.findByText('review.gradedCount {"graded":1,"total":2}');
      saved.resolve(stored);
      await screen.findByText('review.gradedTotal {"graded":5,"total":9}');
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(screen.getByText('review.gradedCount {"graded":1,"total":2}')).toBeTruthy();
    });

    it("doesn't put off the next suggestions of a big exam", async () => {
      pages([item(S1, 'Bor', bor), item(S2, 'Bor', bor)], 301);
      const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      onTestFinished(() => clock.mockRestore());
      renderAt(fromQueue(S1));
      await screen.findByText('review.gradedTotal {"graded":4,"total":301}');
      clock.mockReturnValue(1_000_000 + 4 * 60_000);
      leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
      await screen.findByText('review.gradedTotal {"graded":5,"total":301}');
      clock.mockReturnValue(1_000_000 + 5 * 60_000);
      fireEvent.click(screen.getByText(`more suggestions of ${EXAM}`));
      await waitFor(() => expect(callsOf('review.queue')).toHaveLength(2));
    });

    it('loads the next submissions once none is left in the list', async () => {
      pages([item(S1, 'Bor', { ...bor, criteria: 2, confirmed: 1 })]);
      renderAt(fromQueue(S1));
      leave((await screen.findAllByLabelText('review.points'))[0]!, '2');
      await waitFor(() => expect(callsOf('review.queue')).toHaveLength(2));
    });
  });

  it('leaves after a score on its way is stored, without asking', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    let store = () => {};
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) => {
      const stored = { ...review.scoreRecords[0]!, state: 'confirmed' as const, points: 2 };
      if (key === 'review.queue') return Promise.resolve(queueOf([item(S0, 'Ana')]));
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
    const table = within(screen.getByRole('dialog')).getByRole('table');
    expect([...table.querySelectorAll('tbody tr')].map((row) => row.textContent)).toEqual([
      'Uses a loopDemo ProfessorGood.review.confirmed {"points":2}1 December 2026 13:00',
      'Handles negativesreview.actorTestsreview.suggested {"points":0.5}1 December 2026 12:00',
    ]);
  });

  it.each([
    ['more than half of its points and no test passes', 0, 3, [1, 1.5], 'suggested', true],
    ['exactly half of its points', 0, 3, [0.5, 1], 'suggested', false],
    ['fewer than half of the tests pass', 1, 3, [1, 2], 'suggested', true],
    ['half of the tests pass', 2, 4, [1, 2], 'suggested', false],
    ['the task has no hidden test', 0, 0, [1, 2], 'suggested', false],
    ['the professor has confirmed them', 0, 3, [1, 2], 'confirmed', false],
  ] as const)('warns when the AI and the tests contradict: %s', async (...row) => {
    const [, passed, total, points, state, warns] = row;
    const base = apiMock.getMockImplementation()!;
    const [first] = review.scoreRecords;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.submission'
        ? Promise.resolve({
            ...review,
            check: { ...review.check!, passed, total },
            task: {
              ...review.task,
              criteria: [
                { id: C1, name: 'Loop', description: '', maxPoints: 1, kind: 'ai' },
                { id: C2, name: 'Digits', description: '', maxPoints: 2, kind: 'ai' },
                { id: C3, name: 'Runs', description: '', maxPoints: 10, kind: 'runs' },
              ],
            },
            scoreRecords: [C1, C2, C3].map((criterionId, i) => ({
              ...first!,
              id: id(`d${i + 1}`),
              criterionId,
              state,
              points: state === 'confirmed' ? 1 : null,
              suggestion: {
                ...first!.suggestion!,
                source: i === 2 ? 'tests' : 'ai',
                points: points[i] ?? 0,
              },
            })),
          })
        : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review/${S1}`);
    await screen.findByText(/^review\.check /);
    expect(!!screen.queryByText('review.fewTestsPass')).toBe(warns);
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
    expect(screen.getByText('review.disagreesPoints {"points":"1; 2"}')).toBeTruthy();
    expect(screen.getByText('review.rounds {"rounds":2,"total":3}')).toBeTruthy();
  });

  it('shows the tables of an SQL test as SQL, and its rows cell by cell', async () => {
    const base = apiMock.getMockImplementation()!;
    const input = 'CREATE TABLE t(a TEXT DEFAULT "x\'y");';
    apiMock.mockImplementation((key: string, args: object) =>
      key === 'review.submission'
        ? Promise.resolve({
            ...review,
            task: {
              ...review.task,
              language: 'sql',
              tests: [{ id: id('72'), visibility: 'hidden', input, expectedOutput: 'a|1' }],
            },
            check: {
              version: 1,
              passed: 0,
              total: 1,
              tests: [
                {
                  testId: id('72'),
                  passed: false,
                  timedOut: false,
                  exitCode: 0,
                  stdout: 'a|2',
                  stderr: '',
                  durationMs: 1,
                },
              ],
            },
          })
        : base(key, args),
    );
    renderAt(fromQueue(S1));
    const [test] = await screen.findAllByRole('article');
    expect(test!.textContent).toContain(input);
    expect(test!.textContent).toContain('student.actualOutput:a|2');
    expect(test!.textContent).toContain('student.expectedOutput:a|1');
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
    // the button that was pressed is gone: the focus is on who comes next
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Bor (63240002)' }));
  });

  it("takes the focus from the page, where the frame put it, to the next student's name", async () => {
    const base = apiMock.getMockImplementation()!;
    let answer = () => {};
    apiMock.mockImplementation((key: string, args: { params: { submissionId: string } }) =>
      key === 'review.submission' && args.params.submissionId === S2
        ? new Promise((resolve) => (answer = () => resolve(base(key, args))))
        : base(key, args),
    );
    const main = document.body.appendChild(document.createElement('main'));
    onTestFinished(() => main.remove());
    main.tabIndex = -1;

    renderAt(fromQueue(S1));
    fireEvent.click(await screen.findByRole('button', { name: 'review.confirmAndNext' }));
    await screen.findByText('common.loading');
    main.focus(); // as AppFrame does while the next one loads
    await act(async () => answer());
    const name = await screen.findByRole('heading', { name: 'Bor (63240002)' });
    expect(document.activeElement).toBe(name);
  });

  it('leaves the focus on the link in the list that opened the submission', async () => {
    const base = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: unknown) =>
      key === 'review.queue' ? Promise.resolve(queueOf([item(S1, 'Bor')])) : base(key, args),
    );
    renderAt(`/exams/${EXAM}/review`);
    const link = await screen.findByRole('link', { name: /Digits/ });
    expect(document.title).toMatch(/^review\.open · Digits exam · /);
    link.focus();
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Bor (63240002)' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: /Digits/ }));
  });

  it('leaves the focus alone when the address is opened directly', async () => {
    renderAt(`/exams/${EXAM}/review/${S1}`);
    expect(await screen.findByRole('heading', { name: 'Bor (63240002)' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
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
