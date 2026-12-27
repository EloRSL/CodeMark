import { grade, stateOf } from '@codemark/core';
import type {
  CriterionAdjustment,
  ExamContent,
  ExamSettings,
  TaskAdjustment,
} from '@codemark/contracts';
import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { listStudentMembers } from '../accounts';
import { getConfirmedScores } from '../review';
import {
  getExam,
  getExamDetail,
  getVersion,
  getCriterionAdjustments,
  getTaskAdjustments,
  adjustCriterion,
  adjustTask,
  createExam,
  listExams,
  newExamVersion,
  publishExam,
  saveDraft,
  updateExamSettings,
} from './service';
import { ApiError } from '../../http/errors';

export function buildGradesCsvRows(
  members: { userId: string; name: string; enrolmentNo: string | null }[],
  tasks: ExamContent['tasks'],
  confirmedScores: {
    studentId: string;
    taskId: string;
    criterionId: string;
    points: number;
  }[],
  adjustments: TaskAdjustment[],
  criterionAdjustments: CriterionAdjustment[],
  settings: ExamSettings,
): string[][] {
  const scoresByStudent = Map.groupBy(confirmedScores, (score) => score.studentId);
  const gradeTasks = tasks.map((task) => ({
    taskId: task.id,
    criteria: task.criteria.map((criterion) => ({
      criterionId: criterion.id,
      maxPoints: criterion.maxPoints,
    })),
  }));
  // S50: the points of a criterion removed without bonus are left out of its task's column
  const isLeftOut = (taskId: string, criterionId: string) =>
    criterionAdjustments.some(
      (a) => a.taskId === taskId && a.criterionId === criterionId && a.removed && !a.keepAsBonus,
    );
  const decimal = (value: number) => value.toFixed(2).replace('.', ',');
  return members.map((member) => {
    const studentScores = scoresByStudent.get(member.userId) ?? [];
    const result = grade({
      tasks: gradeTasks,
      confirmed: studentScores,
      adjustments,
      criterionAdjustments,
      settings,
    });
    return [
      member.enrolmentNo ?? '',
      member.name,
      ...tasks.map((task) => {
        const taskScores = studentScores.filter(
          (score) => score.taskId === task.id && !isLeftOut(task.id, score.criterionId),
        );
        return taskScores.length
          ? decimal(taskScores.reduce((total, score) => total + score.points, 0))
          : '';
      }),
      decimal(result.total),
      decimal(result.max),
      decimal(result.percent),
      String(result.grade),
    ];
  });
}

export function examRoutes(app: Hono<AppEnv>): void {
  implement(app, 'exams.create', async ({ db, user, body, now }) =>
    createExam(db, user.id, body, now),
  );

  implement(app, 'exams.list', async ({ db, user, now }) => ({
    exams: await listExams(db, user.id, now),
  }));

  implement(app, 'exams.get', async ({ db, examId, membership, now }) =>
    getExamDetail(db, examId, membership, now),
  );

  implement(app, 'exams.saveDraft', async ({ db, examId, query, body, now }) =>
    saveDraft(db, examId, body, query.rev, now),
  );

  implement(app, 'exams.updateSettings', async ({ db, examId, body, now }) =>
    updateExamSettings(db, examId, body, now),
  );

  implement(app, 'exams.publish', async ({ db, examId, now }) => publishExam(db, examId, now));

  implement(app, 'exams.newVersion', async ({ db, examId, body, now }) =>
    newExamVersion(db, examId, body.note, now),
  );

  implement(app, 'exams.adjustTask', async ({ db, examId, params, body, now, user }) =>
    adjustTask(db, examId, params.taskId, body, now, user.id),
  );

  implement(app, 'exams.adjustCriterion', async ({ db, examId, params, body, now, user }) =>
    adjustCriterion(db, examId, params, body, now, user.id),
  );

  implement(app, 'exams.gradesCsv', async ({ db, examId, now, user }) => {
    const exam = await getExam(db, examId);
    if (!exam) throw new ApiError('NOT_FOUND', 'No such exam');
    const state = stateOf(exam, now);
    if (state !== 'closed' && state !== 'released') {
      throw new ApiError('CONFLICT', 'CSV export is allowed only after closing');
    }
    const [finalVersion, adjustments, byCriterion, members, confirmedScores] = await Promise.all([
      getVersion(db, examId, exam.currentVersion),
      getTaskAdjustments(db, examId),
      getCriterionAdjustments(db, examId),
      listStudentMembers(db, examId),
      getConfirmedScores(db, examId),
    ]);
    if (!finalVersion) throw new ApiError('NOT_FOUND', 'The exam has no final version');
    const adjustmentByTask = new Map(
      adjustments.map((adjustment) => [adjustment.taskId, adjustment]),
    );
    const tasks = finalVersion.snapshot.tasks;
    const [number, name, total, max, percent, mark, removed] =
      user.locale === 'sl'
        ? ['Vpisna številka', 'Ime', 'Skupaj', 'Največ', 'Odstotek', 'Ocena', 'odstranjena']
        : ['Enrolment number', 'Name', 'Total', 'Max', 'Percent', 'Grade', 'removed'];
    const titles = tasks.map((task) =>
      adjustmentByTask.get(task.id)?.removed ? `${task.title} (${removed})` : task.title,
    );
    const headers = [number, name, ...titles, total, max, percent, mark];

    const rowValues = buildGradesCsvRows(
      members,
      tasks,
      confirmedScores,
      adjustments,
      byCriterion,
      exam.settings,
    );
    const csvEscape = (value: string) => {
      const safeValue = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return /[;"\r\n]/.test(safeValue) ? `"${safeValue.replace(/"/g, '""')}"` : safeValue;
    };
    const csv = `\ufeff${[headers, ...rowValues].map((row) => row.map(csvEscape).join(';')).join('\r\n')}\r\n`;
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="grades-${examId}.csv"`,
      },
    });
  });
}
