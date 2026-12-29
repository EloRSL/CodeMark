import { describe, expect, it, vi } from 'vitest';
import { Language, LIMITS } from '@codemark/contracts';
import cases from '../../../packages/core/src/languages.cases.json' with { type: 'json' };
import { nodeCommand, pythonCommand } from './bootstrap';
import { workingLanguages } from './languages';
import { createRunner } from './runner';
import { runnerCases } from './runner.cases';
import { securityCases } from './security.cases';
import { withContainer } from './lifecycle';
import { podman } from './podman';

vi.setConfig({
  testTimeout: LIMITS.runnerInputsPerRequest * (3 * LIMITS.runnerReadyMs + LIMITS.timeLimitMs.max),
});

const image = process.env.SANDBOX_TEST_IMAGE;

describe.skipIf(!image)('Podman integration', () => {
  const runner = createRunner(image ?? '');

  runnerCases(runner);
  securityCases(runner);

  it.each(cases)('runs $language: $name', async (c) => {
    const [result] = await runner.run(c.code, [c.input], 5000, c.language as Language);

    expect(result).toMatchObject({ exitCode: c.exitCode, stdout: c.stdout, stderr: c.stderr });
  });

  it('gives a program that breaks JavaScript itself an error', async () => {
    const code = 'Promise.prototype.then = undefined;';
    const [result] = await runner.run(code, [''], 5000, 'javascript');

    expect(result).toMatchObject({ exitCode: 1, timedOut: false });
  });

  it('starts the longest code there can be', async () => {
    const quotes = '"'.repeat(LIMITS.codeBytes);
    const [result] = await runner.run(quotes, [''], 5000, 'sql');

    expect(result).toMatchObject({ exitCode: 1, stderr: expect.stringContaining('SQL error') });
  });

  it('runs every language the image is for', async () => {
    expect(await workingLanguages(runner)).toEqual(Language.options);
  });

  it.each([
    ['Python', pythonCommand('print("STUDENT_EXECUTED")')],
    ['JavaScript', nodeCommand('console.log("STUDENT_EXECUTED")')],
  ])('does not execute %s without a valid start signal', async (_, command) => {
    const result = await withContainer(
      image ?? '',
      (name) =>
        podman(['start', '--attach', '--interactive', name], '\x02', LIMITS.timeLimitMs.max),
      command,
    );

    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('CODEMARK_READY\n');
    expect(result.stderr).toContain('Missing sandbox start signal');
  });

  it('rejects a missing container image as an infrastructure failure', async () => {
    const missingImage = `docker.io/library/python@sha256:${'0'.repeat(64)}`;
    const unavailableRunner = createRunner(missingImage);

    await expect(
      unavailableRunner.run('print("ok")', [''], LIMITS.timeLimitMs.max),
    ).rejects.toThrow('Container creation failed');
  });

  it('rejects a command that exits before readiness', async () => {
    await expect(
      podman(['image', 'exists', image ?? ''], '', LIMITS.timeLimitMs.max, true),
    ).rejects.toThrow('Sandbox exited before readiness');
  });

  it('rejects an invalid readiness signal', async () => {
    await expect(podman(['--version'], '', LIMITS.timeLimitMs.max, true)).rejects.toThrow(
      'Invalid sandbox readiness signal',
    );
  });
});
