// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { ExamSettingsSection } from './ExamSettingsSection';
import { settingsFormOf, type SettingsForm } from './settingsForm';
import type { useExamSettings } from './useExamSettings';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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
const feedback = { error: null, isSuccess: false, isError: false, isPending: false };

/** The settings hook's answer for a form, with the browser's clock as the server's. */
function settingsOf(
  form: SettingsForm,
  changed: boolean,
  setForm: (form: SettingsForm) => void,
): ReturnType<typeof useExamSettings> {
  return {
    form,
    setForm,
    initialize: nothing,
    changed,
    serverNow: Date.now(),
    update: feedback,
    close: feedback,
    save: nothing,
    closeNow: nothing,
    waitForSave: () => Promise.resolve(),
  } as unknown as ReturnType<typeof useExamSettings>;
}

/** The message a screen reader reads with this input. */
const errorOf = (input: HTMLElement) =>
  document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent ?? null;

beforeEach(async () => {
  // Before the form's opening, so a closing time is compared with it as it is.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-11-01T00:00:00.000Z');
  await i18n.changeLanguage('sl');
});

function renderSettings(
  patch: Partial<SettingsForm>,
  changed = false,
  examPatch: Partial<ExamForProfessor['exam']> = {},
  onFormChange: (form: SettingsForm) => void = nothing,
) {
  render(
    <ExamSettingsSection
      exam={{ ...exam, ...examPatch }}
      settings={settingsOf({ ...form, ...patch }, changed, onFormChange)}
    />,
  );
}

describe('ExamSettingsSection save button', () => {
  const thresholds = (patch: Partial<SettingsForm['thresholds']>) => ({
    thresholds: { ...form.thresholds, ...patch },
  });
  it.each<[string, Partial<SettingsForm>, boolean, boolean]>([
    ['valid settings', {}, true, false],
    ['nothing changed', {}, false, true],
    ['a threshold below 0', thresholds({ '6': -1 }), true, true],
    ['decreasing thresholds', thresholds({ '6': 90 }), true, true],
    ['a threshold above 100 percent', thresholds({ '10': 101 }), true, true],
    [
      'a threshold above 100 points',
      { scale: 'points', ...thresholds({ '10': 101 }) },
      true,
      false,
    ],
    ['a blank title', { title: ' ' }, true, true],
    ['no opening time', { opensAt: '' }, true, true],
    ['no closing time', { closesAt: '' }, true, true],
    ['a closing time before the opening', { closesAt: '2026-12-01T10:59' }, true, true],
    ['a closing time equal to the opening', { closesAt: '2026-12-01T11:00' }, true, true],
    ['a closing time a minute after the opening', { closesAt: '2026-12-01T11:01' }, true, false],
  ])('with %s', (_, patch, changed, disabled) => {
    renderSettings(patch, changed);
    const save = screen.getByRole('button', { name: i18n.t('exams.saveSettings') });
    expect(save).toHaveProperty('disabled', disabled);
  });

  it('saves a practice exam without a closing time', () => {
    const practice = { exam: { ...exam, closesAt: null }, settings: DEFAULT_SETTINGS };
    expect(settingsFormOf(practice as ExamForProfessor).closesAt).toBe('');
    renderSettings({ closesAt: '' }, true, { practice: true, closesAt: null });
    const save = screen.getByRole('button', { name: i18n.t('exams.saveSettings') });
    expect(save).toHaveProperty('disabled', false);
  });
});

describe('ExamSettingsSection fields', () => {
  it("sets the contract's limit on the title", () => {
    renderSettings({});
    expect(screen.getByLabelText(i18n.t('exams.fields.title')).getAttribute('maxlength')).toBe(
      '200',
    );
  });

  it('lets a year have only four digits', () => {
    renderSettings({});
    for (const key of ['opensAt', 'closesAt'] as const) {
      const field = screen.getByLabelText(i18n.t(`exams.fields.${key}`));
      expect(field.getAttribute('max')).toBe('9999-12-31T23:59');
    }
  });

  it('keeps "52." while a threshold is half typed, or "52.5" would be saved as 5', () => {
    function Page() {
      const [current, setCurrent] = useState(form);
      return <ExamSettingsSection exam={exam} settings={settingsOf(current, false, setCurrent)} />;
    }
    render(<Page />);
    const grade6 = screen.getAllByRole<HTMLInputElement>('spinbutton')[0]!;
    fireEvent.change(grade6, { target: { value: '52' } });
    fireEvent.change(grade6, { target: { value: '' } }); // what the browser reports for "52."
    expect(grade6.value).toBe('');
  });

  it('changes only the grade that was edited', () => {
    const onFormChange = vi.fn();
    const thresholds = { '6': 51, '7': 62, '8': 73, '9': 84, '10': 95 };
    renderSettings({ thresholds }, false, {}, onFormChange);
    const grades = screen.getAllByRole<HTMLInputElement>('spinbutton');
    expect(grades.map((input) => input.value)).toEqual(['51', '62', '73', '84', '95']);
    fireEvent.change(grades[2]!, { target: { value: '75.5' } });
    expect(onFormChange).toHaveBeenCalledExactlyOnceWith({
      ...form,
      thresholds: { ...thresholds, '8': 75.5 },
    });
  });

  it.each([
    ['closed', false],
    ['released', true],
  ] as const)('on a %s exam, locks the settings the server refuses', (state, locked) => {
    renderSettings({ title: 'New title' }, true, { state });
    const settings = [
      screen.getByLabelText(i18n.t('exams.fields.scale')),
      screen.getByLabelText(i18n.t('exams.autocomplete')),
      ...screen.getAllByRole('spinbutton'),
    ];
    expect(settings.map((input) => (input as HTMLInputElement).disabled)).toEqual(
      settings.map(() => locked),
    );
    expect(screen.getByLabelText(i18n.t('exams.fields.title'))).toHaveProperty('disabled', false);
    const save = screen.getByRole('button', { name: i18n.t('exams.saveSettings') });
    expect(save).toHaveProperty('disabled', false);
  });
});

