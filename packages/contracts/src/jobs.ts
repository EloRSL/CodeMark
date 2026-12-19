import { z } from 'zod';
import { LIMITS } from './limits';

export const JobType = z.enum(['grade.submission', 'grade.repeat']);
export type JobType = z.infer<typeof JobType>;

export const JobPayloads = {
  'grade.submission': z.object({ submissionId: z.uuid() }).strict(),
  // S46: the AI grades the submission again; round 1 is grade.submission
  'grade.repeat': z
    .object({ submissionId: z.uuid(), round: z.int().min(2).max(LIMITS.gradingRounds) })
    .strict(),
};
export type JobPayload<T extends JobType> = z.infer<(typeof JobPayloads)[T]>;

export const JobStatus = z.enum(['queued', 'running', 'done', 'failed']);
export type JobStatus = z.infer<typeof JobStatus>;
