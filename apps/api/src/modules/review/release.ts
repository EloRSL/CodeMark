import type {
  CriterionAdjustment,
  MyResults,
  ReleaseResponse,
  TaskAdjustment,
} from '@codemark/contracts';
import { grade } from '@codemark/core';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { submissions } from '../../db/schema';
import { ApiError } from '../../http/errors';
import {
  getCriterionAdjustments,
  getFinalStudentView,
  getFinalVersion,
  getTaskAdjustments,
  isStaleRelease,
  releaseQuery,
} from '../exams';
import { notifyOnceQuery } from '../platform';
import { getCheckResult, getCountedSubmissions } from '../submissions';
import { checkedIds, examAndState, recordStates, type ExamRecord } from './records';
import { scoreHistory, scoreRecords } from './schema';

// review.release (api.md #32) and review.myResults (#33).

/** Rule 1: the exam's stored release time. */
function storedReleasedAt(exam: ExamRecord): ReleaseResponse {
  if (exam.releasedAt === null)
    throw new Error(`Exam ${exam.id} is released but has no releasedAt`);
  return { releasedAt: new Date(exam.releasedAt).toISOString() };
}

/**
 * SQL: a new random UUID (version 4, DM-3), evaluated again for each row of an INSERT ... SELECT.
 * Each randomblob() is a new call, so no two rows share one.
 */
const randomUuid = sql<string>`lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89AB', 1 + (random() & 3), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`;

type Adjustment = { taskId: string; removed: boolean; keepAsBonus: boolean };

/**
 * The criteria of each task that need a confirmed score: all but those removed without bonus,
 * alone (S50) or with their task (S26). A task with none left counts as removed without bonus.
 */
export function neededCriteria(
  tasks: { id: string; criteria: { id: string }[] }[],
  adjustments: Adjustment[],
  criterionAdjustments: (Adjustment & { criterionId: string })[],
): Map<string, string[]> {
  const isOut = (a: Adjustment) => a.removed && !a.keepAsBonus;
  return new Map(
    tasks.map(({ id, criteria }) => [
      id,
      criteria
        .map((criterion) => criterion.id)
        .filter(
          (criterionId) =>
            !adjustments.some((a) => a.taskId === id && isOut(a)) &&
            !criterionAdjustments.some(
              (a) => a.taskId === id && a.criterionId === criterionId && isOut(a),
            ),
        ),
    ]),
  );
}

/** Whether there is a confirmed record for every one of the criteria. */
export function isConfirmed(
  records: { criterionId: string; state: string }[] | undefined,
  criterionIds: string[],
): boolean {
  const confirmed = new Set(
    records?.filter((r) => r.state === 'confirmed').map((r) => r.criterionId),
  );
  return criterionIds.every((id) => confirmed.has(id));
}

/**
 * Rule 2: counted submissions, except those of tasks that need no score, without a check
 * result, and without a confirmed record for every criterion that needs one.
 */
async function notReady(
  db: Db,
  examId: string,
  adjustments: TaskAdjustment[],
  byCriterion: CriterionAdjustment[],
) {
  const counted = await getCountedSubmissions(db, examId);
  if (counted.length === 0) return { notChecked: 0, notConfirmed: 0 };
  const [{ snapshot }, checked, recordsOf] = await Promise.all([
    getFinalVersion(db, examId),
    checkedIds(db, examId),
    recordStates(db, examId),
  ]);
  const needed = neededCriteria(snapshot.tasks, adjustments, byCriterion);
  let notChecked = 0;
  let notConfirmed = 0;
  for (const { submissionId, taskId } of counted) {
    // Counted submissions are of final-version tasks only, so the task is there.
    const criteria = needed.get(taskId)!;
    if (criteria.length === 0) continue;
    if (!checked.has(submissionId)) notChecked++;
    if (!isConfirmed(recordsOf.get(submissionId), criteria)) notConfirmed++;
  }
  return { notChecked, notConfirmed };
}

