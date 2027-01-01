import {
  DEFAULT_SETTINGS,
  LIMITS,
  type ExamForProfessor,
  type ExamForStudent,
  type ExamPhase,
  type ExamSettings,
  type ExamSummary,
  type ExamTiming,
  type StudentExamView,
  type Criterion,
  type CriterionAdjustment,
  type TaskAdjustment,
  type TaskAdjustmentBody,
  type ExamContent,
  type ExamVersionInfo,
  type SaveDraftQuery,
} from '@codemark/contracts';
import { buildStudentView, languageOf, stateOf } from '@codemark/core';
import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { addMemberQuery, type Membership } from '../accounts';
import { examMembers } from '../../db/schema';
import { notifyIfQuery, notifyQuery } from '../platform';
import { criterionAdjustments, exams, examVersions, taskAdjustments } from './schema';

export type ExamRecord = ExamTiming & {
  id: string;
  title: string;
  currentVersion: number;
  createdBy: string;
  settings: ExamSettings;
  releasedAt: number | null;
};

const JOIN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJoinCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const code = [...bytes].map((byte) => JOIN_CHARS[byte % JOIN_CHARS.length]).join('');
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function isUniqueConstraintViolation(error: unknown, constraint: string): boolean {
  return (
    error instanceof Error && error.message.includes(`UNIQUE constraint failed: ${constraint}`)
  );
}

async function examRow(db: Db, examId: string) {
  return db.select().from(exams).where(eq(exams.id, examId)).get();
}

export async function getExam(db: Db, examId: string): Promise<ExamRecord | null> {
  const row = await db
    .select({
      id: exams.id,
      title: exams.title,
      phase: exams.phase,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      closedAt: exams.closedAt,
      practice: exams.practice,
      currentVersion: exams.currentVersion,
      createdBy: exams.createdBy,
      settings: exams.settings,
      releasedAt: exams.releasedAt,
    })
    .from(exams)
    .where(eq(exams.id, examId))
    .get();
  return row ?? null;
}

export async function getExamState(db: Db, examId: string, now: number) {
  const exam = await getExam(db, examId);
  if (!exam) throw new ApiError('NOT_FOUND', 'No such exam');
  return stateOf(exam, now);
}

export async function getDraft(db: Db, examId: string): Promise<ExamContent | null> {
  const row = await db.select({ draft: exams.draft }).from(exams).where(eq(exams.id, examId)).get();
  return row?.draft ?? null;
}

export async function getVersion(
  db: Db,
  examId: string,
  version: number,
): Promise<{
  snapshot: ExamContent;
  studentView: StudentExamView;
  note: string;
  createdAt: number;
} | null> {
  const row = await db
    .select({
      snapshot: examVersions.snapshot,
      studentView: examVersions.studentView,
      note: examVersions.note,
      createdAt: examVersions.createdAt,
    })
    .from(examVersions)
    .where(and(eq(examVersions.examId, examId), eq(examVersions.version, version)))
    .get();
  return row ?? null;
}

/** Each task's starter code in every version, because a student may have started from an older one. */
export function getStarterCodes(
  db: Db,
  examId: string,
): Promise<{ taskId: string; code: string }[]> {
  return db
    .selectDistinct({
      taskId: sql<string>`json_extract(task.value, '$.id')`,
      code: sql<string>`json_extract(task.value, '$.starterCode')`,
    })
    .from(examVersions)
    .innerJoin(sql`json_each(${examVersions.studentView}, '$.tasks') AS task`, sql`true`)
    .where(eq(examVersions.examId, examId));
}

export async function getFinalVersion(
  db: Db,
  examId: string,
): Promise<{ version: number; snapshot: ExamContent }> {
  const exam = await db
    .select({ currentVersion: exams.currentVersion })
    .from(exams)
    .where(eq(exams.id, examId))
    .get();
  if (!exam) throw new ApiError('NOT_FOUND', 'No such exam');
  const version = await getVersion(db, examId, exam.currentVersion);
  if (!version) throw new ApiError('NOT_FOUND', 'The exam has no final version');
  return { version: exam.currentVersion, snapshot: version.snapshot };
}

