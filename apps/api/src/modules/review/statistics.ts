import type { ExamStatistics } from '@codemark/contracts';
import { grade } from '@codemark/core';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { hiddenResults, submissions } from '../../db/schema';
import { listStudentMembers } from '../accounts';
import { getCriterionAdjustments, getFinalVersion, getTaskAdjustments } from '../exams';
import { getCountedSubmissions } from '../submissions';
import { closedExam } from './records';
import { isConfirmed, neededCriteria } from './release';
import { scoreRecords } from './schema';

// review.statistics: one read per table, so the queries don't grow with the class.

const mean = (values: number[]) =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export async function examStatistics(
  db: Db,
  input: { examId: string; now: number },
): Promise<ExamStatistics> {
  const { examId, now } = input;
  const { exam } = await closedExam(db, examId, now);
  const [{ snapshot }, adjustments, criterionAdjustments, members, allCounted, records, checks] =
    await Promise.all([
      getFinalVersion(db, examId),
      getTaskAdjustments(db, examId),
      getCriterionAdjustments(db, examId),
      listStudentMembers(db, examId),
      getCountedSubmissions(db, examId),
      db
        .select({
          id: scoreRecords.id,
          submissionId: scoreRecords.submissionId,
          criterionId: scoreRecords.criterionId,
          state: scoreRecords.state,
          points: scoreRecords.points,
          suggestedPoints: scoreRecords.suggestedPoints,
          source: scoreRecords.source,
          newSuggestion: scoreRecords.newSuggestion,
        })
        .from(scoreRecords)
        .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
        .where(eq(submissions.examId, examId)),
      db
        .select({
          submissionId: hiddenResults.submissionId,
          passed: hiddenResults.passed,
          total: hiddenResults.total,
        })
        .from(hiddenResults)
        .innerJoin(submissions, eq(submissions.id, hiddenResults.submissionId))
        .where(eq(submissions.examId, examId)),
    ]);

  // graded as release counts it; what is removed without bonus is as if it weren't in the exam
  const needed = neededCriteria(snapshot.tasks, adjustments, criterionAdjustments);
  const counted = allCounted.filter((s) => needed.get(s.taskId)!.length > 0);
  const taskOf = new Map(counted.map((s) => [s.submissionId, s.taskId]));
  const recordsOf = Map.groupBy(
    records.filter(
      ({ state, submissionId, criterionId }) =>
        state === 'confirmed' && needed.get(taskOf.get(submissionId) ?? '')?.includes(criterionId),
    ),
    (record) => record.submissionId,
  );
  /** A counted submission's confirmed records that the figures use; broken ones throw. */
  const pointsOf = (submissionId: string) =>
    (recordsOf.get(submissionId) ?? []).map(({ points, ...record }) => {
      if (points === null) throw new Error(`Confirmed score ${record.id} has no points`);
      return { ...record, points };
    });
  const checkOf = new Map(checks.map((check) => [check.submissionId, check]));
  const gradeTasks = snapshot.tasks.map((task) => ({
    taskId: task.id,
    criteria: task.criteria.map((c) => ({ criterionId: c.id, maxPoints: c.maxPoints })),
  }));
  const resultOf = (confirmed: { taskId: string; criterionId: string; points: number }[]) =>
    grade({
      tasks: gradeTasks,
      confirmed,
      adjustments,
      criterionAdjustments,
      settings: exam.settings,
    });

  const isReady = (submissionId: string, taskId: string) =>
    isConfirmed(recordsOf.get(submissionId), needed.get(taskId)!);

  const byStudent = Map.groupBy(counted, (submission) => submission.studentId);
  const graded = [...byStudent.values()]
    .filter((own) => own.every((s) => isReady(s.submissionId, s.taskId)))
    .map((own) => {
      const confirmed = own.flatMap(({ submissionId, taskId }) =>
        pointsOf(submissionId).map((record) => ({
          taskId,
          criterionId: record.criterionId,
          points: record.points,
        })),
      );
      return { confirmed, ...resultOf(confirmed) };
    });

  /** How many of the AI's confirmed points the professor kept, raised or lowered. */
  const aiOf = (ids: string[]) => {
    const suggested = ids
      .flatMap(pointsOf)
      // a newer suggestion replaced the one the professor decided on, so it says nothing
      .filter((r) => r.source === 'ai' && r.suggestedPoints !== null && !r.newSuggestion);
    return {
      count: suggested.filter((r) => r.points === r.suggestedPoints).length,
      total: suggested.length,
      higher: suggested.filter((r) => r.points > r.suggestedPoints!).length,
      lower: suggested.filter((r) => r.points < r.suggestedPoints!).length,
    };
  };

  const grades = [5, 6, 7, 8, 9, 10].map((value) => graded.filter((g) => g.grade === value).length);
  return {
    students: members.length,
    submitted: byStudent.size,
    graded: graded.length,
    max: resultOf([]).max,
    averageGrade: mean(graded.map((g) => g.grade)),
    medianGrade: median(graded.map((g) => g.grade)),
    averagePoints: mean(graded.map((g) => g.total)),
    averagePercent: mean(graded.map((g) => g.percent)),
    passed: graded.length - grades[0]!,
    grades,
    ai: aiOf(counted.map((s) => s.submissionId)),
    // a task or criterion kept as a bonus still adds points, so it stays
    tasks: snapshot.tasks
      .filter((task) => needed.get(task.id)!.length > 0)
      .map((task) => {
        const ids = counted.filter((s) => s.taskId === task.id).map((s) => s.submissionId);
        const max = task.criteria
          .filter((c) => needed.get(task.id)!.includes(c.id))
          .reduce((sum, c) => sum + c.maxPoints, 0);
        const taskChecks = ids.flatMap((id) => checkOf.get(id) ?? []);
        const { count, total } = aiOf(ids);
        return {
          taskId: task.id,
          title: task.title,
          // a graded student who didn't submit the task has 0 for it, as in the grade
          averagePercent: mean(
            graded.map((g) => {
              const points = g.confirmed
                .filter((c) => c.taskId === task.id)
                .reduce((sum, c) => sum + c.points, 0);
              return (points / max) * 100;
            }),
          ),
          tests: {
            count: taskChecks.reduce((sum, c) => sum + c.passed, 0),
            total: taskChecks.reduce((sum, c) => sum + c.total, 0),
          },
          ai: { count, total },
        };
      }),
  };
}
