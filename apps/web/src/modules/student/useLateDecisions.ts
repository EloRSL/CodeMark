import { LIMITS, type LateDecision } from '@codemark/contracts';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * The professor's decisions on the student's late work, by submission id. A receipt doesn't carry
 * the decision, so this reads the student's notices from the first one, which also works after a
 * reload. A submission that isn't in the answer is still waiting.
 */
export function useLateDecisions(examId: string, userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['late-decisions', examId, userId],
    enabled,
    queryFn: async () => {
      const decisions: Record<string, LateDecision> = {};
      let since = 0;

      while (true) {
        const { notices } = await api('exams.status', { params: { examId }, query: { since } });
        for (const notice of notices) {
          if (notice.kind === 'late_decision') {
            decisions[notice.payload.submissionId] = notice.payload.decision;
          }
        }
        const last = notices.at(-1);
        if (!last || notices.length < LIMITS.noticesPerPoll) return decisions;
        since = last.id;
      }
    },
  });
}
