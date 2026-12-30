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

  // criterion IDs are unique only within a task, so both tasks have the same two
  const [SUM, MAX, LOOP, RUNS] = Array.from({ length: 4 }, () => crypto.randomUUID()) as [
    string,
    string,
    string,
    string,
  ];
  const gone = { removed: true, keepAsBonus: false, decidedAt: professor.exam.closesAt! };
  const bonus = { ...gone, keepAsBonus: true };

  function renderGrading(
    state: 'closed' | 'released',
    changes: Partial<Pick<ExamForProfessor, 'adjustments' | 'criterionAdjustments'>>,
  ) {
    const onAdjustTask = vi.fn();
    const criteria = [
      { id: LOOP, name: 'Loop', maxPoints: 2 },
      { id: RUNS, name: 'Runs', maxPoints: 3 },
    ];
    render(
      <ExamVersionsSection
        professor={{
          ...professor,
          exam: { ...professor.exam, state },
          finalVersionTasks: [
            { id: SUM, title: 'Sum', criteria },
            { id: MAX, title: 'Max', criteria },
          ],
          ...changes,
        }}
        note=""
        onNoteChange={nothing}
        newVersionDisabled={false}
        adjustDisabled={false}
        onNewVersion={nothing}
        onAdjustTask={onAdjustTask}
      />,
    );
    return onAdjustTask;
  }
  const button = (name: string) => screen.queryByRole('button', { name, hidden: true });
  /** The state under each name: Sum, its Loop and Runs, then Max, its Loop and Runs. */
  const states = () =>
    screen
      .getAllByText(/^(Sum|Max|Loop|Runs)$/, { selector: 'p' })
      .map((name) => name.nextElementSibling!.textContent);
  const COUNTED = 'Šteje normalno';
  const BONUS = 'Samo bonus točke';
  const TASK_OUT = 'Izključena iz ocenjevanja';
  const CRITERION_OUT = 'Izključeno iz ocenjevanja';

  it('marks and changes only the criterion of its own task (S50)', () => {
    const onAdjustTask = renderGrading('closed', {
      criterionAdjustments: [{ taskId: MAX, criterionId: RUNS, ...gone }],
    });
    expect(states()).toEqual([COUNTED, COUNTED, COUNTED, COUNTED, COUNTED, CRITERION_OUT]);
    fireEvent.click(button('Max, Runs: Vrni merilo')!);
    fireEvent.click(button('Sum, Runs: Obdrži kot bonus')!);
    expect(onAdjustTask.mock.calls).toEqual([
      [{ taskId: MAX, criterionId: RUNS, removed: false, keepAsBonus: false }],
      [{ taskId: SUM, criterionId: RUNS, removed: true, keepAsBonus: true }],
    ]);
  });

  it('marks a task with no criteria left as excluded, but its own buttons still remove it', () => {
    renderGrading('closed', {
      adjustments: [{ taskId: MAX, ...gone }],
      criterionAdjustments: [
        { taskId: SUM, criterionId: LOOP, ...gone },
        { taskId: SUM, criterionId: RUNS, ...gone },
      ],
    });
    const excluded = [TASK_OUT, CRITERION_OUT, CRITERION_OUT];
    expect(states()).toEqual([...excluded, ...excluded]);
    // each button changes its own row's decision, not the state the row shows
    expect(button('Sum: Vrni nalogo')).toBeNull();
    expect(button('Sum: Odstrani iz ocene')).toBeTruthy();
    expect(button('Max, Loop: Vrni merilo')).toBeNull();
    expect(button('Max, Loop: Odstrani iz ocene')).toBeTruthy();
  });

  it('shows what is kept as a bonus, by the task or by its criteria', () => {
    renderGrading('closed', {
      adjustments: [{ taskId: SUM, ...bonus }],
      criterionAdjustments: [
        { taskId: SUM, criterionId: RUNS, ...gone },
        { taskId: MAX, criterionId: LOOP, ...bonus },
        { taskId: MAX, criterionId: RUNS, ...bonus },
      ],
    });
    expect(states()).toEqual([BONUS, BONUS, CRITERION_OUT, COUNTED, BONUS, BONUS]);
  });

  it('asks before a restore after the release, only when something counts again', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onAdjustTask = renderGrading('released', {
      adjustments: [{ taskId: MAX, ...gone }],
      criterionAdjustments: [
        { taskId: SUM, criterionId: LOOP, ...gone },
        { taskId: MAX, criterionId: LOOP, ...gone },
      ],
    });
    // refused: nothing is sent
    fireEvent.click(button('Sum, Loop: Vrni merilo')!);
    fireEvent.click(button('Max: Vrni nalogo')!);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onAdjustTask).not.toHaveBeenCalled();
    // the task is still removed, or it's a removal: no question
    fireEvent.click(button('Max, Loop: Vrni merilo')!);
    fireEvent.click(button('Sum, Runs: Odstrani iz ocene')!);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onAdjustTask).toHaveBeenCalledTimes(2);
    // accepted
    confirm.mockReturnValue(true);
    fireEvent.click(button('Max: Vrni nalogo')!);
    expect(onAdjustTask).toHaveBeenLastCalledWith({
      taskId: MAX,
      removed: false,
      keepAsBonus: false,
    });
    cleanup();

    // and a task whose criteria are all removed still counts nothing
    confirm.mockClear();
    renderGrading('released', {
      adjustments: [{ taskId: MAX, ...gone }],
      criterionAdjustments: [
        { taskId: MAX, criterionId: LOOP, ...gone },
        { taskId: MAX, criterionId: RUNS, ...gone },
      ],
    });
    fireEvent.click(button('Max: Vrni nalogo')!);
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
