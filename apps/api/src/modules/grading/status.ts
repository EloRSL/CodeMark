import { LIMITS, type AiStatus } from '@codemark/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { jobs, submissions } from '../../db/schema';
import { budgetResumesAt, DAY_MS, neuronsToday } from './budget';
import { aiRequests } from './schema';

const MINUTE_MS = 60_000;

/** SQL: 1 for a job that used up its attempts and is queued or running only to try its onFailed again. */
const spent = sql`((${jobs.status} = 'queued' and ${jobs.attempts} >= ${LIMITS.jobMaxAttempts}) or (${jobs.status} = 'running' and ${jobs.attempts} > ${LIMITS.jobMaxAttempts}))`;

/** api.md #27 rule 2. `average` is null while no grading has succeeded. */
export function estimatedFinish(input: {
  now: number;
  jobsQueued: number;
  neuronsUsedToday: number;
  average: number | null;
}): number | null {
  const { now, jobsQueued, neuronsUsedToday } = input;
  if (jobsQueued === 0 || input.average === null) return null;
  const average = Math.max(1, input.average);
  const budget = LIMITS.aiDailyGradingBudget;
  const perMinute = LIMITS.jobsPerCronRun * LIMITS.cronRunsPerMinute;
  const cronMs = (count: number) => Math.ceil(count / perMinute) * MINUTE_MS;

  const today = Math.floor(Math.max(0, budget - neuronsUsedToday) / average);
  if (jobsQueued <= today) return now + cronMs(jobsQueued);
  const rest = jobsQueued - today;
  const perDay = Math.max(1, Math.floor(budget / average));
  const days = Math.ceil(rest / perDay);
  return budgetResumesAt(now) + (days - 1) * DAY_MS + cronMs(rest - (days - 1) * perDay);
}

export async function aiStatus(db: Db, examId: string, now: number): Promise<AiStatus> {
  // from the exam's submissions to their jobs by dedupe key, so no other exam's job is read
  const counts = db
    .select({
      queued: sql<number>`coalesce(sum(${jobs.status} in ('queued', 'running') and not ${spent}), 0)`,
      failed: sql<number>`coalesce(sum(${jobs.status} = 'failed' or ${spent}), 0)`,
    })
    .from(submissions)
    .innerJoin(jobs, eq(jobs.dedupeKey, sql`'grade:' || ${submissions.id}`))
    .where(eq(submissions.examId, examId));
  const recent = db
    .select({ neurons: aiRequests.neurons })
    .from(aiRequests)
    .where(and(eq(aiRequests.kind, 'grade'), eq(aiRequests.status, 'ok')))
    .orderBy(desc(aiRequests.createdAt))
    .limit(20);
  const [[jobCounts], [today], last] = await db.batch([counts, neuronsToday(db, now), recent]);

  const finish = estimatedFinish({
    now,
    jobsQueued: jobCounts!.queued,
    neuronsUsedToday: today!.neurons,
    average: last.length ? last.reduce((sum, r) => sum + r.neurons, 0) / last.length : null,
  });
  return {
    jobsQueued: jobCounts!.queued,
    jobsFailed: jobCounts!.failed,
    neuronsUsedToday: today!.neurons,
    dailyBudget: LIMITS.aiDailyGradingBudget,
    estimatedFinish: finish === null ? null : new Date(finish).toISOString(),
  };
}
