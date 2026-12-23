// @vitest-environment jsdom
import { LIMITS } from '@codemark/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import sl from '@/i18n/locales/sl.json';
import { api, ApiClientError } from '@/lib/api';
import { ClassListForm } from './ClassListForm';

vi.mock('@/lib/api', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const examId = crypto.randomUUID();

function renderForm() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ClassListForm examId={examId} />
    </QueryClientProvider>,
  );
}
const upload = (text: string) =>
  fireEvent.change(screen.getByLabelText(sl.accounts.classList.file), {
    target: { files: [new File([text], 'list.txt', { type: 'text/plain' })] },
  });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const sent = () => vi.mocked(api).mock.calls;

describe('ClassListForm', () => {
  it('sends each number once, without empty lines and spaces', async () => {
    vi.mocked(api).mockResolvedValue({ count: 2 } as never);
    renderForm();
    upload('63240001\r\n  63240002 \n\n63240001\n');
    expect(await screen.findByText('Seznam je shranjen: 2 vpisni številki.')).toBeTruthy();
    expect(sent()).toEqual([
      ['exams.classList', { params: { examId }, body: { enrolmentNos: ['63240001', '63240002'] } }],
    ]);
  });

  it.each([
    ['an empty file', ' \n\n', sl.accounts.classList.emptyFile],
    ['a wrong line', '63240001\nAna', 'Vrstica 2 ni vpisna številka (8 števk).'],
    [
      'too many numbers',
      Array.from({ length: LIMITS.classListMax + 1 }, (_, i) => String(10_000_000 + i)).join('\n'),
      `Seznam ima lahko največ ${LIMITS.classListMax} vpisnih številk.`,
    ],
  ])('sends nothing for %s', async (_, text, message) => {
    renderForm();
    upload(text);
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(sent()).toHaveLength(0);
  });

  it('reads old Mac line ends as lines', async () => {
    vi.mocked(api).mockResolvedValue({ count: 2 } as never);
    renderForm();
    upload('63240001\r63240002');
    await screen.findByText('Seznam je shranjen: 2 vpisni številki.');
    expect(sent()[0]![1]).toMatchObject({ body: { enrolmentNos: ['63240001', '63240002'] } });
  });

  it('says so for a file that is not UTF-8 or cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderForm();
    // what Notepad saves as "Unicode": UTF-16 with its byte order mark
    const utf16 = new Uint8Array([
      0xff,
      0xfe,
      ...[...'63240001'].flatMap((c) => [c.charCodeAt(0), 0]),
    ]);
    fireEvent.change(screen.getByLabelText(sl.accounts.classList.file), {
      target: { files: [new File([utf16], 'list.txt')] },
    });
    expect((await screen.findByRole('alert')).textContent).toBe(sl.accounts.classList.notUtf8);

    const broken = Object.assign(new File([], 'list.txt'), {
      text: () => Promise.reject(new DOMException('gone', 'NotReadableError')),
    });
    fireEvent.change(screen.getByLabelText(sl.accounts.classList.file), {
      target: { files: [broken] },
    });
    await screen.findByText(sl.accounts.classList.unreadable);
    expect(sent()).toHaveLength(0);
  });

  it('removes the list only after the dialog is confirmed', async () => {
    vi.mocked(api).mockResolvedValue({ count: 0 } as never);
    renderForm();
    const inDialog = (name: string) =>
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
    press(sl.accounts.classList.remove);
    inDialog(sl.common.cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent()).toHaveLength(0);

    press(sl.accounts.classList.remove);
    inDialog(sl.accounts.classList.remove);
    expect(await screen.findByText(sl.accounts.classList.removed)).toBeTruthy();
    expect(sent()[0]![1]).toMatchObject({ body: { enrolmentNos: [] } });
  });

  it.each(['FORBIDDEN', 'NOT_FOUND', 'BAD_REQUEST', 'INTERNAL'] as const)(
    'shows %s from the server',
    async (code) => {
      vi.mocked(api).mockRejectedValue(new ApiClientError(code, 400, 'no'));
      renderForm();
      upload('63240001');
      expect((await screen.findByRole('alert')).textContent).toBe(sl.errors[code]);
    },
  );
});
