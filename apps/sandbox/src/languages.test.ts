import { spawnSync } from 'node:child_process';
import { Language, LIMITS, type RunResult } from '@codemark/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import cases from '../../../packages/core/src/languages.cases.json' with { type: 'json' };
import { READY_MARKER, START_SIGNAL } from './bootstrap';
import { commandFor, workingLanguages } from './languages';
import { ContainerCleanupError } from './lifecycle';

afterEach(() => vi.restoreAllMocks());

const result = (stdout: string, exitCode = 0): RunResult[] => [
  { stdout, stderr: '', exitCode, timedOut: false, durationMs: 1 },
];

describe('commandFor', () => {
  it("never puts the student's code inside our program", () => {
    for (const language of Language.options) {
      expect(commandFor[language]('STUDENT CODE').join(' ')).not.toContain('STUDENT CODE');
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
    expect(await workingLanguages(only({ sql: broken }))).toEqual(['python', 'javascript']);
    const [late] = result('', -1);
    const slow = () => [{ ...late!, timedOut: true }];
    expect(await workingLanguages(only({ sql: slow }))).toEqual(['python', 'javascript']);
    expect(error).toHaveBeenCalledTimes(8); // each was tried twice
    expect(error.mock.calls[0]).toEqual([
      'Sandbox does not run javascript: exit code 1, output "1\\n", error output ""',
    ]);
    expect(error.mock.calls[4]).toEqual(['Sandbox does not run sql: no container']);
    expect(error.mock.calls[6]).toEqual(['Sandbox does not run sql: timed out']);
  });

  it('fails without Python: then something is wrong with the image', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = vi.fn().mockResolvedValue(result('', 1));
    await expect(workingLanguages({ run })).rejects.toThrow('The image does not run Python');
  });

  it('stops when a container may still be running', async () => {
    const error = new ContainerCleanupError('Container cleanup failed');
    const run = vi.fn().mockRejectedValue(error);

    await expect(workingLanguages({ run })).rejects.toBe(error);
    expect(run).toHaveBeenCalledOnce();
  });
});

// CI sets it (ci.yml). The container runs the same cases in runner.integration.test.ts.
const python = process.env.SANDBOX_TEST_PYTHON;

/** Starts the container's command on this computer; without a start signal nothing runs. */
function start(language: Language, code: string, stdin: string) {
  const [name, ...args] = commandFor[language](code);
  const options = { input: stdin, encoding: 'utf8', timeout: 5000 } as const;
  return spawnSync(name === 'python' ? python! : name!, args, options);
}

function run(language: Language, code: string, input: string) {
  const { status, stdout, stderr } = start(language, code, START_SIGNAL + input);
  expect(stdout.startsWith(READY_MARKER)).toBe(true);
  return { exitCode: status, stdout: stdout.slice(READY_MARKER.length), stderr };
}

describe('JavaScript with plain Node', () => {
  it.each(cases.filter((c) => c.language === 'javascript'))('$name', (c) => {
    const { exitCode, stdout, stderr } = c;
    expect(run('javascript', c.code, c.input)).toEqual({ exitCode, stdout, stderr });
  });

  it('never lets a program that breaks JavaScript itself end as if it finished', () => {
    const result = run('javascript', 'Promise.prototype.then = undefined;', '');
    expect(result.exitCode).toBe(1);
  });

  it.each(['signal', 'handle', 'objectMode'])('prints although every object has %s', (name) => {
    const result = run('javascript', `Object.prototype.${name} = 1; console.log(1);`, '');
    expect(result).toEqual({ exitCode: 0, stdout: '1\n', stderr: '' });
  });

  it.each(['', '\x02'])('runs nothing without the start signal %j', (stdin) => {
    const { status, stdout, stderr } = start('javascript', 'console.log("ran")', stdin);
    expect([status, stdout]).toEqual([1, READY_MARKER]);
    expect(stderr).toContain('Missing sandbox start signal');
  });

  it('keeps letters outside ASCII in the code', () => {
    expect(run('javascript', 'console.log("čšž")', '').stdout).toBe('čšž\n');
  });

  // the command line of Windows is shorter
  it.skipIf(process.platform === 'win32')('runs the longest code there can be', () => {
    const code = `console.log(1);//${'"'.repeat(LIMITS.codeBytes - 17)}`;
    expect(run('javascript', code, '')).toEqual({ exitCode: 0, stdout: '1\n', stderr: '' });
  });
});

describe.skipIf(!python)('Python and SQL with plain Python', () => {
  it.each(cases.filter((c) => c.language === 'sql'))('SQL: $name', (c) => {
    const { exitCode, stdout, stderr } = c;
    expect(run('sql', c.code, c.input)).toEqual({ exitCode, stdout, stderr });
  });

  it('runs the longest Python code there can be', () => {
    const code = `print("č")#${'"'.repeat(LIMITS.codeBytes - 12)}`;
    expect(run('python', code, '')).toEqual({ exitCode: 0, stdout: 'č\n', stderr: '' });
  });

  it.each(['', '\x02'])('runs nothing without the start signal %j', (stdin) => {
    const { status, stdout, stderr } = start('python', 'print("ran")', stdin);
    expect([status, stdout]).toEqual([1, READY_MARKER]);
    expect(stderr).toContain('Missing sandbox start signal');
  });
});
