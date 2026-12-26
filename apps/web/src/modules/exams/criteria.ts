import type { Criterion } from '@codemark/contracts';

/** A task's points. An empty points field in the editor counts as 0. */
export function pointsOf({ criteria }: { criteria: readonly Pick<Criterion, 'maxPoints'>[] }) {
  return criteria.reduce((sum, criterion) => sum + (criterion.maxPoints || 0), 0);
}

/** `name` is `exams.defaultCriterionName` in the professor's language. */
export function newCriterion(name: string): Criterion {
  return {
    id: crypto.randomUUID(),
    name,
    description: '',
    maxPoints: 1,
    kind: 'ai',
  };
}
