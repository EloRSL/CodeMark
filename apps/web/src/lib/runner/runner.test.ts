// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, RunnerRequest } from '@codemark/contracts';
import { createFakeRunner } from './createFakeRunner';
import { createIframeRunner, RunnerNoReplyError } from './createIframeRunner';

afterEach(() => {
  document.querySelectorAll('iframe').forEach((frame) => frame.remove());
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const RUNNER_ORIGIN = 'http://localhost:5174';
const READY = { type: 'ready', pyodideVersion: '314.0.8' };
const helloResult = {
  stdout: 'hello\n',
  stderr: '',
  exitCode: 0,
  timedOut: false,
  durationMs: 1,
};
const answerFrom = (frame: HTMLIFrameElement, data: unknown) =>
  window.dispatchEvent(
    new MessageEvent('message', { origin: RUNNER_ORIGIN, source: frame.contentWindow, data }),
  );

/** A runner whose iframe has started, and has answered one run. */
async function startedRunner() {
  vi.stubEnv('VITE_RUNNER_ORIGIN', RUNNER_ORIGIN);
  const runner = createIframeRunner();
  const first = runner.run('print("hello")', [''], 2000);
  await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
  const iframe = document.querySelector('iframe')!;
  const post = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
  const requests = () => post.mock.calls.map(([request]) => RunnerRequest.parse(request));
  const answer = (data: unknown) => answerFrom(iframe, data);
  answer(READY);
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  answer({ type: 'result', requestId: requests()[0]!.requestId, results: [helloResult] });
  await first;
  post.mockClear();
  return { runner, iframe, answer, requests };
}

describe('createFakeRunner', () => {
  it('echoes each input without executing code', async () => {
    const runner = createFakeRunner();

    const results = await runner.run('print("ignored")', ['Hello', 'čšž'], 2000);

    expect(results).toEqual([
      {
        stdout: 'Hello',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
      {
        stdout: 'čšž',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
      },
    ]);
  });

  it('returns no results for empty inputs', async () => {
    const runner = createFakeRunner();

    expect(await runner.run('', [], 2000)).toEqual([]);
  });
});

describe('createIframeRunner', () => {
  it('validates origin, source and request ID', async () => {
    const origin = 'http://localhost:5174';

    vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

    const runner = createIframeRunner();
    const pending = runner.run('print("Hello")', [''], 2000);

    await vi.waitFor(() => {
      expect(document.querySelector('iframe')).not.toBeNull();
    });

    const iframe = document.querySelector('iframe');
    const target = iframe?.contentWindow;

    if (!iframe || !target) {
      throw new Error('Runner iframe is missing');
    }

    expect(iframe.hidden).toBe(true);
    expect(iframe.src).toBe(`${origin}/`);
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');

    const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: target,
        data: {
          type: 'ready',
          pyodideVersion: '314.0.8',
        },
      }),
    );

    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });

    const request = RunnerRequest.parse(post.mock.calls[0]?.[0]);

    expect(post).toHaveBeenCalledWith(request, origin);

    const result = {
      stdout: 'Hello\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
    };

    const response = {
      type: 'result',
      requestId: request.requestId,
      results: [result],
    };

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://example.com',
        source: target,
        data: { ...response, results: [] },
      }),
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: window,
        data: { ...response, results: [] },
      }),
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: target,
        data: {
          ...response,
          requestId: crypto.randomUUID(),
          results: [{ ...result, stdout: 'Wrong request\n' }],
        },
      }),
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: target,
        data: response,
      }),
    );

    expect(await pending).toEqual([result]);
  });
});

it('recovers when the iframe startup times out', async () => {
  vi.useFakeTimers();

  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

  const runner = createIframeRunner();

  const first = runner.run('print("first")', [''], 2000);

  const rejection = expect(first).rejects.toThrow('Runner iframe startup timed out');
  const errorType = expect(first).rejects.not.toBeInstanceOf(RunnerNoReplyError);

  await vi.advanceTimersByTimeAsync(0);

  const oldFrame = document.querySelector('iframe');

  expect(oldFrame).not.toBeNull();

  await vi.advanceTimersByTimeAsync(LIMITS.runnerReadyMs);
  await rejection;
  await errorType;

  expect(document.querySelector('iframe')).toBeNull();

  const second = runner.run('print("second")', [''], 2000);

  await vi.advanceTimersByTimeAsync(0);

  const newFrame = document.querySelector('iframe');
  const target = newFrame?.contentWindow;

  expect(newFrame).not.toBeNull();
  expect(newFrame).not.toBe(oldFrame);

  if (!target) {
    throw new Error('New runner iframe is missing');
  }

  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.advanceTimersByTimeAsync(0);

  const request = RunnerRequest.parse(post.mock.calls[0]?.[0]);

  const result = {
    stdout: 'second\n',
    stderr: '',
    exitCode: 0,
    timedOut: false,
    durationMs: 1,
  };

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'result',
        requestId: request.requestId,
        results: [result],
      },
    }),
  );

  expect(await second).toEqual([result]);
});

