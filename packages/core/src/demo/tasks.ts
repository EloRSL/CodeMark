import type { Task } from '@codemark/contracts';

export const DEMO_TASKS = {
  sumOfDigits: {
    id: '00000000-0000-4000-8000-000000000201',
    title: 'Sum of digits',
    instructions:
      'Read an integer n from standard input and print the sum of its digits. For a negative number, use its absolute value.',
    tips: '`abs()` and `str()` can help.',
    starterCode: 'n = int(input())\n',
    timeLimitMs: 2000,
    criteria: [
      {
        id: '00000000-0000-4000-8000-000000000301',
        name: 'Reads the input correctly',
        description: '',
        kind: 'ai',
        maxPoints: 1,
      },
      {
        id: '00000000-0000-4000-8000-000000000302',
        name: 'Uses a loop over the digits',
        description: '',
        kind: 'ai',
        maxPoints: 2,
      },
      {
        id: '00000000-0000-4000-8000-000000000303',
        name: 'Handles negative numbers',
        description: '',
        kind: 'ai',
        maxPoints: 1,
      },
      {
        id: '00000000-0000-4000-8000-000000000304',
        name: 'Runs',
        description: '',
        kind: 'runs',
        maxPoints: 3,
      },
    ],
    tests: [
      {
        id: '00000000-0000-4000-8000-000000000401',
        visibility: 'public',
        input: '123\n',
        expectedOutput: '6\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000402',
        visibility: 'public',
        input: '0\n',
        expectedOutput: '0\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000403',
        visibility: 'hidden',
        input: '9999\n',
        expectedOutput: '36\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000404',
        visibility: 'hidden',
        input: '-45\n',
        expectedOutput: '9\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000405',
        visibility: 'hidden',
        input: '100000\n',
        expectedOutput: '1\n',
      },
    ],
  },

  countVowels: {
    id: '00000000-0000-4000-8000-000000000202',
    title: 'Count vowels',
    instructions:
      'Read one line and print how many vowels (a, e, i, o, u, upper or lower case) it contains.',
    tips: '',
    starterCode: '',
    timeLimitMs: 2000,
    criteria: [
      {
        id: '00000000-0000-4000-8000-000000000311',
        name: 'Reads the line',
        description: '',
        kind: 'ai',
        maxPoints: 1,
      },
      {
        id: '00000000-0000-4000-8000-000000000312',
        name: 'Counts vowels correctly',
        description: '',
        kind: 'ai',
        maxPoints: 2,
      },
      {
        id: '00000000-0000-4000-8000-000000000313',
        name: 'Runs',
        description: '',
        kind: 'runs',
        maxPoints: 2,
      },
    ],
    tests: [
      {
        id: '00000000-0000-4000-8000-000000000411',
        visibility: 'public',
        input: 'Hello World\n',
        expectedOutput: '3\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000412',
        visibility: 'hidden',
        input: 'AEIOU xyz\n',
        expectedOutput: '5\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000413',
        visibility: 'hidden',
        input: 'Programiranje\n',
        expectedOutput: '5\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000414',
        visibility: 'hidden',
        input: '\n',
        expectedOutput: '0\n',
      },
    ],
  },

  hello: {
    id: '00000000-0000-4000-8000-000000000203',
    title: 'Hello',
    instructions: 'Read a name and print `Hello, <name>!`.',
    tips: '',
    starterCode: '',
    timeLimitMs: 2000,
    criteria: [
      {
        id: '00000000-0000-4000-8000-000000000321',
        name: 'Prints the greeting',
        description: '',
        kind: 'ai',
        maxPoints: 1,
      },
      {
        id: '00000000-0000-4000-8000-000000000322',
        name: 'Runs',
        description: '',
        kind: 'runs',
        maxPoints: 1,
      },
    ],
    tests: [
      {
        id: '00000000-0000-4000-8000-000000000421',
        visibility: 'public',
        input: 'Ana\n',
        expectedOutput: 'Hello, Ana!\n',
      },
      {
        id: '00000000-0000-4000-8000-000000000422',
        visibility: 'hidden',
        input: 'Bor\n',
        expectedOutput: 'Hello, Bor!\n',
      },
    ],
  },
} satisfies Record<string, Task>;
