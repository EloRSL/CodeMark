// @vitest-environment jsdom
import type { ExamSummary, Me } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setLocale } from '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError, NetworkError } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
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
// Differs from `exam` in every field.
const otherExam: ExamSummary = {
  id: crypto.randomUUID(),
  title: 'Practice round',
  state: 'open',
  opensAt: '2026-12-03T08:00:00.000Z',
  closesAt: '2026-12-03T09:00:00.000Z',
  currentVersion: 2,
  role: 'student',
  practice: true,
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

/** Answers exams.list with `exams` (or its error) and exams.join with `join`. */
function renderPage(me: Me, exams: ExamSummary[] | Error, join: () => Promise<unknown>) {
  vi.mocked(api).mockImplementation(((key: string) =>
    key !== 'exams.list'
      ? join()
      : exams instanceof Error
        ? Promise.reject(exams)
        : Promise.resolve({ exams })) as typeof api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<StudentHomePage me={me} />} />
          <Route path="/exams/:examId" element={<p>exam page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const field = (name: string) => screen.queryByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name)!, { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: sl.accounts.home.join }));

describe('StudentHomePage', () => {
  it("lists the student's exams with links to them", async () => {
    renderPage(ana, [exam, otherExam], () => Promise.reject(new Error('no join')));
    const links = await screen.findAllByRole('link');
    // 10:10 and 08:00 UTC are 11:10 and 9:00 in Ljubljana.
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      [`/exams/${examId}`, 'Gate exam'],
      [`/exams/${otherExam.id}`, 'Practice round'],
    ]);
    expect(screen.queryByText(sl.accounts.home.noExams)).toBeNull();
    expect(screen.queryByText(sl.common.loading)).toBeNull();
    expect(document.title).toBe(`${sl.accounts.home.myExams} · CodeMark`);
  });

  it('writes the time of an exam that ends another day, and of one without an end', async () => {
    const overnight = { ...exam, closesAt: '2026-12-02T08:00:00.000Z' };
    const endless = { ...otherExam, closesAt: null };
    renderPage(ana, [overnight, endless], () => Promise.reject(new Error('no join')));
    expect(await screen.findByText('11:10–2. 12. 2026 09:00')).toBeTruthy();
    expect(screen.getByText('od 09:00, brez roka')).toBeTruthy();
  });

  it('writes the opening time in English in full, without seconds (#179)', async () => {
    setLocale('en');
    onTestFinished(() => setLocale('sl'));
    renderPage(ana, [exam], () => Promise.reject(new Error('no join')));
    expect(await screen.findByText('1 December 2026')).toBeTruthy();
    expect(screen.getByText('11:10–12:10')).toBeTruthy();
  });

  // A scheduled exam isn't open yet: grey like a closed one, never the warning colour of a draft.
  it.each([
    ['draft', 'draft'],
    ['scheduled', 'closed'],
    ['open', 'open'],
    ['closed', 'closed'],
    ['released', 'closed'],
  ] as const)('shows a %s exam with the %s badge', async (state, variant) => {
    renderPage(ana, [{ ...exam, state }], () => Promise.reject(new Error('no join')));
    const badge = await screen.findByText(sl.exams.states[state]);
    expect(badge.getAttribute('data-variant')).toBe(variant);
  });

  it('says so when the list fails to load', async () => {
    renderPage(ana, new ApiClientError('INTERNAL', 500, 'down'), () => Promise.resolve({ examId }));
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(screen.queryByText(sl.accounts.home.noExams)).toBeNull();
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

  it("holds the join code to the contract's 4 to 32 characters", async () => {
    renderPage(ana, [], () => Promise.resolve({ examId }));
    // jsdom doesn't check minLength (only typing makes a value too short), so the test reads the limits.
    const code = field(sl.accounts.home.joinCode)!;
    expect([
      code.hasAttribute('required'),
      code.getAttribute('minLength'),
      code.getAttribute('maxLength'),
    ]).toEqual([true, '4', '32']);
  });

  it('asks for the number while the account has none, and waits for 8 digits', async () => {
    const client = renderPage({ ...ana, enrolmentNo: null }, [], () => Promise.resolve({ examId }));
    client.setQueryData(ME_QUERY_KEY, { ...ana, enrolmentNo: null });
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
    // The join set the account's number, so the next form must not ask for it again.
    expect(client.getQueryState(ME_QUERY_KEY)?.isInvalidated).toBe(true);
  });

  it("shows each try's error and stays on the page, naming the code when it's unknown", async () => {
    const errors = [
      new ApiClientError('ENROLMENT_TAKEN', 409, 'taken'),
      new ApiClientError('NOT_FOUND', 404, 'no exam'),
      new NetworkError('offline'),
    ];
    renderPage(ana, [], () => Promise.reject(errors.shift()));
    type(sl.accounts.home.joinCode, 'AB12CD');
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(
      sl.errors.ENROLMENT_TAKEN + sl.accounts.home.checkNumber,
    );

    // the error belongs to the field it is about
    const wrong = () =>
      [sl.accounts.home.joinCode, sl.accounts.home.enrolmentNo].map((label) => {
        const input = field(label)!;
        const error = document.getElementById(input.getAttribute('aria-describedby') ?? '');
        return [input.getAttribute('aria-invalid'), error?.textContent];
      });
    expect(wrong()).toEqual([
      ['false', undefined],
      ['true', sl.errors.ENROLMENT_TAKEN + sl.accounts.home.checkNumber],
    ]);

    submit();
    await screen.findByText(sl.accounts.home.codeNotFound);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      sl.accounts.home.codeNotFound,
    ]);
    expect(wrong()).toEqual([
      ['true', sl.accounts.home.codeNotFound],
      ['false', undefined],
    ]);

    // a lost connection is about neither field
    submit();
    await screen.findByText(sl.common.networkError);
    expect(wrong()).toEqual([
      ['false', undefined],
      ['false', undefined],
    ]);
    expect(screen.queryByText('exam page')).toBeNull();
  });
});

