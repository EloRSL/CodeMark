import {
  JobPayloads,
  JobType,
  LIMITS,
  Notice,
  NoticePayloads,
  type JobPayload,
  type NoticeKind,
  type UserRole,
} from '@codemark/contracts';
import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, max, sql, type SQL } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { jobs, notices } from './schema';

// Jobs and notices (internal-interfaces.md section 3, platform; ADR-005).

export type NewJob<T extends JobType = JobType> = {
  type: T;
  payload: JobPayload<T>;
  dedupeKey: string;
  runAfter: number;
};

export type NoticePayload<K extends NoticeKind> = ReturnType<(typeof NoticePayloads)[K]['parse']>;
export type NewNotice<K extends NoticeKind = NoticeKind> = {
  examId: string;
  userId: string | null;
  kind: K;
  payload: NoticePayload<K>;
};

export type JobContext = { db: Db; env: Env; now: number; attempt: number }; // attempt starts at 1
export type JobOutcome = { kind: 'done' } | { kind: 'wait'; runAfter: number };
export type JobHandlerDef<T extends JobType> = {
  run(payload: JobPayload<T>, ctx: JobContext): Promise<JobOutcome>; // throw to fail the attempt
  onFailed?(payload: JobPayload<T>, ctx: JobContext): Promise<void>; // after the last attempt
};
export type JobHandlers = { [T in JobType]: JobHandlerDef<T> };

const insertJob = (db: Db, job: NewJob, now: number) =>
  db
    .insert(jobs)
    .values({
      id: crypto.randomUUID(),
      type: job.type,
      payload: JobPayloads[job.type].parse(job.payload), // throws on a bad payload (DM-2)
      status: 'queued',
      runAfter: job.runAfter,
      dedupeKey: job.dedupeKey,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: jobs.dedupeKey });

export function enqueueQuery(db: Db, job: NewJob, now: number): BatchItem {
  return insertJob(db, job, now);
}

export async function enqueue(db: Db, job: NewJob, now: number): Promise<void> {
  await insertJob(db, job, now).run();
}

const insertNotice = (db: Db, notice: NewNotice, now: number) =>
  db.insert(notices).values({
    examId: notice.examId,
    userId: notice.userId,
    kind: notice.kind,
    payload: NoticePayloads[notice.kind].parse(notice.payload),
    createdAt: now,
  });

export function notifyQuery(db: Db, notice: NewNotice, now: number): BatchItem {
  return insertNotice(db, notice, now);
}

/** Inserts the notice only while `condition` holds, decided inside the statement (`INSERT ... SELECT ... WHERE`). */
export function notifyIfQuery(db: Db, notice: NewNotice, now: number, condition: SQL): BatchItem {
  const payload = NoticePayloads[notice.kind].parse(notice.payload);
  return db.insert(notices).select(
    db
      .select({
        id: sql<number>`NULL`.as('id'),
        examId: sql<string>`${notice.examId}`.as('exam_id'),
        userId: sql<string | null>`${notice.userId}`.as('user_id'),
        kind: sql<NoticeKind>`${notice.kind}`.as('kind'),
        payload: sql<string>`${JSON.stringify(payload)}`.as('payload'),
        createdAt: sql<number>`${now}`.as('created_at'),
      })
      .from(sql`(SELECT 1 WHERE ${condition})`),
  );
}

export function notifyOnceQuery(db: Db, notice: NewNotice, now: number): BatchItem {
  return notifyIfQuery(
    db,
    notice,
    now,
    sql`NOT EXISTS (SELECT 1 FROM notices WHERE exam_id = ${notice.examId} AND kind = ${notice.kind})`,
  );
}

export async function notify(db: Db, notice: NewNotice, now: number): Promise<void> {
  await insertNotice(db, notice, now).run();
}

type JobRow = typeof jobs.$inferSelect;

const STOPPED = 'run stopped before it finished';
const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 1000);