it('rejects an invalid runner reply during startup', async () => {
  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

  const runner = createIframeRunner();
  const pending = runner.run('print("hello")', [''], 2000);

  const rejection = expect(pending).rejects.toThrow('Runner reply breaks RunnerResponse:');

  await vi.waitFor(() => {
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  const target = document.querySelector('iframe')?.contentWindow;

  if (!target) {
    throw new Error('Runner iframe is missing');
  }

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: { type: 'invalid' },
    }),
  );

  await rejection;

  expect(document.querySelector('iframe')).toBeNull();
});

it('rejects an invalid runner reply during execution', async () => {
  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

  const runner = createIframeRunner();
  const pending = runner.run('print("hello")', [''], 2000);

  const rejection = expect(pending).rejects.toThrow('Runner reply breaks RunnerResponse:');
  const errorType = expect(pending).rejects.not.toBeInstanceOf(RunnerNoReplyError);

  await vi.waitFor(() => {
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  const target = document.querySelector('iframe')?.contentWindow;

  if (!target) {
    throw new Error('Runner iframe is missing');
  }

  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.waitFor(() => {
    expect(post).toHaveBeenCalledTimes(1);
  });

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: { type: 'invalid' },
    }),
  );

  await rejection;
  await errorType;
  expect(document.querySelector('iframe')).toBeNull();

  // The next run starts a new iframe instead of reusing the one that may still be busy.
  const next = runner.run('print("hello")', [''], 2000);
  await vi.waitFor(() => {
    expect(document.querySelector('iframe')).not.toBeNull();
  });
  document.querySelector('iframe')?.dispatchEvent(new Event('error'));
  await expect(next).rejects.toThrow('Runner iframe failed to load');
});

it('recovers when the runner stops replying', async () => {
  vi.useFakeTimers();
  const addListener = vi.spyOn(window, 'addEventListener');
  const removeListener = vi.spyOn(window, 'removeEventListener');

  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

  const runner = createIframeRunner();
  const timeLimitMs = 2000;
  const inputs = ['', ''];

  const timeoutMs =
    LIMITS.runnerReadyMs +
    LIMITS.pyodideLoadMs +
    inputs.length * (timeLimitMs + LIMITS.pyodideLoadMs);

  const first = runner.run('print("first")', inputs, timeLimitMs);

  const rejection = expect(first).rejects.toMatchObject({
    name: 'RunnerNoReplyError',
    message: `Runner sent no reply within ${timeoutMs} ms`,
  });

  const errorType = expect(first).rejects.toBeInstanceOf(RunnerNoReplyError);

  await vi.advanceTimersByTimeAsync(0);

  const oldFrame = document.querySelector('iframe');
  const target = oldFrame?.contentWindow;

  if (!target) {
    throw new Error('Runner iframe is missing');
  }

  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.advanceTimersByTimeAsync(0);

  expect(post).toHaveBeenCalledTimes(1);

  // The run's own reply listener is the last 'message' listener added before the request.
  const onMessage = addListener.mock.calls.filter(([type]) => type === 'message').at(-1)?.[1];
  expect(onMessage).toBeInstanceOf(Function);

  removeListener.mockClear();
  await vi.advanceTimersByTimeAsync(timeoutMs - 1);

  expect(document.querySelector('iframe')).toBe(oldFrame);

  await vi.advanceTimersByTimeAsync(1);
  await rejection;
  await errorType;
  expect(removeListener).toHaveBeenCalledWith('message', onMessage);

  expect(document.querySelector('iframe')).toBeNull();

  const second = runner.run('print("second")', [''], timeLimitMs);

  await vi.advanceTimersByTimeAsync(0);

  const newFrame = document.querySelector('iframe');
  const newTarget = newFrame?.contentWindow;

  expect(newFrame).not.toBe(oldFrame);

  if (!newTarget) {
    throw new Error('New runner iframe is missing');
  }

  const newPost = vi.spyOn(newTarget, 'postMessage').mockImplementation(() => {});

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: newTarget,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.advanceTimersByTimeAsync(0);

  const request = RunnerRequest.parse(newPost.mock.calls[0]?.[0]);

  const result = {
    stdout: 'second\n',
    stderr: '',
    exitCode: 0,
    timedOut: false,
    durationMs: 1,
  };

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: newTarget,
      data: {
        type: 'result',
        requestId: request.requestId,
        results: [result],
      },
    }),
  );

  expect(await second).toEqual([result]);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['error', 'unscoped error', 'ready'] as const)(
  'rejects %s replies without treating them as missing replies',
  async (type) => {
    const origin = 'http://localhost:5174';
    vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

    const runner = createIframeRunner();
    const pending = runner.run('print("hello")', [''], 2000);

    const rejection = expect(pending).rejects.toThrow(
      type === 'ready'
        ? 'Runner reloaded during execution'
        : 'RUNNER_CRASHED: Error: clear.txt timed out',
    );
    const errorType = expect(pending).rejects.not.toBeInstanceOf(RunnerNoReplyError);

    await vi.waitFor(() => {
      expect(document.querySelector('iframe')).not.toBeNull();
    });

    const target = document.querySelector('iframe')?.contentWindow;

    if (!target) {
      throw new Error('Runner iframe is missing');
    }

    const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: target,
        data: {
          type: 'ready',
          pyodideVersion: '314.0.8',
        },
      }),
    );

    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });

    const request = RunnerRequest.parse(post.mock.calls[0]?.[0]);

    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: target,

        data:
          type === 'ready'
            ? {
                type: 'ready',
                pyodideVersion: '314.0.8',
              }
            : {
                type: 'error',
                requestId: type === 'unscoped error' ? null : request.requestId,
                code: 'RUNNER_CRASHED',
                message: 'Error: clear.txt timed out',
              },
      }),
    );

    await rejection;
    await errorType;
  },
);

