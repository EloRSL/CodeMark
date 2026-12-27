import { LIMITS } from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../../db/client';
import { jobs, notices } from './schema';
import {
  enqueue,
  enqueueQuery,
  listNotices,
  notify,
  notifyQuery,
  runDueJobs,
  type JobContext,
  type JobHandlers,
  type JobOutcome,
} from './service';

const db = createDb(env.DB);
const T = Date.parse('2026-12-01T10:00:00Z');
const sub = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const job = (n: number, runAfter = T) => ({
  type: 'grade.submission' as const,
  payload: { submissionId: sub(n) },
  dedupeKey: `grade:${n}`,
  runAfter,
});
const row = async (dedupeKey: string) =>
  (await db.select().from(jobs).where(eq(jobs.dedupeKey, dedupeKey)).get())!;

/** Handlers whose run and onFailed are spies; run answers done unless told otherwise. */
function spyHandlers(run?: (ctx: JobContext) => Promise<JobOutcome>) {
  const spies = {
    run: vi.fn(async (_payload: unknown, ctx: JobContext) =>
      run ? run(ctx) : ({ kind: 'done' } as const),
    ),
    onFailed: vi.fn<(payload: unknown, ctx: JobContext) => Promise<void>>(async () => {}),
  };
  const handlers: JobHandlers = { 'grade.submission': spies, 'grade.repeat': spies };
  return { handlers, ...spies };
}

beforeEach(async () => {
  await db.delete(jobs);
  await db.delete(notices);
});

describe('enqueue', () => {
  it('queues a job once per dedupe key, alone or in a batch', async () => {
    await enqueue(db, job(1), T);
    await enqueue(db, job(1, T + 5), T);
    await db.batch([enqueueQuery(db, job(1), T), enqueueQuery(db, job(2), T)]);
    expect(await db.select().from(jobs)).toHaveLength(2);
    expect(await row('grade:1')).toMatchObject({ status: 'queued', attempts: 0, runAfter: T });
  });

  it('throws on a bad payload and queues nothing', async () => {
    const bad = { ...job(1), payload: { submissionId: 'not-a-uuid' } };
    await expect(enqueue(db, bad, T)).rejects.toThrow();
    expect(() => enqueueQuery(db, bad, T)).toThrow();
    expect(await db.select().from(jobs)).toHaveLength(0);
  });
});

