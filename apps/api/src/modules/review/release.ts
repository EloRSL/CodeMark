import type { MyResults, ReleaseResponse } from '@codemark/contracts';
import { grade } from '@codemark/core';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { exams, submissions } from '../../db/schema';
import { ApiError } from '../../http/errors';
import { getFinalVersion, getTaskAdjustments, releaseQuery } from '../exams';
import { notifyOnceQuery } from '../platform';
import { getCheckResult, getCountedSubmissions } from '../submissions';
import { checkedIds, examAndState, recordStates } from './records';
import { scoreRecords } from './schema';

// review.release (api.md #32) and review.myResults (#33).

/**
 * The exam's stored release time. No function of the exams module returns it, so this reads the
 * column itself (role log, Changed).
 */
async function storedReleasedAt(db: Db, examId: string): Promise<string> {
  const row = await db
    .select({ releasedAt: exams.releasedAt })
    .from(exams)
    .where(eq(exams.id, examId))
    .get();
  if (row?.releasedAt == null) throw new Error(`Exam ${examId} is released but has no releasedAt`);
  return new Date(row.releasedAt).toISOString();
}

/**
 * Rule 2: counted submissions, except those of tasks removed without bonus, without a check
 * result, and without a confirmed record for every criterion of their task.
 */
async function notReady(db: Db, examId: string) {
  const [counted, adjustments] = await Promise.all([
    getCountedSubmissions(db, examId),
    getTaskAdjustments(db, examId),
  ]);
  const skipped = new Set(
    adjustments.filter((a) => a.removed && !a.keepAsBonus).map((a) => a.taskId),
  );
  const needed = counted.filter((c) => !skipped.has(c.taskId));
  if (needed.length === 0) return { notChecked: 0, notConfirmed: 0 };
  const [{ snapshot }, checked, recordsOf] = await Promise.all([
    getFinalVersion(db, examId),
    checkedIds(db, examId),
    recordStates(db, examId),
  ]);
  const criteriaOf = new Map(snapshot.tasks.map((t) => [t.id, t.criteria.map((c) => c.id)]));
  let notChecked = 0;
  let notConfirmed = 0;
  for (const { submissionId, taskId } of needed) {
    if (!checked.has(submissionId)) notChecked++;
    const confirmed = new Set(
      (recordsOf.get(submissionId) ?? [])
        .filter((r) => r.state === 'confirmed')
        .map((r) => r.criterionId),
    );
    if (!(criteriaOf.get(taskId) ?? []).every((id) => confirmed.has(id))) notConfirmed++;
  }
  return { notChecked, notConfirmed };
}

export async function releaseResults(
  db: Db,
  input: { examId: string; now: number },
): Promise<ReleaseResponse> {
  const { examId, now } = input;
  const { exam, state } = await examAndState(db, examId, now);
  // Rule 1. A practice exam is never released, so it never gets here.
  if (state === 'released') return { releasedAt: await storedReleasedAt(db, examId) };

  const details = await notReady(db, examId);
  if (exam.practice) {
    throw new ApiError('RELEASE_NOT_READY', 'A practice exam is never released', details);
  }
  if (state !== 'closed') {
    throw new ApiError('RELEASE_NOT_READY', `The exam is ${state}, not closed`, details);
  }
  if (details.notChecked > 0 || details.notConfirmed > 0) {
    throw new ApiError('RELEASE_NOT_READY', 'Some counted submissions are not ready', details);
  }

  // Rule 3, in one batch. A second release at the same time changes nothing: releaseQuery needs
  // phase published, released records are skipped, and the notice goes out once per exam.
  await db.batch([
    releaseQuery(db, examId, now),
    db
      .update(scoreRecords)
      .set({ releasedAt: now, updatedAt: now })
      .where(
        and(
          eq(scoreRecords.state, 'confirmed'),
          isNull(scoreRecords.releasedAt),
          inArray(
            scoreRecords.submissionId,
            db
              .select({ id: submissions.id })
              .from(submissions)
              .where(eq(submissions.examId, examId)),
          ),
        ),
      ),
    notifyOnceQuery(db, { examId, userId: null, kind: 'results_released', payload: {} }, now),
  ]);
  return { releasedAt: await storedReleasedAt(db, examId) };
}

const NOT_RELEASED: MyResults = {
  released: false,
  tasks: [],
  total: 0,
  max: 0,
  percent: 0,
  grade: null,
};

export async function myResults(
  db: Db,
  input: { examId: string; studentId: string; now: number },
): Promise<MyResults> {
  const { examId, studentId, now } = input;
  const { exam, state } = await examAndState(db, examId, now);
  if (state !== 'released') return NOT_RELEASED; // rule 1

  const [{ snapshot }, counted, adjustments] = await Promise.all([
    getFinalVersion(db, examId),
    getCountedSubmissions(db, examId),
    getTaskAdjustments(db, examId),
  ]);
  // Rule 2: the caller's counted submission of each task.
  const own = counted.filter((c) => c.studentId === studentId);
  const mine = new Map(own.map((c) => [c.taskId, c.submissionId]));
  const taskOf = new Map(own.map((c) => [c.submissionId, c.taskId]));
  const ids = [...mine.values()];
  const [records, checks] = await Promise.all([
    ids.length === 0
      ? []
      : db.select().from(scoreRecords).where(inArray(scoreRecords.submissionId, ids)),
    Promise.all(ids.map(async (id) => [id, await getCheckResult(db, id)] as const)),
  ]);
  const checkOf = new Map(checks);
  // Only released confirmed records reach the student (SEC-1, ADR2-8).
  const released = records.filter((r) => r.state === 'confirmed' && r.releasedAt !== null);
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
      criteria: task.criteria.map((criterion) => {
        const record = releasedOf(submissionId, criterion.id);
        return {
          criterionId: criterion.id,
          name: criterion.name,
          kind: criterion.kind,
          maxPoints: criterion.maxPoints,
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
    settings: exam.settings,
  });
  return {
    released: true,
    tasks,
    total: result.total,
    max: result.max,
    percent: Math.round(result.percent * 100) / 100, // 2 decimals (types.md)
    grade: result.grade,
  };
}
