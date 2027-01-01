// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import '@/i18n';
import i18n from 'i18next';
import { api } from '@/lib/api';
import { ExamsPage } from './ExamsPage';

vi.mock('@/lib/api', () => ({
  api: vi.fn(),
  errorKey: () => 'errors.INTERNAL',
}));

vi.mock('@/lib/me', () => ({
  useMe: () => ({ me: { role: 'professor' }, isLoading: false, error: null }),
}));

const apiMock = vi.mocked(api) as unknown as ReturnType<typeof vi.fn>;

// Two exams that differ in every field.
const draft = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Programiranje 1 · Kolokvij',
  state: 'draft',
  opensAt: '2027-02-01T09:00:00.000Z',
  closesAt: '2027-02-01T11:00:00.000Z',
  currentVersion: 1,
  role: 'professor',
  practice: false,
};
const closed = {
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Algoritmi · Vmesni test',
  state: 'closed',
  opensAt: '2027-01-10T09:00:00.000Z',
  closesAt: '2027-01-10T10:00:00.000Z',
  currentVersion: 3,
  role: 'professor',
  practice: true,
};

// jsdom has none; the checkbox of Radix measures itself with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(async () => {
  apiMock.mockReset();
  apiMock.mockImplementation(async (name: string) => {
    if (name === 'exams.list') return { exams: [] };
    if (name === 'exams.create') return draft;
    throw new Error(`unexpected ${name}`);
  });
  await i18n.changeLanguage('sl');
});

afterEach(cleanup);

const skipped =
  'Ta čas v Ljubljani ne obstaja: tisto noč se ura premakne naprej za eno uro. Izberite drug čas.';

function renderPage() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ExamsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The error under a field, found by the label of the field. */
function errorOf(label: string) {
  const field = screen.getByLabelText(label).closest('[data-slot=field]');
  return field?.querySelector('[role=alert]')?.textContent ?? null;
}

/** The error a screen reader reads with a field. */
function describedBy(label: string) {
  const id = screen.getByLabelText(label).getAttribute('aria-describedby');
  return id && document.getElementById(id)!.textContent;
}

function fillCreateForm(opensAt: string, closesAt: string) {
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
  fireEvent.change(screen.getByLabelText('Naslov izpita'), { target: { value: 'Exam' } });
  fireEvent.change(screen.getByLabelText('Čas odpiranja'), { target: { value: opensAt } });
  fireEvent.change(screen.getByLabelText('Čas zapiranja'), { target: { value: closesAt } });
  return {
    opens: errorOf('Čas odpiranja'),
    closes: errorOf('Čas zapiranja'),
    create: screen.getByRole('button', { name: 'Ustvari izpit' }),
  };
}

