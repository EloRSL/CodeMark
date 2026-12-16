// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import '@/i18n';
import i18n from 'i18next';
import { ExamsPage } from './ExamsPage';

vi.mock('@/lib/api', () => ({
  api: vi.fn().mockResolvedValue({ exams: [] }),
  errorKey: () => 'errors.INTERNAL',
}));

vi.mock('@/lib/me', () => ({
  useMe: () => ({ me: { role: 'professor' }, isLoading: false, error: null }),
}));

afterEach(cleanup);

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const skipped =
  'Ta čas v Ljubljani ne obstaja: tisto noč se ura premakne naprej za eno uro. Izberite drug čas.';

function fillCreateForm(opensAt: string, closesAt: string) {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ExamsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('Naslov'), { target: { value: 'Exam' } });
  const times = [...container.querySelectorAll('input[type="datetime-local"]')];
  fireEvent.change(times[0]!, { target: { value: opensAt } });
  fireEvent.change(times[1]!, { target: { value: closesAt } });
  const [opens, closes] = times.map(
    (input) => input.parentElement?.querySelector('.text-red-700')?.textContent ?? null,
  );
  const create = screen.getByRole('button', { name: 'Ustvari izpit' });
  return { opens, closes, create };
}

describe('ExamsPage create form', () => {
  it("sets the contract's limit on the title", () => {
    fillCreateForm('2027-01-10T10:00', '2027-01-10T12:00');
    expect(screen.getByLabelText('Naslov').getAttribute('maxlength')).toBe('200');
  });

  it('says under the right field that a spring-forward time does not exist', () => {
    const first = fillCreateForm('2027-03-28T02:30', '2027-03-28T10:00');
    expect(first).toMatchObject({ opens: skipped, closes: null });
    expect(first.create).toHaveProperty('disabled', true);
    cleanup();
    const second = fillCreateForm('2027-03-27T10:00', '2027-03-28T02:15');
    expect(second).toMatchObject({ opens: null, closes: skipped });
    expect(second.create).toHaveProperty('disabled', true);
    cleanup();
    expect(fillCreateForm('2027-03-28T03:30', '2027-03-28T10:00').create).toHaveProperty(
      'disabled',
      false,
    );
  });
});
