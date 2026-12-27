import { DEFAULT_SETTINGS, type ExamSettings } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { grade, type GradeInput } from './grade';

const input = (overrides: Partial<GradeInput> = {}): GradeInput => ({
  tasks: [{ taskId: 'task-1', criteria: [{ criterionId: 'criterion-1', maxPoints: 10 }] }],
  confirmed: [{ taskId: 'task-1', criterionId: 'criterion-1', points: 8 }],
  adjustments: [],
  criterionAdjustments: [],
  settings: DEFAULT_SETTINGS,
  ...overrides,
});

describe('grade', () => {
  it('uses the default thresholds on a two-task total', () => {
    const twoTasks: GradeInput = {
      tasks: [
        {
          taskId: 'task-1',
          criteria: [{ criterionId: 'criterion-1', maxPoints: 4 }],
        },
        {
          taskId: 'task-2',
          criteria: [{ criterionId: 'criterion-2', maxPoints: 6 }],
        },
      ],
      confirmed: [],
      adjustments: [],
      criterionAdjustments: [],
      settings: DEFAULT_SETTINGS,
    };
    for (const [percent, gradeValue] of [
      [90, 10],
      [89.999, 9],
      [80, 9],
      [79.999, 8],
      [70, 8],
      [69.999, 7],
      [60, 7],
      [59.999, 6],
      [50, 6],
      [49.999, 5],
    ] as const) {
      // Task 1 always gets 2 of 4 points, task 2 the rest of the total (out of 10).
      const scored = [
        { taskId: 'task-1', criterionId: 'criterion-1', points: 2 },
        { taskId: 'task-2', criterionId: 'criterion-2', points: percent / 10 - 2 },
      ];
      expect(grade({ ...twoTasks, confirmed: scored }).grade).toBe(gradeValue);
    }
  });

  it('keeps a percent that floating point puts just under its threshold', () => {
    // 57 / 100 * 100 is 56.99999999999999 in JavaScript.
    const result = grade({
      tasks: [{ taskId: 'task-1', criteria: [{ criterionId: 'criterion-1', maxPoints: 100 }] }],
      confirmed: [{ taskId: 'task-1', criterionId: 'criterion-1', points: 57 }],
      adjustments: [],
      criterionAdjustments: [],
      settings: {
        ...DEFAULT_SETTINGS,
        thresholds: { '6': 50, '7': 57, '8': 70, '9': 80, '10': 90 },
      },
    });
    expect(result.grade).toBe(7);
  });

  it('uses points and percent scales', () => {
    expect(grade(input()).grade).toBe(9);
    const points = input({
      settings: {
        ...DEFAULT_SETTINGS,
        scale: 'points',
        thresholds: { 6: 5, 7: 6, 8: 7, 9: 8, 10: 9 },
      },
    });
    expect(grade(points)).toMatchObject({ total: 8, max: 10, percent: 80, grade: 9 });
  });

  it('handles removed tasks with and without bonus', () => {
    expect(
      grade(input({ adjustments: [{ taskId: 'task-1', removed: true, keepAsBonus: false }] })),
    ).toMatchObject({ total: 0, max: 0, percent: 0, grade: 5 });
    expect(
      grade(input({ adjustments: [{ taskId: 'task-1', removed: true, keepAsBonus: true }] })),
    ).toMatchObject({ total: 8, max: 0, percent: 0, grade: 5 });
  });

  // S50. Both tasks have the same criterion IDs, which are unique only within a task.
  it.each([
    ['without bonus', { removed: true, keepAsBonus: false }, undefined, { total: 11, max: 16 }],
    ['with bonus', { removed: true, keepAsBonus: true }, undefined, { total: 15, max: 16 }],
    ['counted again', { removed: false, keepAsBonus: false }, undefined, { total: 15, max: 20 }],
    [
      'without bonus in a bonus task',
      { removed: true, keepAsBonus: false },
      { removed: true, keepAsBonus: true },
      { total: 11, max: 10 },
    ],
    [
      'with bonus in a task removed without bonus',
      { removed: true, keepAsBonus: true },
      { removed: true, keepAsBonus: false },
      { total: 9, max: 10 },
    ],
  ])('handles a removed criterion %s', (_name, criterion, task, expected) => {
    const criteria = [
      { criterionId: 'a', maxPoints: 4 },
      { criterionId: 'b', maxPoints: 6 },
    ];
    expect(
      grade(
        input({
          tasks: [
            { taskId: 'task-1', criteria },
            { taskId: 'task-2', criteria },
          ],
          confirmed: [
            { taskId: 'task-1', criterionId: 'a', points: 4 },
            { taskId: 'task-1', criterionId: 'b', points: 2 },
            { taskId: 'task-2', criterionId: 'a', points: 3 },
            { taskId: 'task-2', criterionId: 'b', points: 6 },
          ],
          adjustments: task ? [{ taskId: 'task-1', ...task }] : [],
          criterionAdjustments: [{ taskId: 'task-1', criterionId: 'a', ...criterion }],
        }),
      ),
    ).toMatchObject(expected);
  });

  it('applies a threshold exactly and never exceeds grade 10', () => {
    const settings: ExamSettings = {
      ...DEFAULT_SETTINGS,
      thresholds: { 6: 50, 7: 60, 8: 70, 9: 80, 10: 90 },
    };
    expect(grade(input({ settings })).grade).toBe(9);
    expect(
      grade({
        tasks: [{ taskId: 'task-1', criteria: [{ criterionId: 'a', maxPoints: 1 }] }],
        confirmed: [{ taskId: 'task-1', criterionId: 'a', points: 10 }],
        adjustments: [],
        criterionAdjustments: [],
        settings,
      }),
    ).toMatchObject({ grade: 10, percent: 1000 });
  });

  it('returns grade 5 with no confirmed points', () => {
    expect(grade(input({ confirmed: [] })).grade).toBe(5);
  });
});
