import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { LIMITS, RunnerResponse, type Language, type RunnerRequest } from '@codemark/contracts';
import cases from '../packages/core/src/languages.cases.json' with { type: 'json' };

const appOrigin = 'http://localhost:5173';
const runnerOrigin = 'http://localhost:5174';

test.describe.configure({ timeout: 60_000 });

async function run(
  page: Page,
  code: string,
  inputs: string[],
  timeLimitMs: number = LIMITS.timeLimitMs.default,
  language?: Language,
): Promise<RunnerResponse> {
  const request: RunnerRequest = {
    type: 'run',
    requestId: crypto.randomUUID(),
    code,
    inputs,
    timeLimitMs,
    language,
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

test('times out a program over its limit when the page timer is late', async ({ page }) => {
  // as in a hidden tab, where the browser rounds timers up to a second
  await page.frame({ url: `${runnerOrigin}/` })!.evaluate(() => {
    const real = window.setTimeout;
    window.setTimeout = ((done: () => void, ms: number) =>
      real(done, ms + 5000)) as typeof window.setTimeout;
  });
  const code = [
    'import time',
    'seconds = float(input())',
    'start = time.monotonic()',
    'while time.monotonic() - start < seconds: pass',
    'print("done")',
  ].join('\n');

  expect(await run(page, code, ['1.4\n', '0\n'], 1000)).toMatchObject({
    type: 'result',
    results: [
      { stdout: '', exitCode: -1, timedOut: true, durationMs: 1000 },
      { stdout: 'done\n', exitCode: 0, timedOut: false },
    ],
  });

  // the program can stop the clock of its own worker, but not the one that times it
  const stopsTheClock = [
    'import js',
    'now = js.performance.now()',
    'js.performance.now = lambda: now',
    'start = js.Date.now()',
    'while js.Date.now() - start < 1400: pass',
    'print("done")',
  ].join('\n');
  expect(await run(page, stopsTheClock, [''], 1000)).toMatchObject({
    type: 'result',
    results: [{ stdout: '', exitCode: -1, timedOut: true, durationMs: 1000 }],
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

test('starts every input without the files of the one before', async ({ page }) => {
  const code = [
    'import os',
    'os.makedirs("data/old")',
    'for path in ("log.txt", "data/log.txt", "/tmp/log.txt"):',
    '    with open(path, "a") as f:',
    '        f.write(input())',
    'os.symlink("data", "link")',
    'print(open("log.txt").read(), open("data/log.txt").read(), open("/tmp/log.txt").read())',
    'os.chmod("data", 0o500)',
    'os.chdir("data")',
  ].join('\n');

  expect(await run(page, code, ['1\n2\n3\n', '4\n5\n6\n'])).toMatchObject({
    type: 'result',
    results: [
      { stdout: '1 2 3\n', stderr: '', exitCode: 0 },
      { stdout: '4 5 6\n', stderr: '', exitCode: 0 },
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
    'import js\nif input() == "break":\n    js.String.prototype.slice = js.Math.sign\nprint("ok")',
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
    message: expect.stringContaining('The runner worker did not start in time'),
  });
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

const ranOk = { type: 'result', results: [{ stdout: 'ok\n', exitCode: 0 }] };

for (const { name, answer } of [
  { name: 'UnknownError', answer: ranOk }, // a private Safari window
  { name: 'SecurityError', answer: ranOk }, // a private Firefox window
  { name: 'InvalidStateError', answer: { type: 'error', code: 'RUNNER_CRASHED' } },
]) {
  test(`answers ${answer.type} when the file storage gives ${name}`, async ({ page }) => {
    await page.frame({ url: `${runnerOrigin}/` })?.evaluate((name) => {
      navigator.storage.getDirectory = () => Promise.reject(new DOMException('refused', name));
    }, name);

    expect(await run(page, 'print("ok")', [''])).toMatchObject(answer);
  });
}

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

for (const c of cases) {
  test(`runs ${c.language}: ${c.name}`, async ({ page }) => {
    const response = await run(page, c.code, [c.input], 5000, c.language as Language);

    expect(response).toMatchObject({
      type: 'result',
      results: [{ exitCode: c.exitCode, stdout: c.stdout, stderr: c.stderr, timedOut: false }],
    });
  });
}

test('stops an endless SQL query and runs the next input', async ({ page }) => {
  const endless =
    'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n, x';
  const inputs = ['CREATE TABLE x(a); INSERT INTO x VALUES (1);', 'CREATE TABLE y(a);'];
  const response = await run(page, endless, inputs, 1000, 'sql');

  expect(response).toMatchObject({
    results: [{ timedOut: true }, { exitCode: 1, stderr: 'SQL error: no such table: x\n' }],
  });
});

test('runs every JavaScript input in a new worker', async ({ page }) => {
  const code = 'globalThis.n = (globalThis.n ?? 0) + 1; console.log(n);';
  const response = await run(page, code, ['', '', ''], 1000, 'javascript');

  expect(response).toMatchObject({
    results: [{ stdout: '1\n' }, { stdout: '1\n' }, { stdout: '1\n' }],
  });
});

test('stops an endless JavaScript loop and runs the next input', async ({ page }) => {
  const code = 'const line = readline();\nwhile (line === "hang");\nconsole.log(line);';
  const response = await run(page, code, ['hang\n', 'ok\n'], 1000, 'javascript');

  expect(response).toMatchObject({
    results: [
      { stdout: '', exitCode: -1, timedOut: true, durationMs: 1000 },
      { stdout: 'ok\n', exitCode: 0, timedOut: false },
    ],
  });
});

test('cuts long JavaScript output by bytes', async ({ page }) => {
  const code = "console.log('č'.repeat(9000)); console.error('ž'.repeat(9000));";
  const response = await run(page, code, [''], 1000, 'javascript');
  const kept = LIMITS.storedOutputBytes / 2;

  expect(response).toMatchObject({
    results: [{ exitCode: 0, stdout: 'č'.repeat(kept), stderr: 'ž'.repeat(kept) }],
  });
});

test('a JavaScript program that breaks the runner has crashed, not timed out', async ({ page }) => {
  const code = 'if (readline() === "break") String.prototype.slice = null; console.log(1);';
  const response = await run(page, code, ['break\n', 'ok\n'], 1000, 'javascript');

  expect(response).toMatchObject({
    results: [
      { stderr: 'The program crashed the runner.', exitCode: 1, timedOut: false },
      { stdout: '1\n', exitCode: 0 },
    ],
  });
});

// Nothing stands between a JavaScript program and its worker, so the runner site's CSP and a new
// worker each time are all that keep it in (SEC-7, SEC-8).
test('keeps JavaScript away from the network, the app and the next submission', async ({
  page,
}) => {
  const reached: string[] = [];
  const server = createServer((request, response) => {
    reached.push(request.url!);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Content-Type', 'text/javascript');
    response.end('1');
  }).listen(0);
  const outside = `localhost:${(server.address() as AddressInfo).port}`;

  // The runner ends the worker with the program. Here it lives until the program has posted what
  // its tries gave, so a try that takes longer can't pass for a blocked one.
  const frame = page.frame({ url: `${runnerOrigin}/` })!;
  await frame.evaluate(() => {
    const answers: unknown[] = [];
    Object.assign(window, { answers });
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (event) => {
          answers.push(event.data);
          super.terminate();
        });
      }
      override terminate() {}
    };
  });
  const answerOf = async (program: string) => {
    const code = `(async () => { ${program} })().then(postMessage, (e) => postMessage(String(e)));`;
    expect(await run(page, code, [''], 1000, 'javascript')).toMatchObject({
      results: [{ exitCode: 0, stderr: '' }],
    });
    return frame.evaluate(async () => {
      const { answers } = window as unknown as { answers: unknown[] };
      while (answers.length === 0) await new Promise((done) => setTimeout(done, 50));
      return answers.pop();
    });
  };

  try {
    await page.evaluate((url) => fetch(url, { mode: 'no-cors' }), `http://${outside}/control`);

    const tries = await answerOf(`
      const app = '${appOrigin}/api/me', out = 'http://${outside}/leak';
      const opens = (make) => new Promise((yes, no) => {
        const it = make();
        it.onopen = it.onmessage = yes;
        it.onerror = () => no(new Error('refused'));
      });
      const tries = {
        page: () => window.document,
        appStorage: () => localStorage,
        appSession: () => fetch(app, { credentials: 'include' }),
        appWithoutCors: () => fetch(app, { credentials: 'include', mode: 'no-cors' }),
        outside: () => fetch(out),
        outsideWithoutCors: () => fetch(out, { mode: 'no-cors' }),
        request: () => { const r = new XMLHttpRequest(); r.open('GET', out, false); r.send(); },
        socket: () => opens(() => new WebSocket('ws://${outside}/leak')),
        events: () => opens(() => new EventSource(out)),
        module: () => import(out),
        script: () => importScripts(out),
        workerOfItsOwn: () =>
          opens(() => new Worker(URL.createObjectURL(new Blob(['postMessage(1)'])))),
      };
      const results = {};
      for (const [name, attempt] of Object.entries(tries))
        results[name] = await (async () => attempt())().then(() => 'ESCAPED', () => 'blocked');
      return results;`);
    expect(tries).toEqual({
      page: 'blocked',
      appStorage: 'blocked',
      appSession: 'blocked',
      appWithoutCors: 'blocked',
      outside: 'blocked',
      outsideWithoutCors: 'blocked',
      request: 'blocked',
      socket: 'blocked',
      events: 'blocked',
      module: 'blocked',
      script: 'blocked',
      workerOfItsOwn: 'blocked',
    });
    expect(reached).toEqual(['/control']);

    const left = await answerOf(`
      await (await caches.open('left')).put('/left', new Response('secret'));
      await (await navigator.storage.getDirectory()).getFileHandle('left', { create: true });
      globalThis.left = 'secret';
      return 'left';`);
    expect(left).toBe('left');
    const found = await answerOf(`
      const files = [];
      for await (const name of (await navigator.storage.getDirectory()).keys()) files.push(name);
      return { files, caches: await caches.keys(), variable: globalThis.left ?? null };`);
    expect(found).toEqual({ files: [], caches: [], variable: null });
  } finally {
    server.close();
  }
});
