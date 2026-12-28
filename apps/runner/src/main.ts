/// <reference types="vite/client" />

import {
  LIMITS,
  RunnerRequest,
  RunnerResponse,
  type Language,
  type RunResult,
} from '@codemark/contracts';
import { workerLoadMs } from '@codemark/core';

const appOrigin: string = import.meta.env.VITE_APP_ORIGIN;
const pyodideVersion: string = import.meta.env.VITE_PYODIDE_VERSION;

let busy = false;

function reply(response: RunnerResponse): void {
  window.parent.postMessage(response, appOrigin);
}

async function createWorkerSession(language: Language | undefined) {
  const worker =
    language === 'javascript'
      ? new Worker(new URL('./jsWorker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  const channel = new MessageChannel();
  const port = channel.port1;

  let failure: Error | undefined;
  let rejectPending: ((error: Error) => void) | undefined;

  function fail(error: Error): void {
    failure = error;
    console.error(error);
    rejectPending?.(failure);
  }

  worker.addEventListener('error', (event) => {
    fail(
      new Error(
        event instanceof ErrorEvent
          ? `Runner worker crashed: ${event.message} (${event.filename}:${event.lineno})`
          : 'Runner worker script failed to load',
      ),
    );
  });

  worker.addEventListener('messageerror', () => {
    fail(new Error('Invalid worker message'));
  });

  port.addEventListener('messageerror', () => {
    fail(new Error('Invalid runner response'));
  });

  function close(): void {
    worker.terminate();
    port.close();
  }

  function exchange(send: () => void, timeLimitMs?: number): Promise<RunnerResponse | null> {
    return new Promise((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }

      let timer: ReturnType<typeof setTimeout> | undefined;

      function cleanup(): void {
        clearTimeout(timer);
        port.onmessage = null;
        rejectPending = undefined;
      }

      function complete(response: RunnerResponse | null): void {
        cleanup();
        resolve(response);
      }

      function rejectExchange(error: Error): void {
        cleanup();
        reject(error);
      }

      rejectPending = rejectExchange;

      port.onmessage = (event: MessageEvent<unknown>) => {
        const parsed = RunnerResponse.safeParse(event.data);

        if (!parsed.success) {
          rejectExchange(new Error(`Invalid runner response: ${parsed.error.message}`));
          return;
        }

        complete(parsed.data);
      };

      if (timeLimitMs !== undefined) {
        timer = setTimeout(() => complete(null), timeLimitMs);
      }

      try {
        send();
      } catch (error: unknown) {
        console.error(error);
        rejectExchange(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  try {
    const ready = await exchange(() => {
      worker.postMessage(null, [channel.port2]);
    }, workerLoadMs(language));

    if (ready === null) {
      throw new Error('The runner worker did not start in time');
    }

    if (ready?.type !== 'ready') {
      throw new Error(ready?.type === 'error' ? ready.message : 'Worker initialization failed');
    }
    return {
      close,

      run(request: RunnerRequest, input: string) {
        return exchange(() => {
          port.postMessage({
            ...request,
            inputs: [input],
          });
        }, request.timeLimitMs);
      },
    };
  } catch (error: unknown) {
    close();
    throw error;
  }
}

async function clearRunnerStorage(): Promise<void> {
  const databases = await indexedDB.databases();

  for (const database of databases) {
    if (database.name === undefined) {
      continue;
    }

    const name = database.name;

    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error(`Failed to delete database: ${name}`));
      request.onblocked = () => reject(new Error(`Database deletion blocked: ${name}`));
    });
  }

  const cacheNames = await caches.keys();

  for (const name of cacheNames) {
    await caches.delete(name);
  }

  let root: FileSystemDirectoryHandle;

  try {
    root = await navigator.storage.getDirectory();
  } catch (error: unknown) {
    // private windows of Safari and Firefox give no program this storage, so there is nothing to clear
    if (error instanceof DOMException && ['UnknownError', 'SecurityError'].includes(error.name)) {
      console.warn('No file storage to clear', error);
      return;
    }

    throw error;
  }

  for await (const name of root.keys()) {
    await root.removeEntry(name, { recursive: true });
  }
}

const timedOut = (timeLimitMs: number): RunResult => ({
  stdout: '',
  stderr: '',
  exitCode: -1,
  timedOut: true,
  durationMs: timeLimitMs,
});

async function runRequest(request: RunnerRequest): Promise<void> {
  const results: RunResult[] = [];

  let session: Awaited<ReturnType<typeof createWorkerSession>> | undefined;

  try {
    const controller = new AbortController();
    let step = 'clear.txt';

    // One runnerReadyMs for all the clearing, as the app's wait counts it (internal-interfaces.md section 5).
    const clearTimer = setTimeout(() => {
      controller.abort(new Error(`${step} timed out`));
    }, LIMITS.runnerReadyMs);

    try {
      const cleared = await fetch('/clear.txt', {
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!cleared.ok || (await cleared.text()) !== 'ok') {
        throw new Error(`clear.txt answered ${cleared.status} without "ok"`);
      }

      step = 'Clearing the runner storage';
      await Promise.race([
        clearRunnerStorage(),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => reject(controller.signal.reason));
        }),
      ]);
    } finally {
      clearTimeout(clearTimer);
    }

    session = await createWorkerSession(request.language);

    for (const input of request.inputs) {
      session ??= await createWorkerSession(request.language);

      const startedAt = performance.now();
      let response: RunnerResponse | null;

      try {
        response = await session.run(request, input);

        if (
          response !== null &&
          (response.type !== 'result' ||
            response.requestId !== request.requestId ||
            response.results.length !== 1)
        ) {
          throw new Error(
            response.type === 'error' ? response.message : 'Unexpected runner response',
          );
        }
      } catch (error: unknown) {
        // The worker has started; handle execution failures as specified in section 6 step 9.
        console.error(error);
        session.close();
        session = undefined;

        results.push({
          stdout: '',
          stderr: 'The program crashed the runner.',
          exitCode: 1,
          timedOut: false,
          durationMs: performance.now() - startedAt,
        });

        continue;
      }

      if (response === null) {
        session.close();
        session = undefined;

        results.push(timedOut(request.timeLimitMs));

        continue;
      }

      // The timer above can fire up to a second late in a hidden tab, so the worker's own time decides.
      results.push(
        ...response.results.map((result) =>
          result.durationMs > request.timeLimitMs ? timedOut(request.timeLimitMs) : result,
        ),
      );

      // a JavaScript program can change its worker for the next input; a Python one starts clean
      if (request.language === 'javascript') {
        session.close();
        session = undefined;
      }
    }

    reply({
      type: 'result',
      requestId: request.requestId,
      results,
    });
  } catch (error: unknown) {
    console.error(error);
    reply({
      type: 'error',
      requestId: request.requestId,
      code: 'RUNNER_CRASHED',
      message: String(error),
    });
  } finally {
    session?.close();
    busy = false;
  }
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.origin !== appOrigin || event.source !== window.parent) {
    return;
  }

  const parsed = RunnerRequest.safeParse(event.data);

  if (!parsed.success) {
    reply({
      type: 'error',
      requestId: null,
      code: 'BAD_REQUEST',
      message: `Invalid runner request: ${parsed.error.message}`,
    });

    return;
  }

  if (busy) {
    reply({
      type: 'error',
      requestId: parsed.data.requestId,
      code: 'BAD_REQUEST',
      message: 'Runner is busy',
    });

    return;
  }

  busy = true;
  void runRequest(parsed.data);
});

reply({
  type: 'ready',
  pyodideVersion,
});
