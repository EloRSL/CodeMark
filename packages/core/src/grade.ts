import type { ExamSettings } from '@codemark/contracts';

export type GradeInput = {
  tasks: { taskId: string; criteria: { criterionId: string; maxPoints: number }[] }[];
  confirmed: { taskId: string; criterionId: string; points: number }[];
  adjustments: { taskId: string; removed: boolean; keepAsBonus: boolean }[];
  criterionAdjustments: {
    taskId: string;
    criterionId: string;
    removed: boolean;
    keepAsBonus: boolean;
  }[];
  settings: ExamSettings;
};

export type GradeResult = {
  total: number;
  max: number;
  percent: number;
  grade: 5 | 6 | 7 | 8 | 9 | 10;
};

export function grade(input: GradeInput): GradeResult {
  let max = 0;
  let total = 0;
  for (const { taskId, criteria } of input.tasks) {
    // A criterion counts only when neither it nor its task is removed (S26, S50).
    const removalsOf = (criterionId: string) =>
      [
        input.adjustments.find((a) => a.taskId === taskId),
        // Criterion IDs are unique only within a task.
        input.criterionAdjustments.find(
          (a) => a.taskId === taskId && a.criterionId === criterionId,
        ),
      ].filter((adjustment) => adjustment?.removed);
    for (const { criterionId, maxPoints } of criteria) {
      if (removalsOf(criterionId).length === 0) max += maxPoints;
    }
    for (const score of input.confirmed) {
      if (score.taskId !== taskId) continue;
      if (removalsOf(score.criterionId).every((a) => a!.keepAsBonus)) total += score.points;
    }
  }

  const percent = max === 0 ? 0 : (total / max) * 100;
  const value = input.settings.scale === 'points' ? total : percent;
  const threshold = input.settings.thresholds;
  let result: 5 | 6 | 7 | 8 | 9 | 10 = 5;
  if (value + 1e-9 >= threshold['10']) result = 10;
  else if (value + 1e-9 >= threshold['9']) result = 9;
  else if (value + 1e-9 >= threshold['8']) result = 8;
  else if (value + 1e-9 >= threshold['7']) result = 7;
  else if (value + 1e-9 >= threshold['6']) result = 6;
  return { total, max, percent, grade: result };
}
