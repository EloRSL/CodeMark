import { spawnSync } from 'node:child_process';
import type { Language, RunResult } from '@codemark/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import cases from '../../../packages/core/src/languages.cases.json' with { type: 'json' };
import { commandFor, workingLanguages } from './languages';

afterEach(() => vi.restoreAllMocks());

const result = (stdout: string, exitCode = 0): RunResult[] => [
  { stdout, stderr: '', exitCode, timedOut: false, durationMs: 1 },
];

describe('commandFor', () => {
  it('runs Python as it is, and passes other code next to our program, never inside it', () => {
    expect(commandFor.python('print(1)')).toEqual({ program: 'print(1)', args: [] });
    for (const language of ['sql', 'javascript'] as const) {
      const command = commandFor[language]('STUDENT CODE');
      expect(command.args).toEqual(['STUDENT CODE']);
      expect(command.program).not.toContain('STUDENT CODE');
    }
  });
});

describe('workingLanguages', () => {
  it('names every language whose program prints what it should', async () => {
    const run = vi.fn().mockResolvedValue(result('1\n'));
    expect(await workingLanguages({ run })).toEqual(['python', 'sql', 'javascript']);
    expect(run.mock.calls.map(([code, , , language]) => [language, code])).toEqual([
      ['python', 'print(1)'],
      ['sql', 'SELECT 1'],
      ['javascript', 'console.log(1)'],
    ]);
  });

  it('tries again before it gives a language up: the first container can be slow', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = vi.fn().mockResolvedValue(result('1\n'));
    run.mockRejectedValueOnce(new Error('slow')).mockResolvedValueOnce(result('', 1));
    expect(await workingLanguages({ run })).toEqual(['sql', 'javascript']);
    run.mockRejectedValueOnce(new Error('slow'));
    expect(await workingLanguages({ run })).toEqual(['python', 'sql', 'javascript']);
  });

  it('leaves out a language that fails, prints something else or throws, and says so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const only = (bad: Record<string, () => RunResult[]>) => ({
      run: async (_code: string, _inputs: string[], _ms: number, language?: Language) =>
        bad[language!]?.() ?? result('1\n'),
    });
    expect(await workingLanguages(only({ javascript: () => result('1\n', 1) }))).toEqual([
      'python',
      'sql',
    ]);
    expect(await workingLanguages(only({ sql: () => result('2\n') }))).toEqual([
      'python',
      'javascript',
    ]);
    const broken = () => {
      throw new Error('no container');
    };
    expect(await workingLanguages(only({ python: broken }))).toEqual(['sql', 'javascript']);
    expect(error).toHaveBeenCalledTimes(6); // each was tried twice
  });
});

// CI sets it (ci.yml). The container runs the same cases in runner.integration.test.ts.
const python = process.env.SANDBOX_TEST_PYTHON;

describe.skipIf(!python)('the shared language cases with plain Python and Node', () => {
  it.each(cases)('runs $language: $name', ({ language, code, input, exitCode, stdout, stderr }) => {
    const { program, args } = commandFor[language as Language](code);
    const ran = spawnSync(python!, ['-I', '-B', '-c', program, ...args], {
      input,
      encoding: 'utf8',
      timeout: 5000,
    });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([exitCode, stdout, stderr]);
  });
});
