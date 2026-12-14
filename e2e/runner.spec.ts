import { expect, test, type Page } from '@playwright/test';
import { env } from 'node:process';
import { LIMITS, RunnerResponse, type RunnerRequest } from '@codemark/contracts';

const appOrigin = 'http://localhost:5173';
const runnerOrigin = 'http://localhost:5174';

test.describe.configure({ timeout: 60_000 });

async function run(
  page: Page,
  code: string,
  inputs: string[],
  timeLimitMs: number = LIMITS.timeLimitMs.default,
): Promise<RunnerResponse> {
  const request: RunnerRequest = {
    type: 'run',
    requestId: crypto.randomUUID(),
    code,
    inputs,
    timeLimitMs,
  };

  const response = await page.evaluate(
    ({ request, runnerOrigin }) => {
      return new Promise<unknown>((resolve, reject) => {
        const frame = document.querySelector<HTMLIFrameElement>('#runner');

        const target = frame?.contentWindow;

        if (!target) {
          reject(new Error('Runner iframe is missing'));
          return;
        }

        function onMessage(event: MessageEvent): void {
          if (
            event.origin !== runnerOrigin ||
            event.source !== target ||
            event.data?.requestId !== request.requestId
          ) {
            return;
          }

          window.removeEventListener('message', onMessage);
          resolve(event.data);
        }

        window.addEventListener('message', onMessage);
        target.postMessage(request, runnerOrigin);
      });
    },
    { request, runnerOrigin },
  );

  return RunnerResponse.parse(response);
}

test.beforeEach(async ({ page }) => {
  await page.goto(`${appOrigin}/`);

  const ready = await page.evaluate((runnerOrigin) => {
    return new Promise<unknown>((resolve) => {
      const frame = document.createElement('iframe');

      frame.id = 'runner';
      frame.hidden = true;
      frame.src = `${runnerOrigin}/`;

      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');

      function onMessage(event: MessageEvent): void {
        if (
          event.origin !== runnerOrigin ||
          event.source !== frame.contentWindow ||
          event.data?.type !== 'ready'
        ) {
          return;
        }

        window.removeEventListener('message', onMessage);
        resolve(event.data);
      }

      window.addEventListener('message', onMessage);
      document.body.append(frame);
    });
  }, runnerOrigin);

  expect(ready).toMatchObject({
    type: 'ready',
    pyodideVersion: '314.0.8',
  });
});