describe('runDueJobs', () => {
  it('runs due jobs, oldest run_after first, up to the limit', async () => {
    await enqueue(db, job(1, T - 1), T);
    await enqueue(db, job(2, T - 2), T);
    await enqueue(db, job(3, T - 3), T);
    await enqueue(db, job(4, T + 1), T); // not due yet
    const { handlers, run } = spyHandlers();
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(2);
    expect(run.mock.calls.map(([payload]) => payload)).toEqual([
      { submissionId: sub(3) },
      { submissionId: sub(2) },
    ]);
    expect(await row('grade:3')).toMatchObject({ status: 'done', attempts: 1, lockedUntil: null });
    expect(await row('grade:1')).toMatchObject({ status: 'queued', attempts: 0 });
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(1);
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(0);
  });

  it('claims every due grade.submission before a grade.repeat, whatever their run_after (S46)', async () => {
    const repeat = (n: number, runAfter: number) => ({
      type: 'grade.repeat' as const,
      payload: { submissionId: sub(n), round: 2 },
      dedupeKey: `grade-repeat:${n}:2`,
      runAfter,
    });
    await enqueue(db, repeat(5, T - 30), T);
    await enqueue(db, repeat(6, T - 20), T);
    await enqueue(db, job(1, T - 2), T);
    await enqueue(db, job(2, T - 1), T);
    await enqueue(db, repeat(7, T + 1), T); // not due yet
    const { handlers, run } = spyHandlers();
    expect(await runDueJobs(db, env, T, 3, handlers)).toBe(3);
    expect(await runDueJobs(db, env, T, 3, handlers)).toBe(1);
    expect(run.mock.calls.map(([payload]) => payload)).toEqual([
      { submissionId: sub(1) },
      { submissionId: sub(2) },
      { submissionId: sub(5), round: 2 },
      { submissionId: sub(6), round: 2 },
    ]);
  });

  it('lets only one of two runs claim a job', async () => {
    await enqueue(db, job(1), T);
    const { handlers, run } = spyHandlers();
    const counts = await Promise.all([
      runDueJobs(db, env, T, 2, handlers),
      runDueJobs(db, env, T, 2, handlers),
    ]);
    expect(counts[0] + counts[1]).toBe(1);
    expect(run).toHaveBeenCalledOnce();
  });

  it('lets four runs that start together take four different jobs (issue #185)', async () => {
    for (const n of [1, 2, 3, 4, 5]) await enqueue(db, job(n, T - n), T);
    const locks = new Set<number | null>();
    const { handlers, run } = spyHandlers(async () => {
      const rows = await db.select().from(jobs).where(eq(jobs.status, 'running'));
      for (const r of rows) locks.add(r.lockedUntil);
      return { kind: 'done' };
    });
    const counts = await Promise.all([1, 2, 3, 4].map(() => runDueJobs(db, env, T, 1, handlers)));
    expect(counts).toEqual([1, 1, 1, 1]);
    // the four oldest, each once; the newest waits for the next run
    const ran = run.mock.calls.map(
      ([payload]) => (payload as { submissionId: string }).submissionId,
    );
    expect(ran.sort()).toEqual([2, 3, 4, 5].map(sub));
    expect((await row('grade:1')).status).toBe('queued');
    expect([...locks]).toEqual([T + LIMITS.jobLockMs]); // each running job, while it runs
  });

  it('claims one job at a time, so only the running one is locked', async () => {
    await enqueue(db, job(1), T);
    await enqueue(db, job(2), T);
    const running: (number | null)[][] = [];
    const { handlers } = spyHandlers(async () => {
      const rows = await db.select().from(jobs).where(eq(jobs.status, 'running'));
      running.push(rows.map((r) => r.lockedUntil));
      return { kind: 'done' };
    });
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(2);
    // the running job is locked until now + jobLockMs (ADR5-3), so a stopped run frees it later
    expect(running).toEqual([[T + LIMITS.jobLockMs], [T + LIMITS.jobLockMs]]);
  });

  it('retries after 1, 5, 15 and 60 minutes, then fails and calls onFailed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await enqueue(db, job(1), T);
    const { handlers, run, onFailed } = spyHandlers(async (ctx) => {
      throw new Error(ctx.attempt + 'x'.repeat(1200));
    });
    let now = T;
    for (const [i, delay] of LIMITS.jobRetryDelaysMs.entries()) {
      expect(await runDueJobs(db, env, now, 2, handlers)).toBe(1);
      const after = await row('grade:1');
      expect(after).toMatchObject({ status: 'queued', attempts: i + 1, runAfter: now + delay });
      expect(after.lastError).toBe(i + 1 + 'x'.repeat(999));
      expect(await runDueJobs(db, env, now + delay - 1, 2, handlers)).toBe(0);
      now += delay;
    }
    expect(onFailed).not.toHaveBeenCalled();
    expect(await runDueJobs(db, env, now, 2, handlers)).toBe(1);
    expect(await row('grade:1')).toMatchObject({
      status: 'failed',
      attempts: 5,
      lastError: 5 + 'x'.repeat(999),
    });
    expect(run.mock.calls.map(([, ctx]) => ctx.attempt)).toEqual([1, 2, 3, 4, 5]);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onFailed.mock.calls[0]![1].attempt).toBe(5);
    // Each failed attempt is logged with its error, so the stack isn't lost.
    expect(log).toHaveBeenCalledTimes(5);
    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(/^job .+ \(grade\.submission\) failed on attempt 5$/),
      expect.any(Error),
    );
    log.mockRestore();
  });

  it('spends no attempt on a budget wait', async () => {
    await enqueue(db, job(1), T);
    const { handlers, run } = spyHandlers(async () => ({ kind: 'wait', runAfter: T + 3600_000 }));
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(1);
    expect(run.mock.calls[0]![1].attempt).toBe(1);
    expect(await row('grade:1')).toMatchObject({
      status: 'queued',
      attempts: 0,
      runAfter: T + 3600_000,
      lockedUntil: null,
    });
  });

  it('fails a bad payload at once, without running it or calling onFailed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await db.insert(jobs).values({
      id: crypto.randomUUID(),
      type: 'grade.submission',
      payload: { submissionId: 'not-a-uuid' },
      status: 'queued',
      runAfter: T,
      dedupeKey: 'bad',
      createdAt: T,
      updatedAt: T,
    });
    const { handlers, run, onFailed } = spyHandlers();
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(1);
    const after = await row('bad');
    expect(after.status).toBe('failed');
    expect(after.lastError).toContain('submissionId');
    expect(run).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('(grade.submission) has a payload that breaks its schema'),
      expect.anything(),
    );
    log.mockRestore();
  });

  it('logs an onFailed that throws, tries only that again later and goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await enqueue(db, job(1, T - 1), T);
    await enqueue(db, job(2), T);
    await db.update(jobs).set({ attempts: 4 }).where(eq(jobs.dedupeKey, 'grade:1'));
    const { handlers, run, onFailed } = spyHandlers(async (ctx) => {
      if (ctx.attempt === 5) throw new Error('run broke');
      return { kind: 'done' };
    });
    onFailed.mockRejectedValueOnce(new Error('x'.repeat(1200)));
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(2);
    // failed for good, its submission would have no score records and block the release
    const later = T + LIMITS.jobRetryDelaysMs.at(-1)!;
    expect(await row('grade:1')).toMatchObject({
      status: 'queued',
      runAfter: later,
      lastError: `onFailed: ${'x'.repeat(990)}`, // at most 1000 characters in all
    });
    expect(await row('grade:2')).toMatchObject({ status: 'done' });
    expect(run).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(2); // the failed run, then onFailed
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining('onFailed'), expect.any(Error));

    // a sixth run would ask the AI again, every hour while onFailed throws (ADR5-3: five attempts)
    expect(await runDueJobs(db, env, later, 2, handlers)).toBe(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(onFailed).toHaveBeenCalledTimes(2);
    expect(await row('grade:1')).toMatchObject({ status: 'failed' });
    error.mockRestore();
  });

  const lockExpired = (dedupeKey: string, attempts: number) =>
    db
      .update(jobs)
      .set({ status: 'running', attempts, lockedUntil: T - 1 })
      .where(eq(jobs.dedupeKey, dedupeKey));

  it('returns a job with an expired lock to the queue as a failed attempt', async () => {
    await enqueue(db, job(1, T - 10), T);
    await lockExpired('grade:1', 2);
    const { handlers, run } = spyHandlers(async () => {
      throw new Error('again');
    });
    // the run_after is unchanged, so the same run claims it again as attempt 3
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(1);
    expect(run.mock.calls[0]![1].attempt).toBe(3);

    await enqueue(db, job(2, T - 10), T);
    await lockExpired('grade:2', 2);
    const idle = spyHandlers();
    expect(await runDueJobs(db, env, T - 2, 2, idle.handlers)).toBe(0); // lock still valid
    expect(await row('grade:2')).toMatchObject({ status: 'running', lastError: null });
  });

  it('marks the stopped run in last_error', async () => {
    await enqueue(db, job(1, T - 10), T);
    await lockExpired('grade:1', 1);
    const { handlers } = spyHandlers(async () => ({ kind: 'wait', runAfter: T + 1 }));
    await runDueJobs(db, env, T, 2, handlers);
    expect(await row('grade:1')).toMatchObject({
      status: 'queued',
      attempts: 1,
      lastError: 'run stopped before it finished',
    });
  });

  it('fails an expired lock at the last attempt, calls onFailed and counts it', async () => {
    await enqueue(db, job(1, T - 10), T);
    await enqueue(db, job(2, T - 5), T);
    await lockExpired('grade:1', LIMITS.jobMaxAttempts);
    const { handlers, run, onFailed } = spyHandlers();
    expect(await runDueJobs(db, env, T, 1, handlers)).toBe(1);
    expect(await row('grade:1')).toMatchObject({
      status: 'failed',
      lockedUntil: null,
      lastError: 'run stopped before it finished',
    });
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onFailed.mock.calls[0]![1].attempt).toBe(LIMITS.jobMaxAttempts + 1);
    expect(run).not.toHaveBeenCalled(); // the failed job used up the limit of 1
    expect(await row('grade:2')).toMatchObject({ status: 'queued' });
  });

  it('finishes a job whose run was stopped in the middle of onFailed (#185)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await enqueue(db, job(1), T);
    await db.update(jobs).set({ attempts: LIMITS.jobMaxAttempts - 1 });
    const { handlers, run, onFailed } = spyHandlers(async () => {
      throw new Error('run broke');
    });
    onFailed.mockImplementationOnce(() => new Promise(() => {})); // stopped: it never comes back
    void runDueJobs(db, env, T, 1, handlers);
    await vi.waitFor(() => expect(onFailed).toHaveBeenCalledOnce());
    expect(await row('grade:1')).toMatchObject({ status: 'running' });

    const later = T + LIMITS.jobLockMs + 1;
    expect(await runDueJobs(db, env, later, 1, handlers)).toBe(1);
    expect(run).toHaveBeenCalledOnce();
    expect(onFailed).toHaveBeenCalledTimes(2);
    expect(await row('grade:1')).toMatchObject({ status: 'failed', lockedUntil: null });
    log.mockRestore();
  });

  it('finishes a job stopped once after its onFailed threw many times', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await enqueue(db, job(1), T);
    await db.update(jobs).set({ attempts: LIMITS.jobMaxAttempts });
    const { handlers, onFailed } = spyHandlers();
    let now = T;
    for (let i = 0; i < 2 * LIMITS.jobMaxAttempts; i++) {
      onFailed.mockRejectedValueOnce(new Error('no database'));
      expect(await runDueJobs(db, env, now, 1, handlers)).toBe(1);
      now += LIMITS.jobRetryDelaysMs.at(-1)!;
    }
    onFailed.mockClear();
    onFailed.mockImplementationOnce(() => new Promise(() => {})); // stopped
    void runDueJobs(db, env, now, 1, handlers);
    await vi.waitFor(() => expect(onFailed).toHaveBeenCalledOnce());
    expect(await runDueJobs(db, env, now + LIMITS.jobLockMs + 1, 1, handlers)).toBe(1);
    expect(onFailed).toHaveBeenCalledTimes(2);
    expect(await row('grade:1')).toMatchObject({ status: 'failed' });
    log.mockRestore();
  });

  it('gives up on a job stopped on every try, and says so', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await enqueue(db, job(1), T);
    await enqueue(db, job(2), T);
    await lockExpired('grade:1', 2 * LIMITS.jobMaxAttempts);
    await lockExpired('grade:2', 2 * LIMITS.jobMaxAttempts - 1);
    const { handlers, onFailed } = spyHandlers();
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(1);
    expect(onFailed.mock.calls.map(([payload]) => payload)).toEqual([{ submissionId: sub(2) }]);
    const { id, ...given } = await row('grade:1');
    expect(given).toMatchObject({
      status: 'failed',
      lockedUntil: null,
      lastError: 'run stopped before it finished',
    });
    expect(log.mock.calls).toEqual([
      [`job ${id} was stopped on every try, so its onFailed never finished`],
    ]);
    log.mockRestore();
  });

  it('counts the jobs it failed toward the limit, and claims only the rest', async () => {
    await enqueue(db, job(1, T - 10), T);
    await lockExpired('grade:1', LIMITS.jobMaxAttempts);
    await enqueue(db, job(2, T - 5), T);
    await enqueue(db, job(3, T - 4), T);
    const { handlers, run } = spyHandlers();
    expect(await runDueJobs(db, env, T, 2, handlers)).toBe(2);
    expect(run.mock.calls.map(([payload]) => payload)).toEqual([{ submissionId: sub(2) }]);
    expect(await row('grade:3')).toMatchObject({ status: 'queued', attempts: 0 });
  });

  it('fails an expired lock once when two runs find it together', async () => {
    await enqueue(db, job(1, T - 10), T);
    await lockExpired('grade:1', LIMITS.jobMaxAttempts);
    const { handlers, onFailed } = spyHandlers();
    const counts = await Promise.all([
      runDueJobs(db, env, T, 1, handlers),
      runDueJobs(db, env, T, 1, handlers),
    ]);
    expect(counts[0] + counts[1]).toBe(1);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  it('locks a running job for LIMITS.jobLockMs, so no other run takes it meanwhile', async () => {
    await enqueue(db, job(1), T);
    const other = spyHandlers();
    const { handlers, run } = spyHandlers(async () => {
      expect(await row('grade:1')).toMatchObject({
        status: 'running',
        lockedUntil: T + LIMITS.jobLockMs,
      });
      expect(await runDueJobs(db, env, T + LIMITS.jobLockMs, 1, other.handlers)).toBe(0);
      return { kind: 'done' };
    });
    expect(await runDueJobs(db, env, T, 1, handlers)).toBe(1);
    expect(await row('grade:1')).toMatchObject({ status: 'done', attempts: 1 });
    expect(run).toHaveBeenCalledOnce();
    expect(other.run).not.toHaveBeenCalled();
  });
});