/** The final version as students see it, for a request a student makes (CAP-5). */
export async function getFinalStudentView(db: Db, examId: string): Promise<StudentExamView> {
  const row = await db
    .select({ view: examVersions.studentView })
    .from(exams)
    .innerJoin(
      examVersions,
      and(eq(examVersions.examId, exams.id), eq(examVersions.version, exams.currentVersion)),
    )
    .where(eq(exams.id, examId))
    .get();
  if (!row) throw new Error(`Exam ${examId} has no final version`);
  return row.view;
}

const toAdjustment = (row: typeof taskAdjustments.$inferSelect): TaskAdjustment => ({
  taskId: row.taskId,
  removed: row.removed,
  keepAsBonus: row.keepAsBonus,
  decidedAt: new Date(row.decidedAt).toISOString(),
});

export async function getTaskAdjustments(db: Db, examId: string): Promise<TaskAdjustment[]> {
  const rows = await db.select().from(taskAdjustments).where(eq(taskAdjustments.examId, examId));
  return rows.map(toAdjustment);
}

const toCriterionAdjustment = (
  row: typeof criterionAdjustments.$inferSelect,
): CriterionAdjustment => ({ ...toAdjustment(row), criterionId: row.criterionId });

export async function getCriterionAdjustments(
  db: Db,
  examId: string,
): Promise<CriterionAdjustment[]> {
  const rows = await db
    .select()
    .from(criterionAdjustments)
    .where(eq(criterionAdjustments.examId, examId));
  return rows.map(toCriterionAdjustment);
}

function summary(
  row: Pick<
    typeof exams.$inferSelect,
    'id' | 'title' | 'phase' | 'opensAt' | 'closesAt' | 'closedAt' | 'practice' | 'currentVersion'
  >,
  role: 'professor' | 'student',
  now: number,
): ExamSummary {
  return {
    id: row.id,
    title: row.title,
    state: stateOf(row, now),
    opensAt: new Date(row.opensAt).toISOString(),
    closesAt: row.closesAt === null ? null : new Date(row.closesAt).toISOString(),
    currentVersion: row.currentVersion,
    role,
    practice: row.practice,
  };
}

export async function createExam(
  db: Db,
  callerId: string,
  body: { title: string; opensAt: string; closesAt: string | null; practice: boolean },
  now: number,
): Promise<ExamSummary> {
  const opensAt = Date.parse(body.opensAt);
  const closesAt = body.closesAt === null ? null : Date.parse(body.closesAt);
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = crypto.randomUUID();
    const joinCode = generateJoinCode();
    const row = {
      id,
      title: body.title,
      joinCode,
      opensAt,
      closesAt,
      phase: 'draft' as ExamPhase,
      practice: body.practice,
      settings: DEFAULT_SETTINGS,
      draft: { schemaVersion: 1, tasks: [] } as ExamContent,
      currentVersion: 0,
      closedAt: null,
      releasedAt: null,
      createdBy: callerId,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await db.batch([
        db.insert(exams).values(row),
        addMemberQuery(db, {
          examId: id,
          userId: callerId,
          role: 'professor',
          enrolmentNo: null,
          joinedAt: now,
        }),
      ]);
      return summary(row, 'professor', now);
    } catch (error) {
      if (attempt === 4 || !isUniqueConstraintViolation(error, 'exams.join_code')) throw error;
    }
  }
  throw new ApiError('INTERNAL', 'Could not generate a unique join code');
}

export async function listExams(db: Db, userId: string, now: number): Promise<ExamSummary[]> {
  const rows = await db
    .select({
      id: exams.id,
      title: exams.title,
      phase: exams.phase,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      closedAt: exams.closedAt,
      practice: exams.practice,
      currentVersion: exams.currentVersion,
      role: examMembers.role,
    })
    .from(exams)
    .innerJoin(examMembers, eq(exams.id, examMembers.examId))
    .where(eq(examMembers.userId, userId))
    .orderBy(desc(exams.opensAt));
  return rows.map((row) => summary(row, row.role, now));
}

