// @vitest-environment jsdom
import type { SubmissionListMember } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError } from '@/lib/api';
import { MembersPage } from './MembersPage';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const examId = crypto.randomUUID();
const member = (name: string, enrolmentNo: string): SubmissionListMember => ({
  userId: crypto.randomUUID(),
  name,
  enrolmentNo,
  tasks: [],
});
const bor = member('Bor', '63240001');
const ana = member('Ana', '63240002');

/** Answers submissions.list with `members` (or its error) and members.update with `update`. */
function renderPage(members: SubmissionListMember[] | Error, update: () => Promise<unknown>) {
  vi.mocked(api).mockImplementation(((key: string) =>
    key !== 'submissions.list'
      ? update()
      : members instanceof Error
        ? Promise.reject(members)
        : Promise.resolve({ members })) as typeof api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/exams/${examId}/students`]}>
        <Routes>
          <Route path="/exams/:examId/students" element={<MembersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const fieldOf = (name: string) =>
  screen.findByRole<HTMLInputElement>('textbox', {
    name: sl.accounts.members.enrolmentNoOf.replace('{{name}}', name),
  });
const rowOf = (field: HTMLElement) => field.closest('tr')!;
const saveIn = (row: HTMLElement) =>
  within(row).getByRole<HTMLButtonElement>('button', { name: sl.accounts.members.save });

describe('MembersPage', () => {
  it('lists the students in the order submissions.list gives, with their numbers', async () => {
    renderPage([bor, ana], () => Promise.reject(new Error('no update')));
    expect((await fieldOf('Bor')).value).toBe('63240001');
    expect((await fieldOf('Ana')).value).toBe('63240002');
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
      sl.accounts.members.name + sl.accounts.members.enrolmentNo,
      `Bor${sl.accounts.members.save}`,
      `Ana${sl.accounts.members.save}`,
    ]);
    expect(api).toHaveBeenCalledWith('submissions.list', { params: { examId } });
  });

  it('says so when the list fails to load', async () => {
    renderPage(new ApiClientError('FORBIDDEN', 403, 'no'), () => Promise.resolve({}));
    expect((await screen.findByRole('alert')).textContent).toBe(sl.errors.FORBIDDEN);
    expect(screen.queryByText(sl.accounts.members.empty)).toBeNull();
  });

  it('says so when no student has joined', async () => {
    renderPage([], () => Promise.reject(new Error('no update')));
    expect(await screen.findByText(sl.accounts.members.empty)).toBeTruthy();
  });

  it('saves a changed 8-digit number with members.update', async () => {
    renderPage([bor, ana], () => Promise.resolve({ ...ana, email: 'a@x.si', role: 'student' }));
    const field = await fieldOf('Ana');
    const save = saveIn(rowOf(field));
    expect(save.disabled).toBe(true); // unchanged
    for (const wrong of ['6324999', '6324abcd']) {
      fireEvent.change(field, { target: { value: wrong } });
      expect(save.disabled).toBe(true); // 7 digits, and 8 characters that aren't all digits
    }
    fireEvent.change(field, { target: { value: '63249999' } });
    fireEvent.click(save);
    expect((await within(rowOf(field)).findByText(sl.accounts.members.saved)).role).toBe('status');
    expect(api).toHaveBeenCalledWith('members.update', {
      params: { examId, userId: ana.userId },
      body: { enrolmentNo: '63249999' },
    });
  });

  it('shows a failed reload after a save as an error, not as saved', async () => {
    renderPage([bor, ana], () => Promise.resolve({ ...ana, email: 'a@x.si', role: 'student' }));
    const field = await fieldOf('Ana');
    vi.mocked(api).mockImplementation(((key: string) =>
      key === 'submissions.list'
        ? Promise.reject(new ApiClientError('INTERNAL', 500, 'down'))
        : Promise.resolve({ ...ana, email: 'a@x.si', role: 'student' })) as typeof api);
    fireEvent.change(field, { target: { value: '63249999' } });
    fireEvent.click(saveIn(rowOf(field)));

    expect((await within(rowOf(field)).findByRole('alert')).textContent).toBe(sl.errors.INTERNAL);
    expect(within(rowOf(field)).queryByText(sl.accounts.members.saved)).toBeNull();
    expect(field.value).toBe('63249999');
  });

  it('shows the stored number after a reload, so Save never writes an old one', async () => {
    const client = renderPage([bor, ana], () => Promise.reject(new Error('no update')));
    const field = await fieldOf('Ana');
    vi.mocked(api).mockImplementation((() =>
      Promise.resolve({ members: [bor, { ...ana, enrolmentNo: '63240009' }] })) as typeof api);
    await client.invalidateQueries();
    expect((await fieldOf('Ana')).value).toBe('63240009');
    expect(saveIn(rowOf(field)).disabled).toBe(true);
  });

  it("shows ENROLMENT_TAKEN next to that student's field, until the number changes", async () => {
    renderPage([bor, ana], () =>
      Promise.reject(new ApiClientError('ENROLMENT_TAKEN', 409, 'taken')),
    );
    const field = await fieldOf('Ana');
    fireEvent.change(field, { target: { value: '63240001' } });
    fireEvent.click(saveIn(rowOf(field)));
    const alert = await within(rowOf(field)).findByRole('alert');
    expect(alert.textContent).toBe(sl.errors.ENROLMENT_TAKEN);
    expect(field.getAttribute('aria-describedby')).toBe(alert.id);
    expect(within(rowOf(await fieldOf('Bor'))).queryByRole('alert')).toBeNull();

    fireEvent.change(field, { target: { value: '63240009' } });
    expect(within(rowOf(field)).queryByRole('alert')).toBeNull();
  });
});
