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
        data: { ...response, requestId: 'wrong-id' },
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

  await vi.advanceTimersByTimeAsync(0);

  const oldFrame = document.querySelector('iframe');

  expect(oldFrame).not.toBeNull();

  await vi.advanceTimersByTimeAsync(LIMITS.runnerReadyMs);
  await rejection;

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
