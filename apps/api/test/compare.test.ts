import { outputsMatch } from '@codemark/core';
import { describe, expect, it } from 'vitest';
import cases from '../../../packages/core/src/compare.cases.json';

// ADR4-4: the shared cases run in the Workers runtime too, where the Worker compares hidden-test outputs.
describe('outputsMatch in the Workers runtime', () => {
  it.each(cases)('$name', ({ expected, actual, match }) => {
    expect(outputsMatch(expected, actual)).toBe(match);
  });
});
