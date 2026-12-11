// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { ExamSettingsSection, type SettingsForm } from './ExamSettingsSection';

afterEach(cleanup);

const exam: ExamForProfessor['exam'] = {
  id: '00000000-0000-4000-8000-000000000057',
  title: 'Test exam',
  state: 'draft',
  opensAt: '2026-12-01T10:00:00.000Z',
  closesAt: '2026-12-02T10:00:00.000Z',
  currentVersion: 0,
  role: 'professor',
  practice: false,
};
const form: SettingsForm = {
  title: exam.title,
  opensAt: '2026-12-01T11:00',
  closesAt: '2026-12-02T11:00',
  scale: DEFAULT_SETTINGS.scale,
  thresholds: { ...DEFAULT_SETTINGS.thresholds },
  autocomplete: DEFAULT_SETTINGS.autocomplete,
};
const nothing = () => undefined;
const feedback = { error: null, isSuccess: false };

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

function renderWithThresholds(thresholds: SettingsForm['thresholds']) {
  const { container } = render(
    <ExamSettingsSection
      exam={exam}
      form={{ ...form, thresholds }}
      onFormChange={nothing}
      changed={false}
      onSave={nothing}
      onCloseNow={nothing}
      saveFeedback={feedback}
      closeNowFeedback={feedback}
    />,
  );
  return container;
}

describe('ExamSettingsSection validation messages', () => {
  it('renders threshold errors as separate messages without doubled punctuation', async () => {
    await i18n.changeLanguage('en');
    const container = renderWithThresholds({
      '6': 90,
      '7': 80,
      '8': 70,
      '9': 80,
      '10': 101,
    });
    const errors = [...container.querySelectorAll('.text-red-700')].map((node) =>
      node.textContent?.trim(),
    );
    expect(errors).toEqual([
      'The grade 10 threshold cannot exceed 100 on the percent scale.',
      'Thresholds must not decrease from grade 6 to grade 10.',
    ]);
    expect(errors.join(' ')).not.toContain('..');
  });

  it('shows below-minimum messages next to each grade field', () => {
    const container = renderWithThresholds({
      '6': -1,
      '7': -2,
      '8': 0,
      '9': 1,
      '10': 2,
    });
    const thresholdInputs = screen.getAllByRole('spinbutton');
    expect(thresholdInputs[0]?.parentElement?.querySelector('.text-red-700')?.textContent).toBe(
      'Najmanj 0.',
    );
    expect(thresholdInputs[1]?.parentElement?.querySelector('.text-red-700')?.textContent).toBe(
      'Najmanj 0.',
    );
    expect(
      [...container.querySelectorAll('.text-red-700')].map((node) => node.textContent),
    ).toEqual(['Najmanj 0.', 'Najmanj 0.', 'Pragi ne smejo padati od ocene 6 do ocene 10.']);
  });
});

describe('ExamSettingsSection times', () => {
  function renderTimes(opensAt: string, closesAt: string) {
    const { container } = render(
      <ExamSettingsSection
        exam={exam}
        form={{ ...form, opensAt, closesAt }}
        onFormChange={nothing}
        changed
        onSave={nothing}
        onCloseNow={nothing}
        saveFeedback={feedback}
        closeNowFeedback={feedback}
      />,
    );
    const [opens, closes] = [...container.querySelectorAll('input[type="datetime-local"]')].map(
      (input) => input.parentElement?.querySelector('.text-red-700')?.textContent ?? null,
    );
    const save = screen.getByRole('button', { name: 'Shrani nastavitve' });
    return { opens, closes, save };
  }

  it('says under the right field that a spring-forward time does not exist', () => {
    const skipped =
      'Ta čas v Ljubljani ne obstaja: tisto noč se ura premakne naprej za eno uro. Izberite drug čas.';
    expect(renderTimes('2027-03-28T02:30', '2027-03-28T10:00')).toMatchObject({
      opens: skipped,
      closes: null,
    });
    expect(screen.getByRole('button', { name: 'Shrani nastavitve' })).toHaveProperty(
      'disabled',
      true,
    );
    cleanup();
    const second = renderTimes('2027-03-27T10:00', '2027-03-28T02:15');
    expect(second).toMatchObject({ opens: null, closes: skipped });
    expect(second.save).toHaveProperty('disabled', true);
    cleanup();
    expect(renderTimes('2027-03-28T03:30', '2027-03-28T10:00').save).toHaveProperty(
      'disabled',
      false,
    );
  });
});