/** Claims and runs due jobs one at a time. Returns the number claimed, including failed ones. */
export async function runDueJobs(
  db: Db,
  env: Env,
  now: number,
  limit: number,
  handlers: JobHandlers,
): Promise<number> {
  const setJob = (id: string, fields: Partial<JobRow>) =>
    db
      .update(jobs)
      .set({ ...fields, lockedUntil: null, updatedAt: now })
      .where(eq(jobs.id, id));

  // JobPayloads[type] parses what handlers[type] takes; TypeScript can't relate the two lookups
  const handlerOf = (type: JobType) => handlers[type] as JobHandlerDef<JobType>;

  const failed = async (job: JobRow) => {
    const onFailed = handlerOf(job.type).onFailed;
    const payload = JobPayloads[job.type].safeParse(job.payload);
    if (!onFailed || !payload.success) return;
    try {
      await onFailed(payload.data, { db, env, now, attempt: job.attempts });
    } catch (error) {
      console.error(`onFailed of job ${job.id} threw`, error);
      // Left failed, its submission would never get score records, and nothing queues it again.
      // The next claim is attempt 6 or later, which runs only onFailed.
      await setJob(job.id, {
        status: 'queued',
        runAfter: now + LIMITS.jobRetryDelaysMs[LIMITS.jobRetryDelaysMs.length - 1]!,
        lastError: `onFailed: ${errorText(error)}`.slice(0, 1000),
      });
    }
  };

  // 1. An expired lock means the run holding the job was stopped: a failed attempt (ADR5-3).
  const expired = and(eq(jobs.status, 'running'), lt(jobs.lockedUntil, now));
  await db
    .update(jobs)
    .set({ status: 'queued', lockedUntil: null, lastError: STOPPED, updatedAt: now })
    .where(and(expired, lt(jobs.attempts, LIMITS.jobMaxAttempts)));
  const spent = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(expired, gte(jobs.attempts, LIMITS.jobMaxAttempts)))
    .limit(limit);

  let claimed = 0;
  for (const { id } of spent) {
    const job = await db
      .update(jobs)
      .set({ status: 'failed', lockedUntil: null, lastError: STOPPED, updatedAt: now })
      .where(and(eq(jobs.id, id), expired))
      .returning()
      .get();
    if (!job) continue; // another run failed it first
    claimed++;
    await failed(job);
  }
  if (claimed >= limit) return claimed;

  // 2. Find and claim in one statement, so runs that start together never take the same job
  // (issue #185). By type in JobType's order, so a grade.repeat waits for every due
  // grade.submission (S46), then the oldest first.
  const claimNext = async () => {
    for (const type of JobType.options) {
      const next = db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.status, 'queued'), eq(jobs.type, type), lte(jobs.runAfter, now)))
        .orderBy(asc(jobs.runAfter))
        .limit(1);
      const job = await db
        .update(jobs)
        .set({
          status: 'running',
          lockedUntil: now + LIMITS.jobLockMs,
          attempts: sql`${jobs.attempts} + 1`,
          updatedAt: now,
        })
        .where(inArray(jobs.id, next))
        .returning()
        .get();
      if (job) return job;
    }
    return undefined;
  };

  // 3. One at a time, so a stopped run leaves at most one job locked.
  while (claimed < limit) {
    const job = await claimNext();
    if (!job) break; // nothing is due
    claimed++;

    // 4. A payload that fails its schema can't run, and onFailed can't take it either.
    const payload = JobPayloads[job.type].safeParse(job.payload);
    if (!payload.success) {
      console.error(
        `job ${job.id} (${job.type}) has a payload that breaks its schema`,
        payload.error,
      );
      await setJob(job.id, { status: 'failed', lastError: errorText(payload.error) });
      continue;
    }

    if (job.attempts > LIMITS.jobMaxAttempts) {
      await setJob(job.id, { status: 'failed' });
      await failed(job);
      continue;
    }

    // 5. and 6.
    let outcome: JobOutcome;
    try {
      outcome = await handlerOf(job.type).run(payload.data, {
        db,
        env,
        now,
        attempt: job.attempts,
      });
    } catch (error) {
      // last_error keeps only the message; the log keeps the stack.
      console.error(`job ${job.id} (${job.type}) failed on attempt ${job.attempts}`, error);
      const delay = LIMITS.jobRetryDelaysMs[job.attempts - 1];
      if (job.attempts < LIMITS.jobMaxAttempts && delay !== undefined) {
        await setJob(job.id, {
          status: 'queued',
          runAfter: now + delay,
          lastError: errorText(error),
        });
      } else {
        await setJob(job.id, { status: 'failed', lastError: errorText(error) });
        await failed(job);
      }
      continue;
    }
    if (outcome.kind === 'done') await setJob(job.id, { status: 'done' });
    else
      await setJob(job.id, {
        status: 'queued',
        runAfter: outcome.runAfter,
        attempts: job.attempts - 1, // a budget wait spends no attempt
      });
  }
  return claimed;
}

/** The notices an exam member may see (api.md #10, rules 2 to 4). */
export async function listNotices(
  db: Db,
  viewer: { examId: string; userId: string; role: UserRole },
  since: number | undefined,
): Promise<{ notices: Notice[]; latestNoticeId: number }> {
  // One seek on (exam_id, user_id, id) per recipient, never an OR, which scans every student's notices (CAP-8).
  const page = (recipient: SQL, from: number) =>
    db
      .select()
      .from(notices)
      .where(and(eq(notices.examId, viewer.examId), recipient, gt(notices.id, from)))
      .orderBy(asc(notices.id))
      .limit(LIMITS.noticesPerPoll);
  // Only a cursor: the exam's newest notice, whoever it is for, reads one row (CAP-8).
  const latest = db
    .select({ id: max(notices.id) })
    .from(notices)
    .where(eq(notices.examId, viewer.examId));
  if (since === undefined) {
    const [row] = await latest;
    return { notices: [], latestNoticeId: row?.id ?? 0 };
  }
  // A professor gets only their own notices; a student also those for every student (userId null).
  const [own, toAll, [row]] = await db.batch([
    page(eq(notices.userId, viewer.userId), since),
    page(viewer.role === 'student' ? isNull(notices.userId) : sql`0`, since),
    latest,
  ]);
  const rows = [...own, ...toAll].sort((a, b) => a.id - b.id).slice(0, LIMITS.noticesPerPoll);
  return {
    notices: rows.map((n) =>
      Notice.parse({ ...n, createdAt: new Date(n.createdAt).toISOString() }),
    ),
    latestNoticeId: row?.id ?? 0,
  };
}
