import type { ExamContent, TestCase } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { expectNoHiddenData } from './hiddenData';
import { buildStudentView } from './studentView';

const TASK = '00000000-0000-4000-8000-000000000201';
const OTHER_TASK = '00000000-0000-4000-8000-000000000202';

function test(
  id: string,
  visibility: TestCase['visibility'],
  input: string,
  expectedOutput: string,
) {
  return { id: `00000000-0000-4000-8000-000000000${id}`, visibility, input, expectedOutput };
}

function task(id: string, tests: TestCase[]): ExamContent['tasks'][number] {
  return {
    id,
    title: 'Sum of digits',
    instructions: 'Read an integer n from standard input and print the sum of its digits.',
    tips: '',
    starterCode: 'n = int(input())\n',
    timeLimitMs: 2000,
    criteria: [
      {
        id: '00000000-0000-4000-8000-000000000301',
        name: 'Runs',
        description: '',
        maxPoints: 3,
        kind: 'runs',
      },
    ],
    tests,
  };
}

// The demo tasks "Sum of digits" and "Count vowels" (docs/demo-data.md): short numeric outputs,
// and a hidden expected output of one task ("0") equal to a public one of the other.
const exam: ExamContent = {
  schemaVersion: 1,
  tasks: [
    task(TASK, [
      test('401', 'public', '123\n', '6\n'),
      test('402', 'public', '0\n', '0\n'),
      test('403', 'hidden', '9999\n', '36\n'),
      test('404', 'hidden', '-45\n', '9\n'),
      test('405', 'hidden', '100000\n', '1\n'),
    ]),
    task(OTHER_TASK, [
      test('411', 'public', 'Hello World\n', '3\n'),
      test('412', 'hidden', 'AEIOU xyz\n', '5\n'),
      test('413', 'hidden', 'Programiranje\n', '5\n'),
      test('414', 'hidden', '\n', '0\n'),
    ]),
  ],
};

