// @vitest-environment jsdom
import { DEFAULT_SETTINGS, type ExamForProfessor } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  draftRev: 0,
  finalVersionTasks: [],
  adjustments: [],
  criterionAdjustments: [],
};
const nothing = () => undefined;

function renderVersions(note: string, newVersionDisabled = false) {
  render(
    <ExamVersionsSection
      professor={professor}
      note={note}
      onNoteChange={nothing}
      newVersionDisabled={newVersionDisabled}
      adjustDisabled={false}
      onNewVersion={nothing}
      onAdjustTask={nothing}
    />,
  );
  return {
    note: screen.getByLabelText(i18n.t('exams.versionNote')),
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

describe('ExamVersionsSection tasks in the grade', () => {
  it('sends what each button says', () => {
    const [kept, dropped] = [crypto.randomUUID(), crypto.randomUUID()];
    const onAdjustTask = vi.fn();
    render(
      <ExamVersionsSection
        professor={{
          ...professor,
          exam: { ...professor.exam, state: 'closed' },
          finalVersionTasks: [
            { id: kept, title: 'Sum', criteria: [] },
            { id: dropped, title: 'Max', criteria: [] },
          ],
          adjustments: [
            {
              taskId: dropped,
              removed: true,
              keepAsBonus: false,
              decidedAt: professor.exam.closesAt!,
            },
          ],
        }}
        note=""
        onNoteChange={nothing}
        newVersionDisabled={false}
        adjustDisabled={false}
        onNewVersion={nothing}
        onAdjustTask={onAdjustTask}
      />,
    );
    for (const name of ['Sum: Odstrani iz ocene', 'Sum: Obdrži kot bonus', 'Max: Vrni nalogo'])
      fireEvent.click(screen.getByRole('button', { name }));
    expect(onAdjustTask.mock.calls).toEqual([
      [{ taskId: kept, removed: true, keepAsBonus: false }],
      [{ taskId: kept, removed: true, keepAsBonus: true }],
      [{ taskId: dropped, removed: false, keepAsBonus: false }],
    ]);
  });

  it('changes one criterion, and marks a task with none left as excluded (S50)', () => {
    const [task, criterion] = [crypto.randomUUID(), crypto.randomUUID()];
    const onAdjustTask = vi.fn();
    render(
      <ExamVersionsSection
        professor={{
          ...professor,
          exam: { ...professor.exam, state: 'closed' },
          finalVersionTasks: [
            { id: task, title: 'Sum', criteria: [{ id: criterion, name: 'Loop', maxPoints: 2 }] },
          ],
          criterionAdjustments: [
            {
              taskId: task,
              criterionId: criterion,
              removed: true,
              keepAsBonus: false,
              decidedAt: professor.exam.closesAt!,
            },
          ],
        }}
        note=""
        onNoteChange={nothing}
        newVersionDisabled={false}
        adjustDisabled={false}
        onNewVersion={nothing}
        onAdjustTask={onAdjustTask}
      />,
    );
    expect(screen.getByText('Izključena iz ocenjevanja')).toBeTruthy();
    expect(screen.getByText('Izključeno iz ocenjevanja')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sum, Loop: Vrni merilo', hidden: true }));
    expect(onAdjustTask.mock.calls).toEqual([
      [{ taskId: task, criterionId: criterion, removed: false, keepAsBonus: false }],
    ]);
  });

  it("shows a removed task's criteria as excluded, and asks before a restore after release", () => {
    const task = crypto.randomUUID();
    const onAdjustTask = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(
      <ExamVersionsSection
        professor={{
          ...professor,
          exam: { ...professor.exam, state: 'released' },
          finalVersionTasks: [
            {
              id: task,
              title: 'Sum',
              criteria: [{ id: crypto.randomUUID(), name: 'Loop', maxPoints: 2 }],
            },
          ],
          adjustments: [
            {
              taskId: task,
              removed: true,
              keepAsBonus: false,
              decidedAt: professor.exam.closesAt!,
            },
          ],
        }}
        note=""
        onNoteChange={nothing}
        newVersionDisabled={false}
        adjustDisabled={false}
        onNewVersion={nothing}
        onAdjustTask={onAdjustTask}
      />,
    );
    expect(screen.getByText('Izključeno iz ocenjevanja')).toBeTruthy();
    const restore = screen.getByRole('button', { name: 'Sum: Vrni nalogo' });
    fireEvent.click(restore);
    expect(onAdjustTask).not.toHaveBeenCalled();
    fireEvent.click(restore);
    expect(onAdjustTask).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });
});