export async function releaseResults(
  db: Db,
  input: { examId: string; professorId: string; now: number },
  again = false,
): Promise<ReleaseResponse> {
  const { examId, professorId, now } = input;
  const { exam, state } = await examAndState(db, examId, now);
  // Rule 1. A practice exam is never released, so it never gets here.
  if (state === 'released') return storedReleasedAt(exam);

  const adjustments = await Promise.all([
    getTaskAdjustments(db, examId),
    getCriterionAdjustments(db, examId),
  ]);
  const details = await notReady(db, examId, ...adjustments);
  if (exam.practice) {
    throw new ApiError('RELEASE_NOT_READY', 'A practice exam is never released', details);
  }
  if (state !== 'closed') {
    throw new ApiError('RELEASE_NOT_READY', `The exam is ${state}, not closed`, details);
  }
  // Stryker disable next-line ConditionalExpression: an unchecked submission is counted in both
  if (details.notChecked > 0 || details.notConfirmed > 0) {
    throw new ApiError('RELEASE_NOT_READY', 'Some counted submissions are not ready', details);
  }

  // Rule 3, in one batch. The history rows and the update pick the same records: confirmed and not
  // released yet. A second release at the same time changes nothing: releaseQuery needs phase
  // published, the records are released by then, and the notice goes out once per exam.
  const releasing = and(
    eq(scoreRecords.state, 'confirmed'),
    isNull(scoreRecords.releasedAt),
    inArray(
      scoreRecords.submissionId,
      db.select({ id: submissions.id }).from(submissions).where(eq(submissions.examId, examId)),
    ),
  );
  // ADR3-1: the release changes the records, so each gets a history row with its points and
  // state unchanged, the caller as the actor and no note.
  // Stryker disable StringLiteral: the INSERT ... SELECT goes by position; Drizzle needs the aliases only for its types
  const historyRows = db
    .select({
      id: randomUuid.as('id'),
      scoreRecordId: scoreRecords.id,
      oldPoints: scoreRecords.points,
      newPoints: scoreRecords.points,
      oldState: scoreRecords.state,
      newState: scoreRecords.state,
      actorId: sql<string>`${professorId}`.as('actor_id'),
      at: sql<number>`${now}`.as('at'),
      note: sql<null>`NULL`.as('note'),
    })
    .from(scoreRecords)
    .where(releasing);
  // Stryker restore StringLiteral
  try {
    await db.batch([
      releaseQuery(db, examId, now, ...adjustments),
      db.insert(scoreHistory).select(historyRows),
      db.update(scoreRecords).set({ releasedAt: now, updatedAt: now }).where(releasing),
      notifyOnceQuery(db, { examId, userId: null, kind: 'results_released', payload: {} }, now),
    ]);
  } catch (error) {
    if (again || !isStaleRelease(error)) throw error;
    return releaseResults(db, input, true); // checks again, with the adjustments as they are now
  }
  return storedReleasedAt((await examAndState(db, examId, now)).exam);
}

const NOT_RELEASED: MyResults = {
  released: false,
  grading: [],
  tasks: [],
  total: 0,
  max: 0,
  percent: 0,
  grade: null,
};

/** Which of the student's counted submissions are graded, without any points (S47). */
async function gradingStatus(
  db: Db,
  exam: ExamRecord,
  studentId: string,
): Promise<MyResults['grading']> {
  const own = await getCountedSubmissions(db, exam.id, studentId);
  const [{ tasks }, byCriterion, records] = await Promise.all([
    getFinalStudentView(db, exam.id),
    getCriterionAdjustments(db, exam.id),
    db
      .select({
        submissionId: scoreRecords.submissionId,
        criterionId: scoreRecords.criterionId,
        state: scoreRecords.state,
      })
      .from(scoreRecords)
      .where(
        inArray(
          scoreRecords.submissionId,
          own.map((c) => c.submissionId),
        ),
      ),
  ]);
  const recordsOf = Map.groupBy(records, (record) => record.submissionId);
  const needed = neededCriteria(tasks, [], byCriterion); // removing the task changes nothing
  return tasks.flatMap(({ id, title }) => {
    const mine = own.find((c) => c.taskId === id);
    if (!mine) return [];
    const ids = needed.get(id)!;
    const graded = ids.length > 0 && isConfirmed(recordsOf.get(mine.submissionId), ids);
    return [{ taskId: id, title, graded }];
  });
}