export async function getExamDetail(
  db: Db,
  examId: string,
  caller: Pick<Membership, 'role' | 'finishedAt'>,
  now: number,
): Promise<ExamForProfessor | ExamForStudent> {
  if (caller.role === 'professor') {
    const row = await examRow(db, examId);
    if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
    const examSummary = summary(row, caller.role, now);
    const [versions, adjustments, byCriterion, finalVersionRows] = await db.batch([
      db
        .select({
          version: examVersions.version,
          createdAt: examVersions.createdAt,
          note: examVersions.note,
        })
        .from(examVersions)
        .where(eq(examVersions.examId, examId))
        .orderBy(asc(examVersions.version)),
      db.select().from(taskAdjustments).where(eq(taskAdjustments.examId, examId)),
      db.select().from(criterionAdjustments).where(eq(criterionAdjustments.examId, examId)),
      db
        .select({
          id: sql<string | null>`json_extract(task.value, '$.id')`,
          title: sql<string | null>`json_extract(task.value, '$.title')`,
          criteria: sql<string | null>`json_extract(task.value, '$.criteria')`, // as JSON text
        })
        .from(examVersions)
        .leftJoin(sql`json_each(${examVersions.snapshot}, '$.tasks') AS task`, sql`true`)
        .where(and(eq(examVersions.examId, examId), eq(examVersions.version, row.currentVersion))),
    ]);
    if (row.currentVersion > 0) {
      if (finalVersionRows.length === 0) {
        throw new Error(`Exam ${examId} has no row for version ${row.currentVersion}`);
      }
      if (finalVersionRows.some((t) => t.id === null || t.title === null || t.criteria === null)) {
        throw new Error(`Exam ${examId} has a broken row for version ${row.currentVersion}`);
      }
    }
    const versionInfo: ExamVersionInfo[] = versions.map((version) => ({
      version: version.version,
      createdAt: new Date(version.createdAt).toISOString(),
      note: version.note,
    }));
    return {
      role: 'professor',
      exam: examSummary,
      joinCode: row.joinCode,
      settings: row.settings,
      draft: row.draft,
      draftRev: row.draftRev,
      finalVersionTasks: finalVersionRows.map(({ id, title, criteria }) => ({
        id: id as string,
        title: title as string,
        criteria: (JSON.parse(criteria as string) as Criterion[]).map(
          ({ id, name, maxPoints }) => ({ id, name, maxPoints }),
        ),
      })),
      versions: versionInfo,
      adjustments: adjustments.map(toAdjustment),
      criterionAdjustments: byCriterion.map(toCriterionAdjustment),
    };
  }
  const row = await db
    .select({
      id: exams.id,
      title: exams.title,
      phase: exams.phase,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      closedAt: exams.closedAt,
      practice: exams.practice,
      currentVersion: exams.currentVersion,
      settings: exams.settings,
    })
    .from(exams)
    .where(eq(exams.id, examId))
    .get();
  if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
  const examSummary = summary(row, 'student', now);
  const state = stateOf(row, now);
  let view = null;
  if (state !== 'draft' && state !== 'scheduled') {
    const version = await db
      .select({ studentView: examVersions.studentView })
      .from(examVersions)
      .where(and(eq(examVersions.examId, examId), eq(examVersions.version, row.currentVersion)))
      .get();
    if (!version && row.currentVersion > 0) {
      throw new Error(`Exam ${examId} has no row for version ${row.currentVersion}`);
    }
    view = version?.studentView ?? null;
  }
  return {
    role: 'student',
    exam: examSummary,
    autocomplete: row.settings.autocomplete,
    view,
    finishedAt: caller.finishedAt === null ? null : new Date(caller.finishedAt).toISOString(),
  };
}

/**
 * With `rev`, only while the stored draft is still the one this draft started from. The last save of a
 * closing page may also follow the save of its own that still ran (api.md #14 rule 3).
 */
