import { grade, stateOf } from '@codemark/core';
import type { ExamContent, ExamSettings, TaskAdjustment } from '@codemark/contracts';
import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { listStudentMembers } from '../accounts';
import { getConfirmedScores } from '../review';
import {
  getExam,
  getExamDetail,
  getVersion,
  getTaskAdjustments,
  adjustTask,
  createExam,
  listExams,
  newExamVersion,
  publishExam,
  saveDraft,
  updateExamSettings,
} from './service';
import { ApiError } from '../../http/errors';

function requireExamId(examId: string | null): string {
  if (!examId) throw new ApiError('NOT_FOUND', 'No such exam');
  return examId;
}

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
  settings: ExamSettings,
): (string | number)[][] {
  const scoresByStudent = Map.groupBy(confirmedScores, (score) => score.studentId);
  const gradeTasks = tasks.map((task) => ({
    taskId: task.id,
    criteria: task.criteria.map((criterion) => ({
      criterionId: criterion.id,
      maxPoints: criterion.maxPoints,
    })),
  }));
  const gradeAdjustments = adjustments.map((adjustment) => ({
    taskId: adjustment.taskId,
    removed: adjustment.removed,
    keepAsBonus: adjustment.keepAsBonus,
  }));
  const decimal = (value: number) => value.toFixed(2).replace('.', ',');
  return members.map((member) => {
    const studentScores = scoresByStudent.get(member.userId) ?? [];
    const result = grade({
      tasks: gradeTasks,
      confirmed: studentScores,
      adjustments: gradeAdjustments,
      settings,
    });
    return [
      member.enrolmentNo ?? '',
      member.name,
      ...tasks.map((task) => {
        const taskScores = studentScores.filter((score) => score.taskId === task.id);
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

  implement(app, 'exams.get', async ({ db, user, examId, membership, now }) =>
    getExamDetail(
      db,
      requireExamId(examId),
      user.id,
      membership?.role === 'professor' ? 'professor' : 'student',
      now,
    ),
  );

  implement(app, 'exams.saveDraft', async ({ db, examId, body, now }) =>
    saveDraft(db, requireExamId(examId), body, now),
  );

  implement(app, 'exams.updateSettings', async ({ db, examId, body, now }) =>
    updateExamSettings(db, requireExamId(examId), body, now),
  );

  implement(app, 'exams.publish', async ({ db, examId, now }) =>
    publishExam(db, requireExamId(examId), now),
  );

  implement(app, 'exams.newVersion', async ({ db, examId, body, now }) =>
    newExamVersion(db, requireExamId(examId), body.note, now),
  );

  implement(app, 'exams.adjustTask', async ({ db, examId, params, body, now, user }) =>
    adjustTask(db, requireExamId(examId), params.taskId, body, now, user.id),
  );

  implement(app, 'exams.gradesCsv', async ({ db, examId, now, user }) => {
    const id = requireExamId(examId);
    const exam = await getExam(db, id);
    if (!exam) throw new ApiError('NOT_FOUND', 'No such exam');
    const state = stateOf(exam, now);
    if (state !== 'closed' && state !== 'released') {
      throw new ApiError('CONFLICT', 'CSV export is allowed only after closing');
    }
    const [finalVersion, adjustments, members, confirmedScores] = await Promise.all([
      getVersion(db, id, exam.currentVersion),
      getTaskAdjustments(db, id),
      listStudentMembers(db, id),
      getConfirmedScores(db, id),
    ]);
    if (!finalVersion) throw new ApiError('NOT_FOUND', 'The exam has no final version');
    const adjustmentByTask = new Map(
      adjustments.map((adjustment) => [adjustment.taskId, adjustment]),
    );
    const tasks = finalVersion.snapshot.tasks;
    const locale = user.locale;
    const removedSuffix = locale === 'sl' ? ' (odstranjena)' : ' (removed)';
    const headers =
      locale === 'sl'
        ? [
            'Vpisna številka',
            'Ime',
            ...tasks.map((task) =>
              adjustmentByTask.get(task.id)?.removed ? `${task.title}${removedSuffix}` : task.title,
            ),
            'Skupaj',
            'Največ',
            'Odstotek',
            'Ocena',
          ]
        : [
            'Enrolment number',
            'Name',
            ...tasks.map((task) =>
              adjustmentByTask.get(task.id)?.removed ? `${task.title}${removedSuffix}` : task.title,
            ),
            'Total',
            'Max',
            'Percent',
            'Grade',
          ];

    const rowValues = buildGradesCsvRows(
      members,
      tasks,
      confirmedScores,
      adjustments,
      exam.settings,
    );
    const csvEscape = (value: string | number) => {
      const text = String(value);
      const safeValue = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return /[;"\r\n]/.test(safeValue) ? `"${safeValue.replace(/"/g, '""')}"` : safeValue;
    };
    const csv = `\ufeff${[headers, ...rowValues].map((row) => row.map(csvEscape).join(';')).join('\r\n')}\r\n`;
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="grades-${id}.csv"`,
      },
    });
  });
}