export async function myResults(
  db: Db,
  input: { examId: string; studentId: string; now: number },
): Promise<MyResults> {
  const { examId, studentId, now } = input;
  const { exam, state } = await examAndState(db, examId, now);
  // rule 1
  if (state === 'closed') {
    return { ...NOT_RELEASED, grading: await gradingStatus(db, exam, studentId) };
  }
  if (state !== 'released') return NOT_RELEASED;

  const [{ snapshot }, own, adjustments, byCriterion] = await Promise.all([
    getFinalVersion(db, examId),
    getCountedSubmissions(db, examId, studentId), // only the caller's rows
    getTaskAdjustments(db, examId),
    getCriterionAdjustments(db, examId),
  ]);
  // Rule 2: the caller's counted submission of each task.
  const mine = new Map(own.map((c) => [c.taskId, c.submissionId]));
  const taskOf = new Map(own.map((c) => [c.submissionId, c.taskId]));
  const ids = [...mine.values()];
  const [records, checks, codes] = await Promise.all([
    db.select().from(scoreRecords).where(inArray(scoreRecords.submissionId, ids)),
    Promise.all(ids.map(async (id) => [id, await getCheckResult(db, id)] as const)),
    db
      .select({ id: submissions.id, code: submissions.code })
      .from(submissions)
      .where(inArray(submissions.id, ids)),
  ]);
  const checkOf = new Map(checks);
  const codeOf = new Map(codes.map((c) => [c.id, c.code]));
  // Only released confirmed records reach the student (SEC-1, ADR2-8).
  // Stryker disable next-line ConditionalExpression: released_at is set only on confirmed records; the state check guards SEC-1
  const released = records.filter((r) => r.state === 'confirmed' && r.releasedAt !== null);
  // Criterion IDs are unique only within a task, so the submission picks the task.
  const releasedOf = (submissionId: string | undefined, criterionId: string) =>
    released.find((r) => r.submissionId === submissionId && r.criterionId === criterionId);

  const tasks = snapshot.tasks.map((task) => {
    const submissionId = mine.get(task.id);
    const adjustment = adjustments.find((a) => a.taskId === task.id);
    const check = submissionId === undefined ? null : (checkOf.get(submissionId) ?? null);
    return {
      taskId: task.id,
      title: task.title,
      removed: adjustment?.removed ?? false,
      keepAsBonus: adjustment?.keepAsBonus ?? false,
      check: check && { passed: check.passed, total: check.total },
      code: submissionId === undefined ? null : codeOf.get(submissionId)!,
      criteria: task.criteria.map((criterion) => {
        const record = releasedOf(submissionId, criterion.id);
        const own = byCriterion.find((a) => a.taskId === task.id && a.criterionId === criterion.id);
        return {
          criterionId: criterion.id,
          name: criterion.name,
          kind: criterion.kind,
          maxPoints: criterion.maxPoints,
          removed: own?.removed ?? false,
          keepAsBonus: own?.keepAsBonus ?? false,
          points: record?.points ?? null,
          reason: record?.reason ?? null,
          comment: record?.comment ?? null,
        };
      }),
    };
  });

  // Rule 3: the grade from released confirmed points only.
  const result = grade({
    tasks: snapshot.tasks.map((task) => ({
      taskId: task.id,
      criteria: task.criteria.map((c) => ({ criterionId: c.id, maxPoints: c.maxPoints })),
    })),
    confirmed: released.map((r) => {
      if (r.points === null) throw new Error(`Confirmed score record ${r.id} has no points`);
      return { taskId: taskOf.get(r.submissionId)!, criterionId: r.criterionId, points: r.points };
    }),
    adjustments,
    criterionAdjustments: byCriterion,
    settings: exam.settings,
  });
  return {
    released: true,
    grading: [],
    tasks,
    total: result.total,
    max: result.max,
    percent: Math.round(result.percent * 100) / 100, // 2 decimals (types.md)
    grade: result.grade,
  };
}
