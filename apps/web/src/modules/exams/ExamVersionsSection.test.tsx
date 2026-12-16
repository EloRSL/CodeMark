// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { ExamVersionsSection } from './ExamVersionsSection';

afterEach(cleanup);

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

const professor: ExamForProfessor = {
  role: 'professor',
  joinCode: 'ABCD-1234',
  exam: {
    id: '00000000-0000-4000-8000-000000000057',
    title: 'Test exam',
    state: 'open',
    opensAt: '2026-12-01T10:00:00.000Z',
    closesAt: '2026-12-02T10:00:00.000Z',
    currentVersion: 1,
    role: 'professor',
    practice: false,
  },
  settings: DEFAULT_SETTINGS,
  draft: { schemaVersion: 1, tasks: [] },
  versions: [],
  finalVersionTasks: [],
  adjustments: [],
};
const nothing = () => undefined;

function renderVersions(note: string, newVersionDisabled = false) {
  render(
    <ExamVersionsSection
      examId={professor.exam.id}
      professor={professor}
      note={note}
      onNoteChange={nothing}
      newVersionDisabled={newVersionDisabled}
      onNewVersion={nothing}
      onAdjustTask={nothing}
    />,
  );
  return {
    note: screen.getByPlaceholderText(i18n.t('exams.versionNote')),
    button: screen.getByRole('button', { name: i18n.t('exams.newVersion') }),
  };
}

describe('ExamVersionsSection new version', () => {
  it("sets the contract's limit on the note", () => {
    expect(renderVersions('').note.getAttribute('maxlength')).toBe('500');
  });

  it.each([
    ['an empty note', '', false, true],
    ['a note of spaces', '   ', false, true],
    ['a note', 'Fixed task 1', false, false],
    ['a note while saving', 'Fixed task 1', true, true],
  ])('with %s', (_, note, newVersionDisabled, disabled) => {
    expect(renderVersions(note, newVersionDisabled).button).toHaveProperty('disabled', disabled);
  });
});
