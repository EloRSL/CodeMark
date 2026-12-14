import { describe, expect, it } from 'vitest';
import { DEMO_TASKS } from './tasks';

describe('demo tasks', () => {
  it('defines the documented Sum of digits task', () => {
    const task = DEMO_TASKS.sumOfDigits;

    expect(task).toMatchObject({
      id: '00000000-0000-4000-8000-000000000201',
      title: 'Sum of digits',
      instructions:
        'Read an integer n from standard input and print the sum of its digits. For a negative number, use its absolute value.',
      tips: '`abs()` and `str()` can help.',
      starterCode: 'n = int(input())\n',
      timeLimitMs: 2000,
    });

    expect(task.criteria.map((c) => [c.id, c.name, c.description, c.kind, c.maxPoints])).toEqual([
      ['00000000-0000-4000-8000-000000000301', 'Reads the input correctly', '', 'ai', 1],
      ['00000000-0000-4000-8000-000000000302', 'Uses a loop over the digits', '', 'ai', 2],
      ['00000000-0000-4000-8000-000000000303', 'Handles negative numbers', '', 'ai', 1],
      ['00000000-0000-4000-8000-000000000304', 'Runs', '', 'runs', 3],
    ]);

    expect(task.tests.map((t) => [t.id, t.visibility, t.input, t.expectedOutput])).toEqual([
      ['00000000-0000-4000-8000-000000000401', 'public', '123\n', '6\n'],
      ['00000000-0000-4000-8000-000000000402', 'public', '0\n', '0\n'],
      ['00000000-0000-4000-8000-000000000403', 'hidden', '9999\n', '36\n'],
      ['00000000-0000-4000-8000-000000000404', 'hidden', '-45\n', '9\n'],
      ['00000000-0000-4000-8000-000000000405', 'hidden', '100000\n', '1\n'],
    ]);
  });

  it('defines the documented Count vowels task', () => {
    const task = DEMO_TASKS.countVowels;

    expect(task).toMatchObject({
      id: '00000000-0000-4000-8000-000000000202',
      title: 'Count vowels',
      instructions:
        'Read one line and print how many vowels (a, e, i, o, u, upper or lower case) it contains.',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
    });

    expect(task.criteria.map((c) => [c.id, c.name, c.description, c.kind, c.maxPoints])).toEqual([
      ['00000000-0000-4000-8000-000000000311', 'Reads the line', '', 'ai', 1],
      ['00000000-0000-4000-8000-000000000312', 'Counts vowels correctly', '', 'ai', 2],
      ['00000000-0000-4000-8000-000000000313', 'Runs', '', 'runs', 2],
    ]);

    expect(task.tests.map((t) => [t.id, t.visibility, t.input, t.expectedOutput])).toEqual([
      ['00000000-0000-4000-8000-000000000411', 'public', 'Hello World\n', '3\n'],
      ['00000000-0000-4000-8000-000000000412', 'hidden', 'AEIOU xyz\n', '5\n'],
      ['00000000-0000-4000-8000-000000000413', 'hidden', 'Programiranje\n', '5\n'],
      ['00000000-0000-4000-8000-000000000414', 'hidden', '\n', '0\n'],
    ]);
  });

  it('defines the documented Hello task', () => {
    const task = DEMO_TASKS.hello;

    expect(task).toMatchObject({
      id: '00000000-0000-4000-8000-000000000203',
      title: 'Hello',
      instructions: 'Read a name and print `Hello, <name>!`.',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
    });

    expect(task.criteria.map((c) => [c.id, c.name, c.description, c.kind, c.maxPoints])).toEqual([
      ['00000000-0000-4000-8000-000000000321', 'Prints the greeting', '', 'ai', 1],
      ['00000000-0000-4000-8000-000000000322', 'Runs', '', 'runs', 1],
    ]);

    expect(task.tests.map((t) => [t.id, t.visibility, t.input, t.expectedOutput])).toEqual([
      ['00000000-0000-4000-8000-000000000421', 'public', 'Ana\n', 'Hello, Ana!\n'],
      ['00000000-0000-4000-8000-000000000422', 'hidden', 'Bor\n', 'Hello, Bor!\n'],
    ]);
  });
});
