import { spawn } from 'node:child_process';
import { LIMITS } from '@codemark/contracts';
import { createOutputBuffer } from './output';

interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
}

export function podman(
  args: string[],
  input = '',
  timeLimitMs: number = LIMITS.runnerReadyMs,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const stdout = createOutputBuffer();
    const stderr = createOutputBuffer();

    const env = { ...process.env };
    delete env.SANDBOX_SECRET;

    const child = spawn('podman', args, {
      env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeLimitMs);

    child.stdout.on('data', (bytes: Buffer) => {
      stdout.write(bytes);
    });

    child.stderr.on('data', (bytes: Buffer) => {
      stderr.write(bytes);
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') {
        child.kill('SIGKILL');
        reject(error);
      }
    });

    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);

      resolve({
        stdout: stdout.text(),
        stderr: stderr.text(),
        exitCode,
        signal,
        timedOut,
      });
    });

    child.stdin.end(input, 'utf8');
  });
}