test('runs Python with standard input and Unicode output', async ({ page }) => {
  const response = await run(page, 'a = int(input())\nb = int(input())\nprint(a + b, "čšž")', [
    '5\n7\n',
    '10\n20\n',
  ]);

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '12 čšž\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
      {
        stdout: '30 čšž\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('reports Python exceptions and exit codes', async ({ page }) => {
  const exception = await run(page, 'print(1 / 0)', ['']);

  expect(exception).toMatchObject({
    type: 'result',
    results: [
      {
        exitCode: 1,
        timedOut: false,
        stderr: expect.stringContaining('ZeroDivisionError'),
      },
    ],
  });

  const exit = await run(page, 'import sys\nsys.exit(3)', ['']);

  expect(exit).toMatchObject({
    type: 'result',
    results: [
      {
        exitCode: 3,
        timedOut: false,
      },
    ],
  });
});

test('stops an infinite loop and runs the remaining input', async ({ page }) => {
  const response = await run(
    page,
    [
      'value = input()',
      'if value == "hang":',
      '    while True:',
      '        pass',
      'else:',
      '    print(value)',
    ].join('\n'),
    ['hang\n', 'ok\n'],
    LIMITS.timeLimitMs.min,
  );

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '',
        stderr: '',
        exitCode: -1,
        timedOut: true,
        durationMs: LIMITS.timeLimitMs.min,
      },
      {
        stdout: 'ok\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('isolates globals, builtins and files between requests', async ({ page }) => {
  const first = await run(
    page,
    [
      'import builtins',
      'secret_variable = 123',
      'builtins.codemark_test = 456',
      'with open("/tmp/codemark-test.txt", "w") as f:',
      '    f.write("test")',
      'print("created")',
    ].join('\n'),
    [''],
  );

  expect(first).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: 'created\n',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });

  const second = await run(
    page,
    [
      'import builtins',
      'import os',
      'print("secret_variable" in globals())',
      'print(hasattr(builtins, "codemark_test"))',
      'print(os.path.exists("/tmp/codemark-test.txt"))',
    ].join('\n'),
    [''],
  );

  expect(second).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: 'False\nFalse\nFalse\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('blocks external network access through urllib', async ({ page }) => {
  const response = await run(
    page,
    [
      'import urllib.request',
      'try:',
      `    urllib.request.urlopen("${appOrigin}/network-probe", timeout=2)`,
      'except Exception:',
      '    print("blocked")',
      'else:',
      '    print("network available")',
    ].join('\n'),
    [''],
    LIMITS.timeLimitMs.max,
  );

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: 'blocked\n',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('blocks cross-origin fetch through CSP', async ({ page }) => {
  const url = `${appOrigin}/fetch-probe`;

  const { promise: unblock, resolve: release } = Promise.withResolvers<void>();

  await page.context().route('**/pyodide.mjs', async (route) => {
    await unblock;
    await route.continue();
  });

  const workerPromise = page.waitForEvent('worker');

  const responsePromise = run(
    page,
    ['from js import fetch', `fetch("${url}")`, 'print("fetch attempted")'].join('\n'),
    [''],
  );

  try {
    const worker = await workerPromise;

    const result = await worker.evaluate(async (url) => {
      const violation = new Promise<string>((resolve) => {
        self.addEventListener(
          'securitypolicyviolation',
          (event) => {
            const violationEvent = event as SecurityPolicyViolationEvent;

            resolve(violationEvent.effectiveDirective);
          },
          { once: true },
        );

        setTimeout(() => resolve('missing'), 3000);
      });

      const localResponse = await fetch('/pyodide-lock.json');

      let blocked = false;

      try {
        await fetch(url, { mode: 'no-cors' });
      } catch {
        blocked = true;
      }

      return {
        localAccess: localResponse.ok,
        blocked,
        directive: await violation,
      };
    }, url);

    expect(result).toEqual({
      localAccess: true,
      blocked: true,
      directive: 'connect-src',
    });
  } finally {
    release();
  }

  const response = await responsePromise;

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: 'fetch attempted\n',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('ignores messages from the wrong origin', async ({ page }) => {
  const request: RunnerRequest = {
    type: 'run',
    requestId: 'wrong-origin-test',
    code: 'print("unexpected execution")',
    inputs: [''],
    timeLimitMs: LIMITS.timeLimitMs.default,
  };

  const workers: string[] = [];

  page.on('worker', (worker) => {
    workers.push(worker.url());
  });

  const frame = page.frame({
    url: `${runnerOrigin}/`,
  });

  if (!frame) {
    throw new Error('Runner iframe is missing');
  }

  await frame.evaluate(
    ({ request, runnerOrigin }) => {
      window.postMessage(request, runnerOrigin);
    },
    { request, runnerOrigin },
  );

  await page.waitForTimeout(500);

  expect(workers).toHaveLength(0);

  const response = await run(page, 'print("valid request")', ['']);

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: 'valid request\n',
        exitCode: 0,
      },
    ],
  });
});

test('reports a runner initialization failure', async ({ page }) => {
  await page.context().route('**/pyodide.mjs', (route) => route.abort());

  const response = await run(page, 'print("hello")', ['']);

  expect(response).toMatchObject({
    type: 'error',
    code: 'RUNNER_CRASHED',
    message: expect.any(String),
  });
});