describe('ExamSettingsSection validation messages', () => {
  it('renders threshold errors as separate messages without doubled punctuation', async () => {
    await i18n.changeLanguage('en');
    renderSettings({
      thresholds: { '6': 90, '7': 80, '8': 70, '9': 80, '10': 101 },
    });
    const errors = screen.getAllByRole('alert').map((node) => node.textContent?.trim());
    expect(errors).toEqual([
      'The grade 10 threshold cannot exceed 100 on the percent scale.',
      'Thresholds must not decrease from grade 6 to grade 10.',
    ]);
    expect(errors.join(' ')).not.toContain('..');
  });

  it.each([
    ['sl', 'Najmanj 0.', 'Prag za oceno 10 na odstotni lestvici ne sme biti nad 100.'],
    ['en', 'At least 0.', 'The grade 10 threshold cannot exceed 100 on the percent scale.'],
  ])('shows each threshold error only next to its own grade (%s)', async (language, six, ten) => {
    await i18n.changeLanguage(language);
    renderSettings({ thresholds: { '6': -1, '7': 60, '8': 70, '9': 80, '10': 101 } });
    const errorsByGrade = screen.getAllByRole('spinbutton').map(errorOf);
    expect(errorsByGrade).toEqual([six, null, null, null, ten]);
  });
});

describe('ExamSettingsSection times', () => {
  function renderTimes(
    opensAt: string,
    closesAt: string,
    state: ExamForProfessor['exam']['state'] = 'draft',
  ) {
    render(
      <ExamSettingsSection
        exam={{ ...exam, state }}
        settings={settingsOf({ ...form, opensAt, closesAt }, true, nothing)}
      />,
    );
    const [opens, closes] = (['exams.fields.opensAt', 'exams.fields.closesAt'] as const).map(
      (label) => {
        const input = screen.queryByLabelText(i18n.t(label)); // not shown on an open exam
        return input && errorOf(input);
      },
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

  const closingError = 'Čas zapiranja mora biti po času odpiranja.';

  it.each([
    ['a closing time before the opening', '2027-01-10T11:00'],
    ['a closing time equal to the opening', '2027-01-10T12:00'],
    ['a past closing time, stored as now, before the opening', '2026-10-01T10:00'],
  ])('says under the closing time when it is not after the opening: %s', (_, closesAt) => {
    const times = renderTimes('2027-01-10T12:00', closesAt, 'scheduled');
    expect(times).toMatchObject({ opens: null, closes: closingError });
    expect(times.save).toHaveProperty('disabled', true);
  });

  // A page loaded before the opening still says scheduled; the server stores a past time as now.
  it.each(['scheduled', 'open'] as const)(
    'lets the exam close at a past time once the opening has passed (%s page)',
    (state) => {
      vi.setSystemTime('2027-01-10T11:00:01.000Z'); // 12:00:01 in Ljubljana
      const times = renderTimes('2027-01-10T12:00', '2027-01-10T11:00', state);
      expect(times).toMatchObject({ opens: null, closes: null });
      expect(times.save).toHaveProperty('disabled', false);
    },
  );

  it('compares an unchanged closing time as stored: the server gets no new one to move', () => {
    vi.setSystemTime('2026-12-15T12:00:00.000Z'); // a draft whose times have passed
    const times = renderTimes('2026-12-15T12:30', form.closesAt, 'draft');
    expect(times.closes).toBe(closingError);
    expect(times.save).toHaveProperty('disabled', true);
  });

  it('counts a past closing time as now, which must be after the opening', () => {
    vi.setSystemTime('2027-01-10T11:00:00.000Z'); // exactly the opening
    expect(renderTimes('2027-01-10T12:00', '2027-01-10T11:00', 'open').closes).toBe(closingError);
  });
});

describe('ExamSettingsSection after Close now', () => {
  it.each([
    ['sl', 'Izpit se zapira. Študenti lahko oddajajo še 1 minuto.'],
    ['en', 'The exam is closing. Students can still submit for 1 more minute.'],
  ])('says in %s how long the grace period is, from LIMITS.graceMs', async (language, text) => {
    await i18n.changeLanguage(language);
    const settings = settingsOf(form, false, nothing);
    render(
      <ExamSettingsSection
        exam={{ ...exam, state: 'open' }}
        settings={{
          ...settings,
          close: { ...settings.close, isSuccess: true } as typeof settings.close,
        }}
      />,
    );
    expect(screen.getByText(text)).toBeTruthy();
  });
});
