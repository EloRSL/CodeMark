// The submissions module's public functions (docs/internal-interfaces.md section 3).
export {
  getCheckResult,
  getCountedSubmissions,
  getSubmission,
  isCounted,
  submissionExamId,
} from './queries';
export type { CountedSubmission, SubmissionRecord } from './queries';
export { queueClosedExam, sandboxQueueQuery } from './sandbox';