it("runs on after an answer that is not its own, another run's error included", async () => {
  const { runner, answer, requests } = await startedRunner();
  const pending = runner.run('print("hello")', [''], 2000);
  await vi.waitFor(() => expect(requests()).toHaveLength(1));
  const error = { type: 'error', code: 'RUNNER_CRASHED', message: 'of an old run' };
  answer({ ...error, requestId: crypto.randomUUID() });
  answer({ type: 'result', requestId: requests()[0]!.requestId, results: [helloResult] });
  expect(await pending).toEqual([helloResult]);
});

it('keeps the started iframe whatever happens to it later', async () => {
  const { iframe } = await startedRunner();
  iframe.dispatchEvent(new Event('error'));
  expect(document.querySelector('iframe')).toBe(iframe);
});

describe('a run that fails', () => {
  // A timer left behind would remove the iframe of a later run.
  const fails: [string, boolean, (frame: HTMLIFrameElement) => void][] = [
    ['the iframe does not load', false, (frame) => frame.dispatchEvent(new Event('error'))],
    ['the first answer is broken', false, (frame) => answerFrom(frame, { type: 'invalid' })],
    ['the iframe never answers', false, () => vi.advanceTimersByTime(LIMITS.runnerReadyMs)],
    ['the result is broken', true, (frame) => answerFrom(frame, { type: 'invalid' })],
    ['the iframe reloads', true, (frame) => answerFrom(frame, READY)],
  ];
  it.each(fails)('because %s leaves no timer or listener behind', async (_, started, breakIt) => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_RUNNER_ORIGIN', RUNNER_ORIGIN);
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const pending = createIframeRunner().run('print("hello")', [''], 2000);
    const rejection = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    const frame = document.querySelector('iframe')!;
    if (started) {
      vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
      answerFrom(frame, READY);
      await vi.advanceTimersByTimeAsync(0);
    }
    breakIt(frame);
    await rejection;

    expect(vi.getTimerCount()).toBe(0);
    const messageListeners = (spy: typeof added | typeof removed) =>
      spy.mock.calls.filter(([type]) => type === 'message').map(([, listener]) => listener);
    expect(messageListeners(added)).toHaveLength(started ? 2 : 1);
    expect(messageListeners(removed)).toEqual(messageListeners(added));
  });
});

describe('without VITE_RUNNER_ORIGIN', () => {
  it('uses the local runner in development', async () => {
    vi.stubEnv('VITE_RUNNER_ORIGIN', '');
    const pending = createIframeRunner().run('print("hello")', [''], 2000);
    const rejection = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const frame = document.querySelector('iframe')!;
    expect(frame.src).toBe('http://localhost:5174/');
    frame.dispatchEvent(new Event('error'));
    await rejection;
  });

  it('says what is missing in a build', async () => {
    vi.stubEnv('VITE_RUNNER_ORIGIN', '');
    vi.stubEnv('DEV', false);
    const pending = createIframeRunner().run('print("hello")', [''], 2000);
    await expect(pending).rejects.toThrow('VITE_RUNNER_ORIGIN');
    expect(document.querySelector('iframe')).toBeNull();
  });
});