describe('ExamsPage create form', () => {
  it("sets the contract's limit on the title", () => {
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    expect(screen.getByLabelText('Naslov izpita').getAttribute('maxlength')).toBe('200');
  });

  it('says under the right field that a spring-forward time does not exist', () => {
    const first = fillCreateForm('2027-03-28T02:30', '2027-03-28T10:00');
    expect(first).toMatchObject({ opens: skipped, closes: null });
    expect([describedBy('Čas odpiranja'), describedBy('Čas zapiranja')]).toEqual([skipped, null]);
    expect(document.title).toBe('Izpiti · CodeMark');
    expect(first.create).toHaveProperty('disabled', true);
    cleanup();
    const second = fillCreateForm('2027-03-27T10:00', '2027-03-28T02:15');
    expect(second).toMatchObject({ opens: null, closes: skipped });
    expect([describedBy('Čas odpiranja'), describedBy('Čas zapiranja')]).toEqual([null, skipped]);
    expect(second.create).toHaveProperty('disabled', true);
    cleanup();
    expect(fillCreateForm('2027-03-28T03:30', '2027-03-28T10:00').create).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('says under the closing time that it must be after the opening (#127)', () => {
    const message = 'Čas zapiranja mora biti po času odpiranja.';
    for (const closesAt of ['2027-01-10T09:00', '2027-01-10T10:00']) {
      const before = fillCreateForm('2027-01-10T10:00', closesAt);
      expect(before).toMatchObject({ opens: null, closes: message });
      expect(describedBy('Čas zapiranja')).toBe(message);
      expect(before.create).toHaveProperty('disabled', true);
      cleanup();
    }
    const after = fillCreateForm('2027-01-10T10:00', '2027-01-10T10:01');
    expect(after).toMatchObject({ opens: null, closes: null });
    expect(after.create).toHaveProperty('disabled', false);
  });

  it('asks for a title that is more than spaces', () => {
    const { create } = fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.change(screen.getByLabelText('Naslov izpita'), { target: { value: '  ' } });
    expect(create).toHaveProperty('disabled', true);
  });

  it('stays on the screen when the year has five digits, and lets it have only four', () => {
    expect(fillCreateForm('20270-01-10T10:00', '20270-01-10T12:00')).toMatchObject({
      opens: null,
      closes: null,
    });
    for (const label of ['Čas odpiranja', 'Čas zapiranja']) {
      expect(screen.getByLabelText(label).getAttribute('max')).toBe('9999-12-31T23:59');
    }
  });

  it('keeps the dialog open while the exam is being created, so a failure is seen', async () => {
    let fail: (error: Error) => void = () => {};
    apiMock.mockImplementation((name: string) =>
      name === 'exams.list'
        ? Promise.resolve({ exams: [] })
        : new Promise((_, reject) => (fail = reject)),
    );
    const { create } = fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.click(create);
    const cancel = screen.getByRole('button', { name: 'Prekliči' });
    await waitFor(() => expect(cancel).toHaveProperty('disabled', true));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    const dialog = screen.getByRole('dialog');
    fail(new Error('boom'));
    await within(dialog).findByRole('alert');
    fireEvent.click(cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
  });

  it('creates the exam, closes the dialog and says so', async () => {
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.click(screen.getByRole('button', { name: 'Ustvari izpit' }));
    await screen.findByText('Izpit je bil uspešno ustvarjen.');
    expect(apiMock).toHaveBeenCalledWith('exams.create', {
      body: {
        title: 'Exam',
        opensAt: '2027-01-10T09:00:00.000Z',
        closesAt: '2027-01-10T11:00:00.000Z',
        practice: false,
      },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    // The list is still the empty one, and the page must not deny what it just said.
    expect(screen.queryByText('Ustvarili še niste nobenega izpita.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
    expect(screen.getByLabelText('Naslov izpita')).toHaveProperty('value', '');
    expect(screen.queryByText('Izpit je bil uspešno ustvarjen.')).toBeNull();
  });

  it('closes the message about the new exam with its x', async () => {
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.click(screen.getByRole('button', { name: 'Ustvari izpit' }));
    await screen.findByText('Izpit je bil uspešno ustvarjen.');

    fireEvent.click(screen.getByRole('button', { name: 'Zapri' }));
    await waitFor(() => expect(screen.queryByText('Izpit je bil uspešno ustvarjen.')).toBeNull());
  });

  it('keeps the dialog open and shows the error when creating fails', async () => {
    apiMock.mockImplementation(async (name: string) => {
      if (name === 'exams.list') return { exams: [] };
      throw new Error('boom');
    });
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.click(screen.getByRole('button', { name: 'Ustvari izpit' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('alert');
    expect(screen.getByLabelText('Naslov izpita')).toHaveProperty('value', 'Exam');
  });

  it('closes the dialog with Cancel and with Escape, and keeps nothing typed', () => {
    const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    fireEvent.click(screen.getByRole('button', { name: 'Prekliči' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
    expect(['Naslov izpita', 'Čas odpiranja', 'Čas zapiranja'].map(value)).toEqual(['', '', '']);
    fireEvent.click(screen.getByRole('checkbox', { name: /Vadbeni izpit/ }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
  });

  it('hides the closing time of a practice exam and sends no closing time', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Nov izpit' }));
    fireEvent.change(screen.getByLabelText('Naslov izpita'), { target: { value: 'Vaje' } });
    fireEvent.change(screen.getByLabelText('Čas odpiranja'), {
      target: { value: '2027-01-10T10:00' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Vadbeni izpit/ }));
    expect(screen.queryByLabelText('Čas zapiranja')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ustvari izpit' }));
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith('exams.create', {
        body: {
          title: 'Vaje',
          opensAt: '2027-01-10T09:00:00.000Z',
          closesAt: null,
          practice: true,
        },
      }),
    );
  });
});

describe('ExamsPage list', () => {
  it('shows each exam with its state and its action', async () => {
    apiMock.mockImplementation(async () => ({ exams: [draft, closed] }));
    renderPage();
    const first = (await screen.findByText(draft.title)).closest('a')!;
    const second = screen.getByText(closed.title).closest('a')!;
    expect(first.getAttribute('href')).toBe(`/exams/${draft.id}`);
    expect(second.getAttribute('href')).toBe(`/exams/${closed.id}`);
    expect(within(first).getByText('Osnutek')).toBeTruthy();
    expect(within(first).getByText('Uredi')).toBeTruthy();
    expect(within(second).getByText('Zaprt')).toBeTruthy();
    expect(within(second).getByText('Preglej in oceni')).toBeTruthy();
  });

  it('writes the opening time in Ljubljana time without seconds, in both languages (#179)', async () => {
    apiMock.mockImplementation(async () => ({ exams: [draft] }));
    renderPage();
    const row = (await screen.findByText(draft.title)).closest('a')!;
    expect(within(row).getByText('1. 2. 2027 10:00')).toBeTruthy();
    cleanup();

    await i18n.changeLanguage('en');
    renderPage();
    const english = (await screen.findByText(draft.title)).closest('a')!;
    expect(within(english).getByText('1 February 2027 10:00')).toBeTruthy();
  });

  it.each([
    ['scheduled', 'Načrtovan', 'Uredi'],
    ['open', 'Odprt', 'Spremljaj'],
    ['released', 'Objavljen', 'Preglej in oceni'],
  ])('shows the state and the action of an exam that is %s', async (state, badge, action) => {
    apiMock.mockImplementation(async () => ({ exams: [draft, { ...closed, state }] }));
    renderPage();
    const row = (await screen.findByText(closed.title)).closest('a')!;
    expect(within(row).getByText(badge)).toBeTruthy();
    expect(within(row).getByText(action)).toBeTruthy();
  });

  it('sorts the exams and shows them in pages', async () => {
    const exams = [3, 1, 6, 2, 5, 4].map((day) => ({
      ...draft,
      id: `${day}1111111-1111-4111-8111-111111111111`,
      title: `Exam ${'FBDACE'[day - 1]}`, // the order of the titles isn't the order of the days
      opensAt: `2027-01-0${day}T09:00:00.000Z`,
    }));
    apiMock.mockImplementation(async () => ({ exams }));
    renderPage();
    await screen.findByText('Exam A');
    const titles = () => screen.getAllByText(/^Exam /).map((e) => e.textContent!.slice(-1));
    const choose = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(titles().join('')).toBe('ECADBF');
    for (const label of ['Razvrsti', 'Izpitov na stran'])
      // the shared Select, with its own arrow (#193)
      expect(screen.getByLabelText(label).className).toContain('appearance-none');
    choose('Razvrsti', 'opening-oldest');
    expect(titles().join('')).toBe('FBDACE');
    choose('Razvrsti', 'title-desc');
    expect(titles().join('')).toBe('FEDCBA');
    choose('Razvrsti', 'title-asc');
    choose('Izpitov na stran', '5');
    expect(titles().join('')).toBe('ABCDE');
    fireEvent.click(screen.getByRole('button', { name: 'Naslednja' }));
    expect(titles().join('')).toBe('F');
    choose('Razvrsti', 'title-desc'); // a new order starts on the first page
    expect(titles().join('')).toBe('FEDCB');
  });

  it('says that there are no exams yet, with nothing to search or sort', async () => {
    renderPage();
    expect(await screen.findByText('Ustvarili še niste nobenega izpita.')).toBeTruthy();
    expect(screen.queryByText('Noben izpit ne ustreza iskanju.')).toBeNull();
    expect(screen.queryByLabelText('Išči po naslovu')).toBeNull();
  });

  it('says when no exam matches the search', async () => {
    apiMock.mockImplementation(async () => ({ exams: [draft, closed] }));
    renderPage();
    await screen.findByText(draft.title);
    fireEvent.change(screen.getByLabelText('Išči po naslovu'), { target: { value: 'zzz' } });
    expect(screen.getByText('Noben izpit ne ustreza iskanju.')).toBeTruthy();
    expect(screen.queryByText(draft.title)).toBeNull();
    expect(screen.queryByText('Ustvarili še niste nobenega izpita.')).toBeNull();
  });

  it('shows a failed request as a message', async () => {
    apiMock.mockImplementation(async () => {
      throw new Error('boom');
    });
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
