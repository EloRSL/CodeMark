import { gte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { aiRequests } from './schema';

// Neurons count per UTC day (ADR6-5). The job, ai-status and trial grading share this.

export const DAY_MS = 86_400_000;

export const startOfDay = (now: number) => Math.floor(now / DAY_MS) * DAY_MS;

/** 00:05 UTC tomorrow, when a job that waits for the budget runs again. */
export const budgetResumesAt = (now: number) => startOfDay(now) + DAY_MS + 5 * 60_000;

/** SQL over ai_requests rows: their Neurons together, 0 for none. */
export const neuronSum = sql<number>`coalesce(sum(${aiRequests.neurons}), 0)`;

/** The Neurons used today, for all exams together, and those of trial grading and AI drafts. */
export const neuronsToday = (db: Db, now: number) =>
  db
    .select({
      neurons: neuronSum,
      trialDraftNeurons: sql<number>`coalesce(sum(case when ${aiRequests.kind} <> ${'grade'} then ${aiRequests.neurons} end), 0)`,
    })
    .from(aiRequests)
    .where(gte(aiRequests.createdAt, startOfDay(now)));
