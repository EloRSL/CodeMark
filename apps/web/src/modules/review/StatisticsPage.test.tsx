// @vitest-environment jsdom
import type { ExamStatistics } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/lib/api';
import { StatisticsPage } from './StatisticsPage';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
    i18n: { language: 'sl' },
  }),
}));
vi.mock('@/components/ui/app-header', () => ({ HeaderSlot: () => null }));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));
afterEach(cleanup);

const statistics: ExamStatistics = {
  students: 3,
  submitted: 2,
  graded: 2,
  max: 6,
  averageGrade: 7.5,
  medianGrade: 7.5,
  averagePoints: 4,
  averagePercent: 66.6,
  passed: 1,
  grades: [1, 0, 0, 0, 0, 1],
  ai: { count: 3, total: 4, higher: 1, lower: 0 },
  tasks: [
    {
      taskId: '00000000-0000-4000-8000-0000000000a1',
      title: 'Easy',
      averagePercent: 90,
      tests: { count: 9, total: 10 },
      ai: { count: 2, total: 2 },
    },
    {
      taskId: '00000000-0000-4000-8000-0000000000a2',
      title: 'Hard',
      averagePercent: 40,
      tests: { count: 1, total: 4 },
      ai: { count: 1, total: 2 },
    },
  ],
};

function renderPage(answer: () => Promise<unknown>) {
  apiMock.mockImplementation((key: string) =>
    key === 'review.statistics' ? answer() : new Promise(() => undefined),
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <StatisticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('StatisticsPage', () => {
  it('lists the tasks from the hardest', async () => {
    renderPage(() => Promise.resolve(statistics));
    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    expect(rows.map((row) => row.querySelector('td')?.textContent)).toEqual([
      undefined,
      'Hard',
      'Easy',
    ]);
    expect(rows[1]!.textContent).toMatch(/25\s%/); // Slovene spaces the sign
    expect(document.title).toMatch(/^statistics\.title · /);
  });

  it('names the grade of each count for a screen reader', async () => {
    renderPage(() => Promise.resolve(statistics));
    const bars = (await screen.findAllByRole('listitem')).map(
      (bar) => bar.querySelector('.sr-only')!.textContent,
    );
    expect(bars).toHaveLength(6);
    expect(bars[5]).toBe('statistics.gradeCount {"grade":10,"count":1}');
  });

  it('shows no made-up numbers before anything is confirmed', async () => {
    renderPage(() =>
      Promise.resolve({
        ...statistics,
        graded: 0,
        averageGrade: null,
        medianGrade: null,
        averagePoints: null,
        averagePercent: null,
        passed: 0,
        grades: [0, 0, 0, 0, 0, 0],
        ai: { count: 0, total: 0, higher: 0, lower: 0 },
        tasks: statistics.tasks.map((task) => ({
          ...task,
          averagePercent: null,
          tests: { count: 0, total: 0 },
          ai: { count: 0, total: 0 },
        })),
      }),
    );
    await screen.findByRole('table');
    // right after the exam closes: every share would divide by 0
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
    expect(screen.getByText('statistics.noGrades')).toBeTruthy();
    expect(screen.queryByText('statistics.averageGrade')).toBeNull();
  });

  it('warns about ungraded students', async () => {
    renderPage(() => Promise.resolve({ ...statistics, graded: 1 }));
    expect(await screen.findByText(/statistics\.notGraded/)).toBeTruthy();
  });

  it('shows the error of a refused request', async () => {
    renderPage(() => Promise.reject(new ApiClientError('CONFLICT', 409, 'not closed')));
    expect((await screen.findByRole('alert')).textContent).toContain('errors.CONFLICT');
  });
});
