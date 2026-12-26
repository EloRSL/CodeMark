import { describe, expect, it } from 'vitest';
import { newCriterion, pointsOf } from './criteria';

describe('pointsOf', () => {
  it("adds the criteria's points and counts an empty field as 0", () => {
    expect(pointsOf({ criteria: [{ maxPoints: 3 }, { maxPoints: NaN }, { maxPoints: 4 }] })).toBe(
      7,
    );
  });
});

describe('newCriterion', () => {
  it('gives every new criterion its own id and one point', () => {
    const [first, second] = [newCriterion('Pravilnost'), newCriterion('Pravilnost')];
    expect(first.id).not.toBe(second.id);
    expect(first).toEqual({
      id: first.id,
      name: 'Pravilnost',
      description: '',
      maxPoints: 1,
      kind: 'ai',
    });
  });
});