export async function saveDraft(
  db: Db,
  examId: string,
  draft: ExamContent,
  { rev, page, closing }: SaveDraftQuery,
  now: number,
) {
  const state = await getExamState(db, examId, now);
  if (state === 'closed' || state === 'released') {
    throw new ApiError('EXAM_CLOSED', 'The exam is closed');
  }
  const ownSaveFirst =
    rev !== undefined && page && closing
      ? and(eq(exams.draftRev, rev + 1), eq(exams.draftPage, page))
      : undefined;
  const saved = await db
    .update(exams)
    .set({
      draft,
      draftRev: sql`${exams.draftRev} + 1`,
      draftPage: page ?? null,
      updatedAt: now,
    })
    .where(
      and(
        eq(exams.id, examId),
        rev === undefined ? undefined : or(eq(exams.draftRev, rev), ownSaveFirst),
      ),
    )
    .returning({ rev: exams.draftRev })
    .get();
  if (!saved) throw new ApiError('CONFLICT', 'A newer draft was saved meanwhile');
  return { savedAt: new Date(now).toISOString(), rev: saved.rev };
}

export async function updateExamSettings(
  db: Db,
  examId: string,
  body: { title?: string; opensAt?: string; closesAt?: string; settings?: ExamSettings },
  now: number,
): Promise<ExamSummary> {
  const row = await examRow(db, examId);
  if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
  const state = stateOf(row, now);

  const fields: Partial<typeof exams.$inferInsert> = {};
  if (body.title !== undefined) fields.title = body.title;
  if (body.settings !== undefined) {
    if (state === 'released') throw new ApiError('EXAM_CLOSED', 'The exam is released');
    fields.settings = body.settings;
  }
  if (body.opensAt !== undefined) {
    if (state !== 'draft' && state !== 'scheduled') {
      throw new ApiError('CONFLICT', 'The opening time cannot change in this state');
    }
    fields.opensAt = Date.parse(body.opensAt);
  }
  if (body.closesAt !== undefined) {
    if (state !== 'draft' && state !== 'scheduled' && state !== 'open') {
      throw new ApiError('EXAM_CLOSED', 'The closing time cannot change in this state');
    }
    if (row.practice) throw new ApiError('BAD_REQUEST', 'A practice exam has no closing time');
    const requested = Date.parse(body.closesAt);
    fields.closesAt = requested < now ? now : requested;
  }

  const opensAt = fields.opensAt ?? row.opensAt;
  const closesAt = fields.closesAt !== undefined ? fields.closesAt : row.closesAt;
  if (closesAt !== null && closesAt <= opensAt) {
    throw new ApiError('BAD_REQUEST', 'closesAt must be later than opensAt');
  }
  fields.updatedAt = now;
  // The cron may have closed the exam since the read: with a later closing time, a closed exam
  // would count new work as on time (isOnTime).
  const stillOpen = fields.closesAt === undefined ? undefined : isNull(exams.closedAt);
  const updated = await db
    .update(exams)
    .set(fields)
    .where(and(eq(exams.id, examId), stillOpen))
    .returning()
    .get();
  if (!updated) throw new ApiError('EXAM_CLOSED', 'The exam closed meanwhile');
  return summary(updated, 'professor', now);
}

export async function publishExam(db: Db, examId: string, now: number) {
  const row = await examRow(db, examId);
  if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
  const state = stateOf(row, now);
  if (state !== 'draft') throw new ApiError('CONFLICT', 'Publish is allowed only in draft');
  if (row.draft.tasks.length === 0) throw new ApiError('BAD_REQUEST', 'The draft has no task');
  if (row.closesAt !== null && row.closesAt <= now) {
    // published, it would be closed for good: a closed exam never reopens (ADR-002)
    throw new ApiError('BAD_REQUEST', 'The closing time has passed');
  }
  const studentView = buildStudentView(row.draft);
  try {
    await db.batch([
      db.insert(examVersions).values({
        examId,
        version: 1,
        snapshot: row.draft,
        studentView,
        note: '',
        createdAt: now,
      }),
      db
        .update(exams)
        .set({ phase: 'published', currentVersion: 1, updatedAt: now })
        .where(eq(exams.id, examId)),
    ]);
  } catch (error) {
    if (isUniqueConstraintViolation(error, 'exam_versions.exam_id, exam_versions.version')) {
      throw new ApiError('CONFLICT', 'The exam was published by another request');
    }
    throw error;
  }
  return { version: 1 };
}

