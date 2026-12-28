import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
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

    let child: ChildProcessWithoutNullStreams;

    try {
      child = spawn('podman', args, {
        env,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      reject(new Error(`Podman process could not be started (${code})`));
      return;
    }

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
        const message =
          error instanceof Error && error.message === 'Invalid sandbox readiness signal'
            ? 'Invalid sandbox readiness signal'
            : 'Sandbox output processing failed';

        fail(new Error(message));
      }
    });

    child.stderr.on('data', (bytes: Buffer) => {
      stderr.write(bytes);
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);

      const reason =
        error.code === 'ENOENT'
          ? 'Podman executable not found'
          : error.code === 'EACCES'
            ? 'Permission denied'
            : `Process error (${error.code})`;

      reject(new Error(`Podman failed: ${reason}`));
    });

    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') {
        fail(new Error('Sandbox input stream failed'));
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
