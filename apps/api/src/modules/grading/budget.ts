import { sql } from 'drizzle-orm';
import { aiRequests } from './schema';

// Neurons count per UTC day (ADR6-5). The job and ai-status share this.

export const DAY_MS = 86_400_000;

export const startOfDay = (now: number) => Math.floor(now / DAY_MS) * DAY_MS;

/** 00:05 UTC tomorrow, when a job that waits for the budget runs again. */
export const budgetResumesAt = (now: number) => startOfDay(now) + DAY_MS + 5 * 60_000;

/** SQL over ai_requests rows: their Neurons together, 0 for none. */
export const neuronSum = sql<number>`coalesce(sum(${aiRequests.neurons}), 0)`;