export async function newExamVersion(db: Db, examId: string, note: string, now: number) {
  const row = await examRow(db, examId);
  if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
  const state = stateOf(row, now);
  if (state === 'draft') throw new ApiError('CONFLICT', 'Publish the exam first');
  if (state === 'closed' || state === 'released') {
    throw new ApiError('EXAM_CLOSED', 'The exam is closed');
  }
  if (row.draft.tasks.length === 0) throw new ApiError('BAD_REQUEST', 'The draft has no task');
  const current = await getVersion(db, examId, row.currentVersion);
  if (current && JSON.stringify(current.snapshot) === JSON.stringify(row.draft)) {
    throw new ApiError('CONFLICT', 'The draft is unchanged');
  }
  // answers already submitted would run as another language (api.md #17)
  const changed = row.draft.tasks.some((task) => {
    const published = current?.snapshot.tasks.find((t) => t.id === task.id);
    return published && languageOf(published) !== languageOf(task);
  });
  if (changed) throw new ApiError('BAD_REQUEST', 'A published task keeps its language');
  const version = row.currentVersion + 1;
  const studentView = buildStudentView(row.draft);
  const statements: BatchItem[] = [
    db.insert(examVersions).values({
      examId,
      version,
      snapshot: row.draft,
      studentView,
      note,
      createdAt: now,
    }),
    db.update(exams).set({ currentVersion: version, updatedAt: now }).where(eq(exams.id, examId)),
  ];
  if (state === 'open') {
    statements.push(
      notifyQuery(
        db,
        { examId, userId: null, kind: 'task_changed', payload: { version, note } },
        now,
      ),
    );
  }
  try {
    await db.batch(statements as [BatchItem, ...BatchItem[]]);
  } catch (error) {
    if (isUniqueConstraintViolation(error, 'exam_versions.exam_id, exam_versions.version')) {
      throw new ApiError('CONFLICT', 'A new version was created by another request');
    }
    throw error;
  }
  return { version };
}

/** Closes due exams; `also(examId)` goes into each close's batch (the cron's sandbox queue, S44). */
export async function closeDueExams(
  db: Db,
  now: number,
  also: (examId: string) => BatchItem[] = () => [],
): Promise<number> {
  // checked again in each close: the professor may move the closing time in between
  const isDue = and(
    eq(exams.phase, 'published'),
    eq(exams.practice, false),
    isNull(exams.closedAt),
    lte(sql`${exams.closesAt} + ${LIMITS.graceMs}`, now),
  );
  const due = await db
    .select({ id: exams.id, createdBy: exams.createdBy })
    .from(exams)
    .where(isDue)
    .limit(LIMITS.examsClosedPerCronRun);
  let closed = 0;
  for (const exam of due) {
    const [closedRows] = await db.batch([
      db
        .update(exams)
        .set({ closedAt: now, updatedAt: now })
        .where(and(eq(exams.id, exam.id), isDue))
        .returning({ id: exams.id }),
      notifyIfQuery(
        db,
        { examId: exam.id, userId: exam.createdBy, kind: 'exam_closed', payload: {} },
        now,
        // only from the run that closed it, and once
        sql`EXISTS (SELECT 1 FROM ${exams} WHERE ${exams.id} = ${exam.id} AND ${exams.closedAt} = ${now})
          AND NOT EXISTS (SELECT 1 FROM notices WHERE exam_id = ${exam.id} AND kind = 'exam_closed')`,
      ),
      ...also(exam.id),
    ]);
    if (closedRows.length === 1) {
      closed++;
    }
  }
  return closed;
}

type Removal = { removed: boolean; keepAsBonus: boolean };

/**
 * `tasks` and `criteria` are the adjustments the release was checked with. When one that removed
 * something without bonus no longer does, its scores may be missing, so phase becomes NULL, which
 * the column refuses, and the caller's whole batch rolls back (`isStaleRelease`, issue #218).
 */
