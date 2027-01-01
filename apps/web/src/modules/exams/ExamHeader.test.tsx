// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { ExamHeader } from './ExamHeader';

afterEach(cleanup);

const nothing = () => undefined;
const exam: ExamForProfessor['exam'] = {
  id: '00000000-0000-4000-8000-000000000057',
  title: 'Test exam',
  state: 'draft',
  opensAt: '2026-12-15T09:00:00.000Z',
  closesAt: '2026-12-15T10:30:00.000Z',
  currentVersion: 0,
  role: 'professor',
  practice: false,
};

function renderHeader(
  patch: Partial<ExamForProfessor['exam']> = {},
  saved = false,
  serverNow: number | null = Date.parse(exam.opensAt),
  onStatistics: () => void = nothing,
) {
  render(
    <ExamHeader
      professor={{
        role: 'professor',
        exam: { ...exam, ...patch },
        joinCode: 'TEST-CODE',
        settings: DEFAULT_SETTINGS,
        draft: { schemaVersion: 1, tasks: [] },
        draftRev: 0,
        finalVersionTasks: [],
        versions: [],
        adjustments: [],
        criterionAdjustments: [],
      }}
      hasDraft
      saving={false}
      saved={saved}
      publishing={false}
      serverNow={serverNow}
      onPreview={nothing}
      tab="tasks"
      onStudents={nothing}
      onReview={nothing}
      onStatistics={onStatistics}
      onSaveDraft={nothing}
      onPublish={nothing}
    />,
  );
}

describe('the publish dialog', () => {
  it.each([
    [
      'sl',
      {},
      'Odpre se 15. 12. 2026 10:00, zapre se 15. 12. 2026 11:30. Koda za pridružitev se pokaže po objavi.',
    ],
    [
      'en',
      {},
      'Opens 15 December 2026 10:00, closes 15 December 2026 11:30. The join code shows after publishing.',
    ],
    [
      'sl',
      { practice: true, closesAt: null },
      'Odpre se 15. 12. 2026 10:00 in se ne zapre. Koda za pridružitev se pokaže po objavi.',
    ],
  ])('says when the exam opens and closes (%s %#)', async (language, patch, text) => {
    await i18n.changeLanguage(language);
    renderHeader(patch);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('exams.publish') }));
    expect(screen.getByRole('dialog').textContent).toContain(text);
  });

  it.each([
    ['refuses a closing time that has passed', Date.parse(exam.closesAt!), true],
    ['lets the server decide while its time is unknown', null, false],
  ])('%s', async (_, serverNow, refused) => {
    await i18n.changeLanguage('en');
    renderHeader({}, false, serverNow);
    fireEvent.click(screen.getByRole('button', { name: 'Publish exam' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('alert') !== null).toBe(refused);
    const publish = dialog.getByRole<HTMLButtonElement>('button', { name: 'Publish exam' });
    expect(publish.disabled).toBe(refused);
  });
});

it('offers the statistics only once the exam is closed', async () => {
  await i18n.changeLanguage('sl');
  const open = vi.fn();
  renderHeader({ state: 'open' }, false, null, open);
  expect(screen.queryByRole('button', { name: i18n.t('statistics.open') })).toBeNull();
  cleanup();
  renderHeader({ state: 'closed' }, false, null, open);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('statistics.open') }));
  expect(open).toHaveBeenCalledOnce();
});

it('says that the draft is saved, and nothing once it has changed', async () => {
  await i18n.changeLanguage('sl');
  renderHeader({}, true);
  expect(screen.getByRole('status').textContent).toBe('Osnutek je shranjen.');
  cleanup();
  // a published exam has no draft for the professor: students see the change with the next version
  renderHeader({ state: 'open' }, true);
  expect(screen.getByRole('status').textContent).toContain('ko objavite novo različico');
  cleanup();
  renderHeader();
  expect(screen.getByRole('status').textContent).toBe('');
});