test('recovers from an unexpected worker crash', async ({ page }) => {
  await page.context().route(
    /\/assets\/worker-[^/]+\.js$/,
    (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: `
          self.addEventListener('message', (event) => {
            const port = event.ports[0];

            port.onmessage = () => {
              throw new Error('Simulated worker crash');
            };

            port.postMessage({
              type: 'ready',
              pyodideVersion: '314.0.8'
            });
          });
        `,
      }),
    { times: 1 },
  );

  const response = await run(page, 'print(input())', ['crash\n', 'ok\n']);

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '',
        stderr: 'The program crashed the runner.',
        exitCode: 1,
        timedOut: false,
        durationMs: expect.any(Number),
      },
      {
        stdout: 'ok\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('recovers when the worker reports RUNNER_CRASHED', async ({ page }) => {
  const response = await run(
    page,
    "import os\nif input() == 'exit':\n    os._exit(3)\nprint('ok')",
    ['exit\n', 'ok\n'],
  );

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '',
        stderr: 'The program crashed the runner.',
        exitCode: 1,
        timedOut: false,
        durationMs: expect.any(Number),
      },
      {
        stdout: 'ok\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});
test('gives the crash result when the program breaks the reply', async ({ page }) => {
  const response = await run(
    page,
    'import js\nif input() == "break":\n    js.performance.now = js.Math.sign\nprint("ok")',
    ['break\n', 'next\n'],
  );

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '',
        stderr: 'The program crashed the runner.',
        exitCode: 1,
        timedOut: false,
      },
      {
        stdout: 'ok\n',
        stderr: '',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});
test('times out when Pyodide never loads', async ({ page }) => {
  test.setTimeout(30_000);

  await page.clock.install();

  let loadingStarted = false;

  await page.context().route('**/pyodide.mjs', () => {
    // Leave the download pending to simulate a stalled connection.
    loadingStarted = true;
  });

  const pending = run(page, 'print("hello")', ['']);

  await expect.poll(() => loadingStarted).toBe(true);

  await page.clock.runFor(LIMITS.pyodideLoadMs);

  const response = await pending;

  expect(response).toMatchObject({
    type: 'error',
    code: 'RUNNER_CRASHED',
    message: expect.stringContaining('Pyodide loading timed out'),
  });
});

test('measures fresh interpreter startup time', async ({ page }) => {
  test.skip(env.RUN_RUNNER_BENCHMARK !== '1', 'Startup benchmark is opt-in');
  const samples: number[] = [];

  const frame = page.frame({
    url: `${runnerOrigin}/`,
  });

  if (!frame) {
    throw new Error('Runner iframe is missing');
  }

  for (let i = 0; i < 5; i++) {
    const response = await run(page, 'print("ready")', ['']);

    expect(response).toMatchObject({
      type: 'result',
      results: [
        {
          stdout: 'ready\n',
          exitCode: 0,
          timedOut: false,
        },
      ],
    });

    const duration = await frame.evaluate(() => {
      const entries = performance.getEntriesByName('codemark.runner.startup', 'measure');

      return entries.at(-1)?.duration ?? null;
    });

    if (duration === null) {
      throw new Error('Startup measurement is missing');
    }

    expect(duration).toBeGreaterThan(0);
    samples.push(duration);
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  if (median === undefined) {
    throw new Error('Median is missing');
  }

  console.log('\n--- Pyodide startup benchmark ---');

  samples.forEach((duration, index) => {
    console.log(`Run ${index + 1}: ${duration.toFixed(2)} ms`);
  });

  console.log(`Minimum: ${Math.min(...samples).toFixed(2)} ms`);
  console.log(`Maximum: ${Math.max(...samples).toFixed(2)} ms`);
  console.log(`Median: ${median.toFixed(2)} ms`);
  console.log('---------------------------------\n');
});

test('does not leak unread stdin between inputs', async ({ page }) => {
  const response = await run(page, 'print(input())', ['1\n2\n', '3\n']);

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        stdout: '1\n',
        exitCode: 0,
        timedOut: false,
      },
      {
        stdout: '3\n',
        exitCode: 0,
        timedOut: false,
      },
    ],
  });
});

test('caps decoded invalid UTF-8 output', async ({ page }) => {
  const response = await run(page, 'import sys\nsys.stdout.buffer.write(b"\\x80" * 5000)', ['']);

  expect(response).toMatchObject({
    type: 'result',
    results: [
      {
        exitCode: 0,
        timedOut: false,
      },
    ],
  });

  if (response.type !== 'result') {
    throw new Error('Expected runner results');
  }

  const result = response.results[0];

  if (!result) {
    throw new Error('Missing runner result');
  }

  expect(result.stdout).toBe('\uFFFD'.repeat(Math.floor(LIMITS.storedOutputBytes / 3)));

  expect(new TextEncoder().encode(result.stdout).length).toBeLessThanOrEqual(
    LIMITS.storedOutputBytes,
  );
});

test('clears persistent storage between requests', async ({ page }) => {
  async function probe(write: boolean) {
    const { promise: unblock, resolve: release } = Promise.withResolvers<void>();

    await page.context().route('**/pyodide.mjs', async (route) => {
      await unblock;
      await route.continue();
    });

    const workerPromise = page.waitForEvent('worker');
    const responsePromise = run(page, 'print("ok")', ['']);

    try {
      const worker = await workerPromise;

      return await worker.evaluate(async (write) => {
        const name = 'codemark-storage-test';
        const root = await navigator.storage.getDirectory();
        const { storageBuckets } = navigator as typeof navigator & {
          storageBuckets: {
            open(name: string): Promise<unknown>;
            keys(): Promise<string[]>;
          };
        };
        if (write) {
          await storageBuckets.open(name);
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(name, 1);

            request.onupgradeneeded = () => {
              request.result.createObjectStore('values');
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });

          await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction('values', 'readwrite');

            transaction.objectStore('values').put('secret', 'key');
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
          });

          db.close();

          const cache = await caches.open(name);
          await cache.put('/storage-probe', new Response('secret'));

          const directory = await root.getDirectoryHandle(name, {
            create: true,
          });

          const file = await directory.getFileHandle('secret.txt', {
            create: true,
          });

          const writable = await file.createWritable();

          await writable.write('secret');
          await writable.close();
        }

        const databases = await indexedDB.databases();
        const cacheNames = await caches.keys();
        const files: string[] = [];

        for await (const entry of root.keys()) {
          files.push(entry);
        }

        return {
          indexedDB: databases.some((database) => database.name === name),
          cache: cacheNames.includes(name),
          opfs: files.includes(name),
          bucket: (await storageBuckets.keys()).includes(name),
        };
      }, write);
    } finally {
      release();

      const response = await responsePromise;

      await page.context().unroute('**/pyodide.mjs');

      expect(response).toMatchObject({
        type: 'result',
        results: [{ stdout: 'ok\n', exitCode: 0 }],
      });
    }
  }

  expect(await probe(true)).toEqual({
    indexedDB: true,
    cache: true,
    opfs: true,
    bucket: true,
  });

  expect(await probe(false)).toEqual({
    indexedDB: false,
    cache: false,
    opfs: false,
    bucket: false,
  });
});

