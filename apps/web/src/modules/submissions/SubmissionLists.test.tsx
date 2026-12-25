// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type SubmissionListMember } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError } from '@/lib/api';
import { ExamOverview } from '@/modules/exams/ExamOverview';
import { HiddenTestsCard, SubmissionCounts, SubmissionLists } from './SubmissionLists';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const examId = crypto.randomUUID();
// 11:30 in Ljubljana (CET)
const closesAt = '2026-12-15T10:30:00.000Z';
const task = (submissions: number, lateAt?: string) => ({
  taskId: crypto.randomUUID(),
  submissions,
  lastArrivedAt: null,
  countedSubmissionId: null,
  lateWaiting: lateAt ? [{ submissionId: crypto.randomUUID(), arrivedAt: lateAt }] : [],
  checked: false,
});
const ana: SubmissionListMember = {
  userId: crypto.randomUUID(),
  name: 'Ana',
  enrolmentNo: '63240001',
  finishedAt: '2026-12-15T09:55:00.000Z',
  tasks: [task(2), task(1, '2026-12-15T10:34:00.000Z')],
};
const bor: SubmissionListMember = {
  userId: crypto.randomUUID(),
  name: 'Bor',
  enrolmentNo: null,
  finishedAt: null,
  tasks: [task(0), task(0)],
};
const lateId = ana.tasks[1]!.lateWaiting[0]!.submissionId;

function renderLists(
  list: () => Promise<unknown>,
  decide: () => Promise<unknown> = () => Promise.resolve({ ok: true }),
) {
  vi.mocked(api).mockImplementation(((key: string) =>
    key === 'submissions.list' ? list() : decide()) as typeof api);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SubmissionCounts examId={examId} />
      <SubmissionLists examId={examId} closesAt={closesAt} />
    </QueryClientProvider>,
  );
}
const tables = () => screen.findAllByRole('table');
const rows = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .map((row) => row.textContent);
const acceptName = 'Sprejmi: Ana, 2. naloga, 15. 12. 2026 11:34';
const rejectName = 'Zavrni: Ana, 2. naloga, 15. 12. 2026 11:34';

