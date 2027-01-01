// @vitest-environment jsdom
import {
  DEFAULT_SETTINGS,
  type ExamForProfessor,
  type UpdateSettingsBody,
} from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router';
import { NetworkError } from '@/lib/api';
import { ExamPage } from './ExamPage';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

// The frame's header is tested in app-header.test.tsx; here it is a back link, and the page's sign-out question.
const { signOutGuard } = vi.hoisted(() => ({
  signOutGuard: { current: null as (() => Promise<boolean>) | null },
}));
vi.mock('@/components/ui/app-header', async () => {
  const { Link } = await import('react-router');
  return {
    HeaderSlot: ({ back }: { back?: string }) => (back ? <Link to={back}>common.back</Link> : null),
    useSignOutGuard: (guard: () => Promise<boolean>) => {
      signOutGuard.current = guard;
    },
  };
});

// The server's clock is polled by exams.status, which these tests don't send.
vi.mock('@/lib/status', () => ({
  useExamStatus: () => ({ status: {}, serverOffsetMs: 0, error: null, refresh: () => undefined }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sl' } }),
}));

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: apiMock,
}));

const now = '2026-12-01T10:30:00.000Z'; // 11:30 in Ljubljana, half an hour after the opening
let server: ExamForProfessor;
let sent: UpdateSettingsBody[];
let saveDone: Promise<void>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  server = {
    role: 'professor',
    exam: {
      id: '00000000-0000-4000-8000-000000000120',
      title: 'Test exam',
      state: 'open',
      opensAt: '2026-12-01T10:00:00.000Z',
      closesAt: '2026-12-01T12:00:00.000Z',
      currentVersion: 1,
      role: 'professor',
      practice: false,
    },
    joinCode: 'TEST-CODE',
    settings: DEFAULT_SETTINGS,
    draft: { schemaVersion: 1, tasks: [] },
    draftRev: 0,
    finalVersionTasks: [],
    versions: [],
    adjustments: [],
    criterionAdjustments: [],
  };
  sent = [];
  saveDone = Promise.resolve();
  apiMock.mockReset();
  apiMock.mockImplementation(async (key: string, args: { body: UpdateSettingsBody }) => {
    if (key === 'exams.get') return server;
    if (key !== 'exams.updateSettings') throw new Error(`Unexpected ${key}`);
    sent.push(args.body);
    await saveDone;
    const { title, closesAt } = args.body;
    // api.md #15 rule 4: a closing time earlier than now is stored as now.
    server = {
      ...server,
      exam: { ...server.exam, ...(title && { title }), ...(closesAt && { closesAt: now }) },
    };
    return server.exam;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          createRoutesFromElements(
            <>
              <Route path="/exams/:examId" element={<ExamPage />} />
            </>,
          ),
          { initialEntries: [`/exams/${server.exam.id}`] },
        )}
      />
    </QueryClientProvider>,
  );
  return client;
}

/** The field on the Settings tab. */
async function settingsField<T extends HTMLElement = HTMLInputElement>(label: string) {
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'exams.settings' }));
  return screen.findByLabelText<T>(label);
}

const saveButton = () => screen.getByRole('button', { name: 'exams.saveSettings' });

