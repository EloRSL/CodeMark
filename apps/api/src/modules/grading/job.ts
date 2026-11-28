import type { JobHandlerDef } from '../platform';

// shortcut: grades nothing and re-queues each job an hour later (a wait spends no attempt), until grading task 4 (M2)
export const gradeSubmissionJob: JobHandlerDef<'grade.submission'> = {
  run: async (_payload, ctx) => ({ kind: 'wait', runAfter: ctx.now + 3_600_000 }),
};
