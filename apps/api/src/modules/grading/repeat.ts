import type { JobHandlerDef } from '../platform';

// gradeRepeatJob (internal-interfaces.md section 3, grading; S46).
// shortcut: nothing queues grade.repeat yet; the job replaces this error in its own pull request
// once #159 has moved the request and the ai_requests row into shared functions.
export const gradeRepeatJob: JobHandlerDef<'grade.repeat'> = {
  async run() {
    throw new Error('grade.repeat is not built yet (S46)');
  },
};