describe('notify', () => {
  it('stores a notice, alone or in a batch', async () => {
    await notify(db, { examId: 'e1', userId: null, kind: 'exam_closed', payload: {} }, T);
    await db.batch([
      notifyQuery(db, { examId: 'e1', userId: 'u1', kind: 'results_released', payload: {} }, T),
    ]);
    expect(await db.select().from(notices)).toHaveLength(2);
  });

  it('throws on a payload that does not fit its kind', async () => {
    const bad = { examId: 'e1', userId: null, kind: 'task_changed' as const, payload: {} };
    await expect(notify(db, bad as never, T)).rejects.toThrow();
    expect(await db.select().from(notices)).toHaveLength(0);
  });
});

describe('listNotices', () => {
  const professor = { examId: 'e1', userId: 'prof', role: 'professor' as const };
  const student = { examId: 'e1', userId: 's1', role: 'student' as const };

  beforeEach(async () => {
    const send = (examId: string, userId: string | null) =>
      notifyQuery(db, { examId, userId, kind: 'results_released', payload: {} }, T);
    // ids 1 to 5 in this order
    await db.batch([
      send('e1', null), // every student
      send('e1', 'prof'), // the professor
      send('e1', 's1'), // student s1
      send('e1', 's2'), // another student
      send('e2', 's1'), // another exam
    ]);
  });

  const ids = async (viewer: Parameters<typeof listNotices>[1], since?: number) => {
    const { notices: list, latestNoticeId } = await listNotices(db, viewer, since);
    return { ids: list.map((n) => n.id), latestNoticeId };
  };

  it("starts with no notices and the exam's newest id, whoever it is for", async () => {
    const first = (await db.select({ id: notices.id }).from(notices))[0]!.id;
    expect(await ids(student)).toEqual({ ids: [], latestNoticeId: first + 3 });
    expect(await ids(professor)).toEqual({ ids: [], latestNoticeId: first + 3 });
    expect(await ids({ ...student, examId: 'none' })).toEqual({ ids: [], latestNoticeId: 0 });
  });

  it('shows a student their own and the all-student notices after since', async () => {
    const first = (await db.select({ id: notices.id }).from(notices))[0]!.id;
    expect(await ids(student, 0)).toEqual({ ids: [first, first + 2], latestNoticeId: first + 3 });
    expect(await ids(student, first)).toEqual({ ids: [first + 2], latestNoticeId: first + 3 });
    expect(await ids(professor, 0)).toEqual({ ids: [first + 1], latestNoticeId: first + 3 });
  });

  it('returns at most 50, oldest first, with the full shape', async () => {
    await db.batch(
      Array.from({ length: 60 }, () =>
        notifyQuery(db, { examId: 'e1', userId: null, kind: 'exam_closed', payload: {} }, T),
      ) as [ReturnType<typeof notifyQuery>],
    );
    const { notices: list, latestNoticeId } = await listNotices(db, student, 0);
    expect(list).toHaveLength(50);
    expect(list.map((n) => n.id)).toEqual([...list.map((n) => n.id)].sort((a, b) => a - b));
    expect(latestNoticeId).toBeGreaterThan(list.at(-1)!.id);
    expect(list[0]).toEqual({
      id: list[0]!.id,
      kind: 'results_released',
      payload: {},
      createdAt: '2026-12-01T10:00:00.000Z',
    });
  });
});