describe('SubmissionLists', () => {
  it('shows who joined, what they submitted and who finished', async () => {
    renderLists(() => Promise.resolve({ members: [ana, bor] }));
    const [students] = await tables();
    expect(rows(students!)).toEqual([
      'ŠtudentVpisna številkaOddane naloge · zaključek',
      'Ana632400012 od 2 · zaključek ob 10:55',
      'Bor0 od 2',
    ]);
    expect(screen.getByText('Pridruženi študenti: 2')).toBeTruthy();
    expect(screen.getByText('Študenti, ki so oddali vse naloge: 1')).toBeTruthy();
    expect(screen.getByText('Oddane naloge: 2 od 4')).toBeTruthy();
  });

  it('says so when no student has joined', async () => {
    renderLists(() => Promise.resolve({ members: [] }));
    expect(await screen.findByText(sl.accounts.members.empty)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says so when the list fails to load', async () => {
    renderLists(() => Promise.reject(new ApiClientError('FORBIDDEN', 403, 'no')));
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.FORBIDDEN);
  });

  it.each([
    ['accepted', acceptName, sl.submissions.late.accepted],
    ['rejected', rejectName, sl.submissions.late.rejected],
  ])('decides %s and keeps the row with the decision', async (decision, button, shown) => {
    let decided = false;
    renderLists(
      () =>
        Promise.resolve({
          members: decided
            ? [{ ...ana, tasks: [ana.tasks[0]!, { ...ana.tasks[1]!, lateWaiting: [] }] }, bor]
            : [ana, bor],
        }),
      () => {
        decided = true;
        return Promise.resolve({ ok: true });
      },
    );
    const [, late] = await tables();
    expect(rows(late!)[1]).toContain('2. naloga15. 12. 2026 11:34 · 4 min');
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByText(shown)).toBeTruthy();
    expect(api).toHaveBeenCalledWith('submissions.lateDecision', {
      params: { submissionId: lateId },
      body: { decision },
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: button })).toBeNull());
  });

  it('lists late work by arrival with its task, and a decision takes only its own row', async () => {
    const borLate = { ...bor, tasks: [task(1, '2026-12-15T10:32:00.000Z'), task(0)] };
    // the list still has Ana's: a poll that started before the decision
    renderLists(() => Promise.resolve({ members: [ana, borLate] }));
    const [, late] = await tables();
    expect(rows(late!).slice(1)).toEqual([
      expect.stringMatching(/^Bor1\. naloga15\. 12\. 2026 11:32 · 2 min/),
      expect.stringMatching(/^Ana2\. naloga15\. 12\. 2026 11:34 · 4 min/),
    ]);
    fireEvent.click(screen.getByRole('button', { name: acceptName }));
    expect(await screen.findByText(sl.submissions.late.accepted)).toBeTruthy();
    expect(rows(late!)).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Sprejmi: Bor, 1. naloga, 15. 12. 2026 11:32' }));
    expect(screen.queryByRole('button', { name: acceptName })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: sl.submissions.late.title }),
    );
  });

  it('decides late work on a released exam too', async () => {
    vi.mocked(api).mockImplementation(((key: string) =>
      Promise.resolve(
        key === 'submissions.list' ? { members: [ana, bor] } : { ok: true },
      )) as typeof api);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ExamOverview
          professor={{
            role: 'professor',
            joinCode: 'ABCD-1234',
            exam: {
              id: examId,
              title: 'Exam',
              state: 'released',
              opensAt: '2026-12-15T08:30:00.000Z',
              closesAt,
              currentVersion: 1,
              role: 'professor',
              practice: false,
            },
            settings: DEFAULT_SETTINGS,
            draft: { schemaVersion: 1, tasks: [] },
            versions: [],
            finalVersionTasks: [],
            adjustments: [],
          }}
          // a closed exam's overview has no settings to change
          settings={{} as never}
          versions={null}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: acceptName }));
    expect(await screen.findByText(sl.submissions.late.accepted)).toBeTruthy();
    expect(api).toHaveBeenCalledWith('submissions.lateDecision', {
      params: { submissionId: lateId },
      body: { decision: 'accepted' },
    });
    // nobody joins or closes it any more
    expect(screen.queryByText('ABCD-1234')).toBeNull();
    expect(screen.queryByLabelText(sl.exams.fields.closesAt)).toBeNull();
  });

  it('says that someone else already decided, and reloads the list', async () => {
    let decided = false;
    renderLists(
      () => Promise.resolve({ members: decided ? [bor] : [ana, bor] }),
      () => {
        decided = true;
        return Promise.reject(new ApiClientError('CONFLICT', 409, 'decided'));
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: acceptName }));
    expect((await screen.findByRole('alert')).textContent).toBe(sl.submissions.late.alreadyDecided);
    await waitFor(() => expect(screen.queryByRole('button', { name: acceptName })).toBeNull());
    expect(screen.queryByText(sl.submissions.late.accepted)).toBeNull();
  });

  it('shows another failure and keeps the buttons', async () => {
    renderLists(
      () => Promise.resolve({ members: [ana, bor] }),
      () => Promise.reject(new ApiClientError('INTERNAL', 500, 'down')),
    );
    fireEvent.click(await screen.findByRole('button', { name: rejectName }));
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(screen.getByRole('button', { name: rejectName })).toBeTruthy();
  });
});

describe('HiddenTestsCard', () => {
  const counted = (checked: boolean) => ({
    ...task(1),
    countedSubmissionId: crypto.randomUUID(),
    checked,
  });
  const show = (checkedBy: string[], tasks: SubmissionListMember['tasks']) => {
    vi.mocked(api).mockResolvedValue({ members: [{ ...ana, tasks }], checkedBy } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HiddenTestsCard examId={examId} />
      </QueryClientProvider>,
    );
  };

  it.each([
    [['sandbox'], [counted(true)], 'Preveril: strežniški peskovnik', false],
    [['browser'], [counted(true)], 'Preveril: vaš brskalnik', false],
    [
      ['sandbox', 'browser'],
      [counted(true), counted(false)],
      'Preverila: strežniški peskovnik in vaš brskalnik',
      true,
    ],
    [[], [counted(false)], sl.submissions.hiddenTests.none, false],
  ])('says who checked (%j)', async (checkedBy, tasks, text, waiting) => {
    show(checkedBy, tasks);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText(sl.submissions.hiddenTests.waiting) !== null).toBe(waiting);
  });

  it('shows nothing while there is nothing to check', async () => {
    show([], [task(0)]);
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