describe('expectNoHiddenData', () => {
  it('passes the student view, with its public inputs and expected outputs', () => {
    expect(() => expectNoHiddenData(buildStudentView(exam), exam)).not.toThrow();
  });

  it('passes IDs, hashes, times and numbers that contain hidden text by chance', () => {
    const receipt = {
      submissionId: '99999999-9999-4999-8999-100000000001',
      taskId: TASK,
      version: 1,
      sha256: '9'.repeat(63) + '1',
      arrivedAt: '2026-12-01T09:36:09.100Z',
      late: false,
      total: 36,
    };
    expect(() => expectNoHiddenData({ receipts: [receipt] }, exam)).not.toThrow();
    expect(() =>
      expectNoHiddenData({ note: 'Task 12, version 10.5, 10,5 points' }, exam),
    ).not.toThrow();
    // a time without a fraction of a second is a time too
    expect(() => expectNoHiddenData({ at: '2026-12-01T09:36:09Z' }, exam)).not.toThrow();
  });

  const HASH = 'a'.repeat(64);
  const UUID = '99999999-9999-4999-8999-100000000001';
  it.each([
    ['before another number', 'It prints 36 5 times'],
    ['before an ID', `36 ${UUID}`],
    ['after an ID', `${UUID} 36`],
    ['before a SHA-256', `36 ${HASH}`],
    ['after a SHA-256', `${HASH} 36`],
    ['before a time', '36 2026-12-01T09:00:00Z'],
    ['after a time', '2026-12-01T09:00:00Z 36'],
  ])('fails on a hidden output %s', (_name, text) => {
    expect(() => expectNoHiddenData({ text }, exam)).toThrow('000000000403');
  });

  it.each([
    [
      'a hidden input',
      { input: '9999\n' },
      'input of hidden test 00000000-0000-4000-8000-000000000403',
    ],
    [
      'a hidden expected output',
      { stdout: '36' },
      'expectedOutput of hidden test 00000000-0000-4000-8000-000000000403',
    ],
    [
      'a negative hidden input',
      { stderr: 'ValueError: -45' },
      'input of hidden test 00000000-0000-4000-8000-000000000404',
    ],
    ['a one-digit hidden output inside text', { reason: 'It prints 9 for -45' }, '000000000404'],
    ['a hidden output at the end of a sentence', { reason: 'It printed 9.' }, '000000000404'],
    ['a hidden input with other line endings', { text: 'AEIOU xyz  \r\n' }, '000000000412'],
    [
      'a hidden input inside a longer text',
      { text: 'echo "Programiranje" | python' },
      '000000000413',
    ],
  ])('fails on %s', (_name, json, message) => {
    expect(() => expectNoHiddenData(json, exam)).toThrow(message);
  });

  it('looks everywhere: nested arrays and objects, object keys and raw text', () => {
    expect(() => expectNoHiddenData({ a: [{ b: [null, 2, ['100000']] }] }, exam)).toThrow(
      'at $.a[0].b[2][0]',
    );
    expect(() => expectNoHiddenData({ tests: { '9999': true } }, exam)).toThrow('key "9999"');
    expect(() => expectNoHiddenData('{"stdout":"36\\n"}', exam)).toThrow('appears at $');
  });

  describe('raw response text', () => {
    // A hidden test with two lines and a character JSON may escape, as response.text() gives them.
    const exam2: ExamContent = {
      schemaVersion: 1,
      tasks: [
        task(TASK, [
          test('401', 'public', '123\n', '6\n'),
          test('402', 'hidden', '3\nčas\n', 'Programiranje 42\nkonec\n'),
        ]),
      ],
    };

    it('finds hidden text with more than one line', () => {
      const raw = JSON.stringify({ stdout: 'Programiranje 42\nkonec\n' });
      expect(raw).toContain('\\n');
      expect(() => expectNoHiddenData(raw, exam2)).toThrow(
        'expectedOutput of hidden test 00000000-0000-4000-8000-000000000402 in task 00000000-0000-4000-8000-000000000201 appears at $.stdout',
      );
    });

    it('finds hidden text with an escaped character', () => {
      const raw = '{"stdin":"3\\n\\u010das\\n"}';
      expect(() => expectNoHiddenData(raw, exam2)).toThrow('input of hidden test');
    });

    it('passes a clean receipt whose time contains a hidden output', () => {
      const raw = JSON.stringify({
        receipts: [
          {
            submissionId: '99999999-9999-4999-8999-100000000001',
            taskId: TASK,
            version: 1,
            sha256: 'a'.repeat(64),
            arrivedAt: '2026-12-01T09:36:00.000Z',
            late: false,
          },
        ],
      });
      expect(() => expectNoHiddenData(raw, exam)).not.toThrow();
    });

    it('checks a JSON string as the string it encodes', () => {
      expect(() => expectNoHiddenData('"got 36"', exam)).toThrow('appears at $');
      expect(() => expectNoHiddenData('"2026-12-01T09:36:00.000Z"', exam)).not.toThrow();
    });

    it('checks text that is not JSON, or only a number or a literal, as it is', () => {
      expect(() => expectNoHiddenData('It prints 36', exam)).toThrow('000000000403');
      expect(() => expectNoHiddenData('36', exam)).toThrow('000000000403');
      expect(() => expectNoHiddenData('null', exam)).not.toThrow();
      expect(() => expectNoHiddenData('{"stdout":"36"', exam)).toThrow('000000000403');
    });
  });

  it('allows a public value, even when it contains a hidden one', () => {
    const exam2: ExamContent = {
      schemaVersion: 1,
      tasks: [
        task(TASK, [test('401', 'public', '-45\n', '9 9\n'), test('402', 'hidden', '45\n', '9\n')]),
      ],
    };
    expect(() =>
      expectNoHiddenData({ input: '-45\n', expectedOutput: '9 9' }, exam2),
    ).not.toThrow();
    expect(() => expectNoHiddenData({ stdout: '45' }, exam2)).toThrow('000000000402');
  });

  it('allows a hidden value that equals a public one or is empty', () => {
    // "0" is Count vowels' hidden expected output and Sum of digits' public one; "\n" is empty.
    expect(() => expectNoHiddenData({ stdout: '0\n', input: '\n' }, exam)).not.toThrow();
  });

  describe('an unusual hidden output', () => {
    const withHidden = (expectedOutput: string): ExamContent => ({
      schemaVersion: 1,
      tasks: [task(TASK, [test('402', 'hidden', '', expectedOutput)])],
    });

    it('is found without its indentation', () => {
      expect(() => expectNoHiddenData({ text: 'got 42' }, withHidden('  42\n'))).toThrow('SEC-1');
    });

    it('with several words is found only when its last word is whole', () => {
      const exam2 = withHidden('x 42\n');
      expect(() => expectNoHiddenData({ text: 'got x 42' }, exam2)).toThrow('SEC-1');
      expect(() => expectNoHiddenData({ text: 'got x 421' }, exam2)).not.toThrow();
    });

    it('null is found in a response that is only null', () => {
      expect(() => expectNoHiddenData('null', withHidden('null\n'))).toThrow('SEC-1');
    });

    it('that is a SHA-256 is not looked for in one, as every receipt has its own', () => {
      expect(() => expectNoHiddenData({ sha256: HASH }, withHidden(HASH))).not.toThrow();
    });
  });

  it('fails on the professor content itself', () => {
    expect(() => expectNoHiddenData(exam, exam)).toThrow('SEC-1');
  });
});
