import { describe, expect, it } from 'vitest';
import { isClosed } from './examState';

describe('isClosed', () => {
  it.each([
    ['draft', false],
    ['scheduled', false],
    ['open', false],
    ['closed', true],
    ['released', true],
    [undefined, false],
  ] as const)('%s: %s', (state, closed) => {
    expect(isClosed(state)).toBe(closed);
  });
});