export function releaseQuery(
  db: Db,
  examId: string,
  now: number,
  tasks: TaskAdjustment[],
  criteria: CriterionAdjustment[],
): BatchItem {
  const isOut = (a: Removal) => a.removed && !a.keepAsBonus;
  const outTasks = tasks.filter(isOut).map((a) => a.taskId);
  const outCriteria = criteria.filter(isOut).map((a) => a.taskId + a.criterionId);
  const stillOut = sql`
    (SELECT count(*) FROM task_adjustments
      WHERE exam_id = ${examId} AND removed AND NOT keep_as_bonus
      AND task_id IN (SELECT value FROM json_each(${JSON.stringify(outTasks)}))) = ${outTasks.length}
    AND (SELECT count(*) FROM criterion_adjustments
      WHERE exam_id = ${examId} AND removed AND NOT keep_as_bonus
      AND task_id || criterion_id IN (SELECT value FROM json_each(${JSON.stringify(outCriteria)}))) = ${outCriteria.length}`;
  return db
    .update(exams)
    .set({
      phase: sql`CASE WHEN ${stillOut} THEN 'released' END`,
      releasedAt: now,
      updatedAt: now,
    })
    .where(and(eq(exams.id, examId), eq(exams.phase, 'published')));
}

/** Whether a batch failed because `releaseQuery` found an adjustment taken back. */
export const isStaleRelease = (error: unknown) =>
  error instanceof Error && error.message.includes('NOT NULL constraint failed: exams.phase');

/** The final version's task, for an adjustment; only in Closed and Released. */
async function adjustableTask(db: Db, examId: string, taskId: string, now: number) {
  const row = await examRow(db, examId);
  if (!row) throw new ApiError('NOT_FOUND', 'No such exam');
  const state = stateOf(row, now);
  if (state !== 'closed' && state !== 'released') {
    throw new ApiError('CONFLICT', 'Adjustments are allowed only after closing');
  }
  const { snapshot } = await getFinalVersion(db, examId);
  const task = snapshot.tasks.find((t) => t.id === taskId);
  if (!task) throw new ApiError('NOT_FOUND', 'No such task in the final version');
  return task;
}

/** The statement itself checks for the release, which may come after the adjustment's reads. */
const gradeChangedQuery = (db: Db, examId: string, taskId: string, now: number) =>
  notifyIfQuery(
    db,
    { examId, userId: null, kind: 'grade_changed', payload: { taskId } },
    now,
    sql`EXISTS (SELECT 1 FROM exams WHERE id = ${examId} AND phase = 'released')`,
  );

export async function adjustTask(
  db: Db,
  examId: string,
  taskId: string,
  { removed, keepAsBonus }: TaskAdjustmentBody,
  now: number,
  callerId: string,
): Promise<TaskAdjustment> {
  await adjustableTask(db, examId, taskId, now);
  const decision = { removed, keepAsBonus, decidedBy: callerId, decidedAt: now };
  const row = { examId, taskId, ...decision };
  await db.batch([
    db
      .insert(taskAdjustments)
      .values(row)
      .onConflictDoUpdate({
        target: [taskAdjustments.examId, taskAdjustments.taskId],
        set: decision,
      }),
    gradeChangedQuery(db, examId, taskId, now),
  ]);
  return toAdjustment(row);
}

export async function adjustCriterion(
  db: Db,
  examId: string,
  { taskId, criterionId }: { taskId: string; criterionId: string },
  { removed, keepAsBonus }: TaskAdjustmentBody,
  now: number,
  callerId: string,
): Promise<CriterionAdjustment> {
  const task = await adjustableTask(db, examId, taskId, now);
  if (!task.criteria.some((criterion) => criterion.id === criterionId)) {
    throw new ApiError('NOT_FOUND', 'No such criterion in the task');
  }
  const decision = { removed, keepAsBonus, decidedBy: callerId, decidedAt: now };
  const row = { examId, taskId, criterionId, ...decision };
  await db.batch([
    db
      .insert(criterionAdjustments)
      .values(row)
      .onConflictDoUpdate({
        target: [
          criterionAdjustments.examId,
          criterionAdjustments.taskId,
          criterionAdjustments.criterionId,
        ],
        set: decision,
      }),
    gradeChangedQuery(db, examId, taskId, now),
  ]);
  return toCriterionAdjustment(row);
}