describe('StudentHomePage, a refused enrolment number', () => {
  it.each(['ENROLMENT_NOT_LISTED', 'ENROLMENT_TAKEN'] as const)(
    'asks for the number again after %s and sends the corrected one (#133)',
    async (code) => {
      let calls = 0;
      renderPage(ana, [], () =>
        ++calls === 1
          ? Promise.reject(new ApiClientError(code, 409, 'refused'))
          : Promise.resolve({ examId }),
      );
      expect(field(sl.accounts.home.enrolmentNo)).toBeNull();

      type(sl.accounts.home.joinCode, 'ABCD');
      submit();
      await screen.findByText(sl.errors[code]);
      expect(field(sl.accounts.home.enrolmentNo)).toHaveProperty('value', '63240001');
      expect(document.activeElement).toBe(field(sl.accounts.home.enrolmentNo));
      expect(screen.getByText(sl.accounts.home.checkNumber)).toBeTruthy();

      type(sl.accounts.home.enrolmentNo, '63240002');
      submit();
      await screen.findByText('exam page');
      expect(api).toHaveBeenCalledWith('exams.join', {
        body: { joinCode: 'ABCD', enrolmentNo: '63240002' },
      });
    },
  );

  it('keeps the number hidden after another error, as a wrong join code', async () => {
    renderPage(ana, [], () => Promise.reject(new ApiClientError('NOT_FOUND', 404, 'no exam')));
    type(sl.accounts.home.joinCode, 'ABCD');
    submit();
    await screen.findByText(sl.accounts.home.codeNotFound);
    expect(field(sl.accounts.home.enrolmentNo)).toBeNull();
    expect(screen.queryByText(sl.accounts.home.checkNumber)).toBeNull();
  });
});
