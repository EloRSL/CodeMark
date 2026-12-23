import type { ExamState } from '@codemark/contracts';

/** Closed for students: the exam has ended, whether or not its results are released. */
export function isClosed(state: ExamState | undefined): boolean {
  return state === 'closed' || state === 'released';
}
