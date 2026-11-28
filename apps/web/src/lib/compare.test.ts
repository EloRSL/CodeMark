// @vitest-environment jsdom
import { outputsMatch } from '@codemark/core';
import { describe, expect, it } from 'vitest';
import cases from '../../../../packages/core/src/compare.cases.json';

// ADR4-4: the shared cases run in the browser test setup too.
describe('outputsMatch in the browser setup', () => {
  it.each(cases)('$name', ({ expected, actual, match }) => {
    expect(outputsMatch(expected, actual)).toBe(match);
  });
});