it('rejects a runner with the same origin as the app', async () => {
  vi.stubEnv('VITE_RUNNER_ORIGIN', window.location.origin);

  const runner = createIframeRunner();

  await expect(runner.run('print("hello")', [''], 2000)).rejects.toThrow(
    'Runner must use a different origin',
  );

  expect(document.querySelector('iframe')).toBeNull();
});

it('ignores ready messages from an incorrect origin or source', async () => {
  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);
  vi.useFakeTimers();

  const runner = createIframeRunner();
  const pending = runner.run('print("hello")', [''], 2000);

  const rejection = expect(pending).rejects.toThrow('Runner iframe failed to load');

  await vi.advanceTimersByTimeAsync(0);

  const iframe = document.querySelector('iframe');
  const target = iframe?.contentWindow;

  if (!iframe || !target) {
    throw new Error('Runner iframe is missing');
  }

  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

  const data = {
    type: 'ready',
    pyodideVersion: '314.0.8',
  };

  window.dispatchEvent(
    new MessageEvent('message', {
      origin: 'https://example.com',
      source: target,
      data,
    }),
  );

  await vi.advanceTimersByTimeAsync(0);
  expect(post).not.toHaveBeenCalled();

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: window,
      data,
    }),
  );

  await vi.advanceTimersByTimeAsync(0);
  expect(post).not.toHaveBeenCalled();

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'error',
        requestId: null,
        code: 'RUNNER_CRASHED',
        message: 'Unexpected startup reply',
      },
    }),
  );

  await vi.advanceTimersByTimeAsync(0);
  expect(post).not.toHaveBeenCalled();

  iframe.dispatchEvent(new Event('error'));

  await rejection;
  expect(document.querySelector('iframe')).toBeNull();
});

it('rejects an unexpected number of runner results', async () => {
  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);

  const runner = createIframeRunner();
  const pending = runner.run('print("hello")', [''], 2000);

  const rejection = expect(pending).rejects.toThrow('Unexpected number of runner results');

  await vi.waitFor(() => {
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  const target = document.querySelector('iframe')?.contentWindow;

  if (!target) {
    throw new Error('Runner iframe is missing');
  }

  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.waitFor(() => {
    expect(post).toHaveBeenCalledTimes(1);
  });

  const request = RunnerRequest.parse(post.mock.calls[0]?.[0]);

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'result',
        requestId: request.requestId,
        results: [],
      },
    }),
  );

  await rejection;
});

it('rejects and cleans up when postMessage throws', async () => {
  const origin = 'http://localhost:5174';
  vi.stubEnv('VITE_RUNNER_ORIGIN', origin);
  vi.useFakeTimers();

  const runner = createIframeRunner();
  const pending = runner.run('print("hello")', [''], 2000);

  const rejection = expect(pending).rejects.toThrow('Cannot send message');

  await vi.advanceTimersByTimeAsync(0);

  const target = document.querySelector('iframe')?.contentWindow;

  if (!target) {
    throw new Error('Runner iframe is missing');
  }

  vi.spyOn(target, 'postMessage').mockImplementation(() => {
    throw new Error('Cannot send message');
  });

  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source: target,
      data: {
        type: 'ready',
        pyodideVersion: '314.0.8',
      },
    }),
  );

  await vi.advanceTimersByTimeAsync(0);
  await rejection;

  expect(vi.getTimerCount()).toBe(0);
});

it('sends the language of the code to the runner page', async () => {
  const { runner, answer, requests } = await startedRunner();
  const pending = runner.run('SELECT 1', [''], 2000, 'sql');
  await vi.waitFor(() => expect(requests()).toHaveLength(1));
  expect(requests()[0]).toMatchObject({ code: 'SELECT 1', language: 'sql' });
  answer({ type: 'result', requestId: requests()[0]!.requestId, results: [helloResult] });
  await pending;
});

it('waits less for JavaScript, which loads no Pyodide', async () => {
  const { runner } = await startedRunner();
  vi.useFakeTimers();
  const pending = runner.run('while (true);', ['', ''], 2000, 'javascript');
  const rejection = expect(pending).rejects.toThrow(RunnerNoReplyError);
  // clear.txt, the first worker, and for each input its time limit and a new worker
  const timeoutMs = 2 * LIMITS.runnerReadyMs + 2 * (2000 + LIMITS.runnerReadyMs);
  await vi.advanceTimersByTimeAsync(timeoutMs - 1);
  expect(document.querySelector('iframe')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  await rejection;
  expect(document.querySelector('iframe')).toBeNull();
});
