import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { LIMITS } from '@codemark/contracts';
import { START_SIGNAL } from './bootstrap';
import { createOutputBuffer } from './output';
import { createReadyHandshake } from './ready';

interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  durationMs?: number;
}

export function podman(
  args: string[],
  input = '',
  timeLimitMs: number = LIMITS.runnerReadyMs,
  waitForReady = false,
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
    let started: number | undefined;
    let failure: Error | undefined;

    function fail(error: Error): void {
      failure ??= error;
      child.kill('SIGKILL');
    }

    function onTimeout(): void {
      if (waitForReady && started === undefined) {
        fail(new Error('Sandbox readiness timeout'));
        return;
      }

      timedOut = true;
      child.kill('SIGKILL');
    }

    let timer = setTimeout(onTimeout, waitForReady ? LIMITS.runnerReadyMs : timeLimitMs);

    const handshake = waitForReady
      ? createReadyHandshake(
          () => {
            if (failure) {
              return;
            }

            clearTimeout(timer);
            started = performance.now();
            timer = setTimeout(onTimeout, timeLimitMs);
            child.stdin.end(START_SIGNAL + input, 'utf8');
          },
          (bytes) => stdout.write(bytes),
        )
      : undefined;

    child.stdout.on('data', (bytes: Buffer) => {
      try {
        if (handshake) {
          handshake.write(bytes);
        } else {
          stdout.write(bytes);
        }
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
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
        fail(error);
      }
    });

    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);

      if (failure) {
        reject(failure);
        return;
      }

      if (handshake && !handshake.isReady()) {
        reject(new Error('Sandbox exited before readiness'));
        return;
      }

      resolve({
        stdout: stdout.text(),
        stderr: stderr.text(),
        exitCode,
        signal,
        timedOut,
        durationMs: started === undefined ? undefined : performance.now() - started,
      });
    });

    if (!waitForReady) {
      child.stdin.end(input, 'utf8');
    }
  });
}
