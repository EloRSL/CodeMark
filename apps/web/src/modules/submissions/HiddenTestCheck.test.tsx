// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import '../../i18n';
import { api, NetworkError } from '../../lib/api';
import { createFakeRunner } from '../../lib/runner/createFakeRunner';
import { useRunner } from '../../lib/runner/useRunner';
import { HiddenTestCheck } from './HiddenTestCheck';
import { LIMITS } from '@codemark/contracts';

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: vi.fn(),
}));

vi.mock('../../lib/runner/useRunner', () => ({
  useRunner: vi.fn(),
}));

const mockApi = vi.mocked(api<'recheck.next' | 'recheck.submit'>);

const examId = '00000000-0000-4000-8000-000000000001';

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(useRunner).mockReturnValue(createFakeRunner());
  await i18n.changeLanguage('en');
});

afterEach(cleanup);

describe('HiddenTestCheck', () => {
  it('starts on mount and reports completion only once in StrictMode', async () => {
    mockApi.mockResolvedValueOnce({
      items: [],
      remaining: 0,
      sandbox: false,
    });

    const onDone = vi.fn();

    render(
      <StrictMode>
        <HiddenTestCheck examId={examId} onDone={onDone} />
      </StrictMode>,
    );

    await screen.findByText('Hidden-test check complete.');

    expect(screen.queryByText('0 of 0')).toBeNull();
    expect(api).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

it('shows a warning while a runner request takes too long', async () => {
  vi.useFakeTimers();

  try {
    mockApi
      .mockResolvedValueOnce({
        items: [
          {
            submissionId: crypto.randomUUID(),
            version: 2,
            code: 'print(input())',
            timeLimitMs: 2000,
            tests: [
              {
                testId: crypto.randomUUID(),
                input: '42\n',
              },
            ],
          },
        ],
        remaining: 0,
        sandbox: false,
      })
      .mockResolvedValueOnce({
        stored: 1,
        gradingJobsQueued: 1,
      });

    const runner = createFakeRunner();

    vi.spyOn(runner, 'run').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, LIMITS.runnerReadyMs + 1);
      });

      return [
        {
          stdout: '42\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
          durationMs: 1,
        },
      ];
    });

    vi.mocked(useRunner).mockReturnValue(runner);

    render(<HiddenTestCheck examId={examId} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('0 of 1')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIMITS.runnerReadyMs - 1);
    });

    expect(screen.queryByText('Still checking this submission. Keep this page open.')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(screen.getByText('Still checking this submission. Keep this page open.')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(screen.getByText('Hidden-test check complete.')).toBeTruthy();

    expect(screen.queryByText('Still checking this submission. Keep this page open.')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('shows an error and stops when the runner fails', async () => {
  mockApi.mockResolvedValueOnce({
    items: [
      {
        submissionId: crypto.randomUUID(),
        version: 2,
        code: 'print(input())',
        timeLimitMs: 2000,
        tests: [
          {
            testId: crypto.randomUUID(),
            input: '42\n',
          },
        ],
      },
    ],
    remaining: 0,
    sandbox: false,
  });

  const runner = createFakeRunner();

  vi.spyOn(runner, 'run').mockRejectedValueOnce(new Error('Pyodide failed to load'));

  vi.mocked(useRunner).mockReturnValue(runner);

  const onDone = vi.fn();
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

  try {
    render(<HiddenTestCheck examId={examId} onDone={onDone} />);

    await screen.findByText('Hidden-test check stopped. Reopen this page to continue.');

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();

    expect(screen.queryByText('Hidden-test check complete.')).toBeNull();

    expect(consoleError).toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
  }
});

it('does not submit results after unmounting', async () => {
  vi.useFakeTimers();

  try {
    mockApi.mockResolvedValueOnce({
      items: [
        {
          submissionId: crypto.randomUUID(),
          version: 2,
          code: 'print(input())',
          timeLimitMs: 2000,
          tests: [
            {
              testId: crypto.randomUUID(),
              input: '42\n',
            },
          ],
        },
      ],
      remaining: 0,
      sandbox: false,
    });

    const runner = createFakeRunner();

    const run = vi.spyOn(runner, 'run').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 1000);
      });

      return [
        {
          stdout: '42\n',
          stderr: '',
          exitCode: 0,
          timedOut: false,
          durationMs: 1,
        },
      ];
    });

    vi.mocked(useRunner).mockReturnValue(runner);

    const onDone = vi.fn();

    const { unmount } = render(<HiddenTestCheck examId={examId} onDone={onDone} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(run).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(api).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it('shows the progress and why it stopped', async () => {
  const item = {
    submissionId: crypto.randomUUID(),
    version: 2,
    code: 'print(input())',
    timeLimitMs: 2000,
    tests: [],
  };

  mockApi
    .mockResolvedValueOnce({ items: [item], remaining: 2, sandbox: false })
    .mockResolvedValueOnce({ stored: 1, gradingJobsQueued: 1 })
    .mockRejectedValueOnce(new NetworkError('offline'));

  vi.spyOn(console, 'error').mockImplementationOnce(() => {});

  const { rerender } = render(<HiddenTestCheck examId={examId} />);

  expect((await screen.findByRole('alert')).textContent).toContain(i18n.t('common.networkError'));

  expect(screen.getByText('1 of 3')).toBeTruthy();

  mockApi.mockReturnValueOnce(new Promise(() => {}));

  await act(async () => rerender(<HiddenTestCheck examId={crypto.randomUUID()} />));

  expect(screen.queryByRole('alert')).toBeNull();
});

it('starts again for another exam, not for another onDone', async () => {
  mockApi.mockResolvedValueOnce({ items: [], remaining: 0, sandbox: false });

  const [first, latest] = [vi.fn(), vi.fn()];
  const other = crypto.randomUUID();

  const { rerender } = render(<HiddenTestCheck examId={examId} onDone={first} />);

  rerender(<HiddenTestCheck examId={examId} onDone={latest} />);

  await screen.findByText('Hidden-test check complete.');

  expect(api).toHaveBeenCalledTimes(1);
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);

  mockApi.mockReturnValueOnce(new Promise(() => {}));

  await act(async () => rerender(<HiddenTestCheck examId={other} onDone={latest} />));

  expect(api).toHaveBeenLastCalledWith('recheck.next', {
    params: { examId: other },
  });

  expect(screen.queryByText('Hidden-test check complete.')).toBeNull();
});

it('says the server is checking while the sandbox has the exam, and clears it after', async () => {
  vi.useFakeTimers();
  const sandboxText =
    'The server is checking these submissions. Keep this page open: it takes over if the server stops.';

  try {
    mockApi
      .mockResolvedValueOnce({ items: [], remaining: 3, sandbox: true })
      .mockResolvedValueOnce({ items: [], remaining: 0, sandbox: false });
    const runner = createFakeRunner();
    const run = vi.spyOn(runner, 'run');
    vi.mocked(useRunner).mockReturnValue(runner);

    render(<HiddenTestCheck examId={examId} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(sandboxText)).toBeTruthy();
    // done stays 0 and the total shrinks while the server checks, so no counter
    expect(screen.queryByText('0 of 3')).toBeNull();
    expect(screen.queryByText('Hidden-test check complete.')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIMITS.pollIntervalMs);
    });
    expect(screen.queryByText(sandboxText)).toBeNull();
    expect(screen.getByText('Hidden-test check complete.')).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('drops the server line when the check stops, and for the next exam', async () => {
  vi.useFakeTimers();
  const sandboxText =
    'The server is checking these submissions. Keep this page open: it takes over if the server stops.';
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

  try {
    mockApi
      .mockResolvedValueOnce({ items: [], remaining: 3, sandbox: true })
      .mockRejectedValueOnce(new NetworkError())
      .mockResolvedValueOnce({ items: [], remaining: 3, sandbox: true })
      .mockReturnValueOnce(new Promise(() => {}));

    render(<HiddenTestCheck examId={examId} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(sandboxText)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIMITS.pollIntervalMs);
    });
    expect(
      screen.getByText('Hidden-test check stopped. Reopen this page to continue.'),
    ).toBeTruthy();
    expect(screen.queryByText(sandboxText)).toBeNull();
    cleanup();

    const { rerender } = render(<HiddenTestCheck examId={examId} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(sandboxText)).toBeTruthy();

    rerender(<HiddenTestCheck examId={crypto.randomUUID()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByText(sandboxText)).toBeNull();
  } finally {
    consoleError.mockRestore();
    vi.useRealTimers();
  }
});

it("tells the runner the submission's language", async () => {
  const test = { testId: crypto.randomUUID(), input: 'CREATE TABLE t(a);' };
  const item = {
    submissionId: crypto.randomUUID(),
    version: 1,
    code: 'SELECT 1',
    timeLimitMs: 2000,
  };
  mockApi
    .mockResolvedValueOnce({
      items: [{ ...item, language: 'sql', tests: [test] }],
      remaining: 0,
      sandbox: false,
    })
    .mockResolvedValueOnce({ stored: 1, gradingJobsQueued: 1 });
  const runner = createFakeRunner();
  const run = vi.spyOn(runner, 'run');
  vi.mocked(useRunner).mockReturnValue(runner);

  render(<HiddenTestCheck examId={examId} />);
  await screen.findByText('Hidden-test check complete.');

  expect(run).toHaveBeenCalledWith('SELECT 1', [test.input], 2000, 'sql');
});