test('rejects a run when clear.txt returns unexpected content', async ({ page }) => {
  await page.context().route('**/clear.txt', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<html><body>Not found</body></html>',
    }),
  );

  const response = await run(page, 'print("hello")', ['']);

  expect(response).toMatchObject({
    type: 'error',
    code: 'RUNNER_CRASHED',
    message: expect.stringContaining('clear.txt answered 200 without "ok"'),
  });
});

test('clear.txt sends the Clear-Site-Data header', async ({ page }) => {
  const clearResponse = page.waitForResponse(`${runnerOrigin}/clear.txt`);

  const response = await run(page, 'print("hello")', ['']);

  const cleared = await clearResponse;
  const headers = await cleared.allHeaders();

  expect(cleared.status()).toBe(200);
  expect(headers['clear-site-data']).toBe('"storage"');
  expect(await cleared.text()).toBe('ok');

  expect(response).toMatchObject({
    type: 'result',
    results: [{ stdout: 'hello\n', exitCode: 0 }],
  });
});

test('times out when clear.txt never responds', async ({ page }) => {
  await page.clock.install({
    time: new Date('2026-12-01T10:00:00Z'),
  });
  await page.clock.pauseAt(new Date('2026-12-01T10:01:00Z'));

  const frame = page.frame({ url: `${runnerOrigin}/` });

  if (!frame) {
    throw new Error('Runner iframe is missing');
  }

  const signals = await frame.evaluateHandle(() => {
    const signals: AbortSignal[] = [];
    const originalFetch = window.fetch.bind(window);

    window.fetch = (input, init) => {
      if (input === '/clear.txt' && init?.signal) {
        signals.push(init.signal);
      }

      return originalFetch(input, init);
    };

    return signals;
  });

  let clearingStarted = false;
  let replied = false;

  await page.context().route('**/clear.txt', () => {
    clearingStarted = true;
  });

  const pending = run(page, 'print("hello")', ['']).then((response) => {
    replied = true;
    return response;
  });

  await expect.poll(() => clearingStarted).toBe(true);

  await page.clock.runFor(LIMITS.runnerReadyMs - 1);

  expect(await signals.evaluate((items) => items.map((s) => s.aborted))).toEqual([false]);
  expect(replied).toBe(false);

  await page.clock.runFor(1);

  expect(await signals.evaluate((items) => items.map((s) => s.aborted))).toEqual([true]);

  const response = await pending;

  expect(response).toMatchObject({
    type: 'error',
    code: 'RUNNER_CRASHED',
    message: expect.stringContaining('clear.txt timed out'),
  });
});
test('reports a clear.txt timeout while reading the response body', async ({ page }) => {
  await page.clock.install({
    time: new Date('2026-12-01T10:00:00Z'),
  });
  await page.clock.pauseAt(new Date('2026-12-01T10:01:00Z'));

  const frame = page.frame({ url: `${runnerOrigin}/` });

  if (!frame) {
    throw new Error('Runner iframe is missing');
  }

  const signals = await frame.evaluateHandle(() => {
    const signals: AbortSignal[] = [];
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const signal = init?.signal;

      if (input !== '/clear.txt' || !signal) {
        return originalFetch(input, init);
      }

      signals.push(signal);

      return new Response(
        new ReadableStream({
          start(controller) {
            signal.addEventListener(
              'abort',
              () => {
                controller.error(new DOMException('Aborted', 'AbortError'));
              },
              { once: true },
            );
          },
        }),
      );
    };

    return signals;
  });

  const pending = run(page, 'print("hello")', ['']);

  await expect.poll(() => signals.evaluate((items) => items.length)).toBe(1);

  await page.clock.runFor(LIMITS.runnerReadyMs);

  expect(await pending).toMatchObject({
    type: 'error',
    code: 'RUNNER_CRASHED',
    message: expect.stringContaining('clear.txt timed out'),
  });
});
