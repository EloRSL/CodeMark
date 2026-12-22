import type { Criterion } from '@codemark/contracts';

/** A task's points. An empty points field in the editor counts as 0. */
export function pointsOf({ criteria }: { criteria: readonly Pick<Criterion, 'maxPoints'>[] }) {
  return criteria.reduce((sum, criterion) => sum + (criterion.maxPoints || 0), 0);
}

export function newCriterion(): Criterion {
  return {
    id: crypto.randomUUID(),
    name: 'Correctness',
    description: '',
    maxPoints: 1,
    kind: 'ai',
  };
}
