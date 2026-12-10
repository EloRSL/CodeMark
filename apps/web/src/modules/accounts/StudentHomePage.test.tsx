// @vitest-environment jsdom
import type { ExamSummary, Me } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError } from '@/lib/api';
import { StudentHomePage } from './StudentHomePage';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const examId = crypto.randomUUID();
const exam: ExamSummary = {
  id: examId,
  title: 'Gate exam',
  state: 'scheduled',
  opensAt: '2026-12-01T10:10:00.000Z',
  closesAt: '2026-12-01T11:10:00.000Z',
  currentVersion: 1,
  role: 'student',
  practice: false,
};
const ana: Me = {
  id: crypto.randomUUID(),
  email: 'ana@example.com',
  name: 'Ana',
  role: 'student',
  enrolmentNo: '63240001',
  locale: 'sl',
  demo: true,
};

/** Answers exams.list with `exams` and exams.join with `join`. */
function renderPage(me: Me, exams: ExamSummary[], join: () => Promise<unknown>) {
  vi.mocked(api).mockImplementation(((key: string) =>
    key === 'exams.list' ? Promise.resolve({ exams }) : join()) as typeof api);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<StudentHomePage me={me} />} />
          <Route path="/exams/:examId" element={<p>exam page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const field = (name: string) => screen.queryByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name)!, { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: sl.accounts.home.join }));

describe('StudentHomePage', () => {
  it("lists the student's exams with links to them", async () => {
    renderPage(ana, [exam], () => Promise.reject(new Error('no join')));
    const link = await screen.findByRole('link', { name: /Gate exam/ });
    expect(link.getAttribute('href')).toBe(`/exams/${examId}`);
    expect(link.textContent).toContain(sl.exams.states.scheduled);
    expect(link.textContent).toContain(
      new Date(exam.opensAt).toLocaleString('sl', { timeZone: 'Europe/Ljubljana' }),
    );
  });

  it('says so when the student has no exams', async () => {
    renderPage(ana, [], () => Promise.reject(new Error('no join')));
    expect(await screen.findByText(sl.accounts.home.noExams)).toBeTruthy();
  });

  it("joins with the account's number and opens the exam", async () => {
    renderPage(ana, [], () => Promise.resolve({ examId }));
    expect(field(sl.accounts.home.enrolmentNo)).toBeNull();
    type(sl.accounts.home.joinCode, 'ab12cd');
    submit();
    expect(await screen.findByText('exam page')).toBeTruthy();
    expect(api).toHaveBeenCalledWith('exams.join', {
      body: { joinCode: 'ab12cd', enrolmentNo: '63240001' },
    });
  });

  it('asks for the number while the account has none, and waits for 8 digits', async () => {
    renderPage({ ...ana, enrolmentNo: null }, [], () => Promise.resolve({ examId }));
    const join = screen.getByRole<HTMLButtonElement>('button', { name: sl.accounts.home.join });
    type(sl.accounts.home.joinCode, 'AB12CD');
    for (const short of ['', '6324999', '6324 001']) {
      type(sl.accounts.home.enrolmentNo, short);
      expect(join.disabled).toBe(true);
    }
    type(sl.accounts.home.enrolmentNo, '63249999');
    submit();
    expect(await screen.findByText('exam page')).toBeTruthy();
    expect(api).toHaveBeenCalledWith('exams.join', {
      body: { joinCode: 'AB12CD', enrolmentNo: '63249999' },
    });
  });

  it("shows the error's translation and stays on the page", async () => {
    renderPage(ana, [], () => Promise.reject(new ApiClientError('ENROLMENT_TAKEN', 409, 'taken')));
    type(sl.accounts.home.joinCode, 'AB12CD');
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.ENROLMENT_TAKEN);
    expect(screen.queryByText('exam page')).toBeNull();
  });
});