describe('ExamPage settings', () => {
  it('shows the closing time the server stored after a save with a past one', async () => {
    renderPage();
    const closesAt = await settingsField('exams.fields.closesAt');
    fireEvent.change(closesAt, { target: { value: '2026-12-01T10:00' } });
    fireEvent.click(saveButton());

    expect(await screen.findByText('exams.settingsSaveSuccess')).toBeTruthy();
    expect(sent).toEqual([{ closesAt: '2026-12-01T09:00:00.000Z' }]);
    expect(closesAt.value).toBe('2026-12-01T11:30');
    expect(saveButton()).toHaveProperty('disabled', true);
  });

  it('keeps a closing time typed while the save runs', async () => {
    let finishSave = () => {};
    saveDone = new Promise((resolve) => (finishSave = resolve));
    renderPage();
    const closesAt = await settingsField('exams.fields.closesAt');
    fireEvent.change(closesAt, { target: { value: '2026-12-01T10:00' } });
    fireEvent.click(saveButton());
    fireEvent.change(closesAt, { target: { value: '2026-12-01T14:00' } });
    await act(async () => finishSave());

    await waitFor(() => expect(server.exam.closesAt).toBe(now));
    await waitFor(() =>
      expect(apiMock.mock.calls.filter(([key]) => key !== 'submissions.list')).toHaveLength(3),
    ); // get, save, reload
    expect(closesAt.value).toBe('2026-12-01T14:00');
    expect(saveButton()).toHaveProperty('disabled', false);
    expect(screen.queryByText('exams.settingsSaveSuccess')).toBeNull();
  });

  it('closes the saved message with its x, and keeps the saved values', async () => {
    renderPage();
    const closesAt = await settingsField('exams.fields.closesAt');
    fireEvent.change(closesAt, { target: { value: '2026-12-01T10:00' } });
    fireEvent.click(saveButton());
    await screen.findByText('exams.settingsSaveSuccess');

    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    await waitFor(() => expect(screen.queryByText('exams.settingsSaveSuccess')).toBeNull());
    expect(closesAt.value).toBe('2026-12-01T11:30');
  });

  it('saves a practice exam, which has no closing time', async () => {
    server = { ...server, exam: { ...server.exam, practice: true, closesAt: null } };
    renderPage();
    fireEvent.change(await settingsField('exams.fields.title'), {
      target: { value: 'Practice' },
    });
    fireEvent.click(saveButton());

    expect(await screen.findByText('exams.settingsSaveSuccess')).toBeTruthy();
    expect(sent).toEqual([{ title: 'Practice' }]);
    expect(saveButton()).toHaveProperty('disabled', true);
  });

  it('compares with the saved values when the reload after a save fails', async () => {
    const client = renderPage();
    const title = await settingsField('exams.fields.title');
    const [grade6] = screen.getAllByRole<HTMLInputElement>('spinbutton');
    fireEvent.change(title, { target: { value: 'New title' } });
    fireEvent.change(grade6!, { target: { value: '55' } });
    const answer = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { body: UpdateSettingsBody }) =>
      key === 'exams.get' ? Promise.reject(new NetworkError()) : answer(key, args),
    );
    fireEvent.click(saveButton());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(apiMock.mock.calls.filter(([key]) => key === 'exams.get')).toHaveLength(2);
    expect(saveButton()).toHaveProperty('disabled', true);

    // The server has the new values: typing back the old ones is a change to save.
    fireEvent.change(title, { target: { value: 'Test exam' } });
    expect(saveButton()).toHaveProperty('disabled', false);
    fireEvent.change(title, { target: { value: 'New title' } });
    expect(saveButton()).toHaveProperty('disabled', true);
    fireEvent.change(grade6!, { target: { value: '50' } });
    expect(saveButton()).toHaveProperty('disabled', false);
  });

  it('keeps the closing time of Close now as saved when the reload after it fails', async () => {
    const client = renderPage();
    const closesAt = await settingsField('exams.fields.closesAt');
    const answer = apiMock.getMockImplementation()!;
    apiMock.mockImplementation((key: string, args: { body: UpdateSettingsBody }) =>
      key === 'exams.get' ? Promise.reject(new NetworkError()) : answer(key, args),
    );
    fireEvent.click(screen.getByRole('button', { name: 'exams.closeNow' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'exams.closeNow' }),
    );
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(closesAt.value).toBe('2026-12-01T11:30');
    expect(saveButton()).toHaveProperty('disabled', true);
    fireEvent.change(closesAt, { target: { value: '2026-12-01T13:00' } });
    expect(saveButton()).toHaveProperty('disabled', false);
  });

  it('drops unsaved settings when the exam is released in another tab', async () => {
    server = { ...server, exam: { ...server.exam, state: 'closed' } };
    const client = renderPage();
    await settingsField('exams.fields.title');
    const [grade6] = screen.getAllByRole<HTMLInputElement>('spinbutton');
    fireEvent.change(grade6!, { target: { value: '55' } });
    const scale = screen.getByLabelText<HTMLSelectElement>('exams.fields.scale');
    fireEvent.change(scale, { target: { value: 'points' } });
    const autocomplete = screen.getByRole('checkbox', { name: 'exams.autocomplete' });
    fireEvent.click(autocomplete);
    expect(autocomplete.getAttribute('aria-checked')).toBe('false');
    expect(saveButton()).toHaveProperty('disabled', false);

    server = { ...server, exam: { ...server.exam, state: 'released' } };
    await act(() => client.invalidateQueries({ queryKey: ['exam', server.exam.id] }));

    await waitFor(() => expect(grade6!.disabled).toBe(true));
    expect(grade6!.value).toBe('50');
    expect(scale.value).toBe('percent');
    expect(autocomplete.getAttribute('aria-checked')).toBe('true');
    expect(saveButton()).toHaveProperty('disabled', true);
  });
});
