// @vitest-environment jsdom
import type { Receipt } from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import '../../i18n';
import { submitCode } from './submitCode';
import { SubmitCode } from './SubmissionForm';
import { ApiClientError, NetworkError } from '@/lib/api';
import { sha256Hex } from '@codemark/core';

vi.mock('./submitCode', () => ({
  submitCode: vi.fn(),
}));

const examId = crypto.randomUUID();
const taskId = crypto.randomUUID();

const receipt: Receipt = {
  submissionId: crypto.randomUUID(),
  taskId,
  version: 1,
  sha256: 'a'.repeat(64),
  arrivedAt: '2026-12-08T15:00:00.000Z',
  late: false,
};

const props = {
  examId,
  taskId,
  version: 1,
  timeIsUp: false,
  code: 'print(42)',
  onSubmitted: vi.fn(),
};

function ask() {
  fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));
  return within(screen.getByRole('dialog'));
}

function submit() {
  fireEvent.click(ask().getByRole('button', { name: 'Submit for grading' }));
}

async function submitted() {
  const dialog = await screen.findByRole('dialog', { name: 'Submitted at 16:00' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('SubmissionForm', () => {
  it('does not submit when confirmation is cancelled', () => {
    render(<SubmitCode {...props} />);

    const dialog = ask();
    expect(
      dialog.getByText('You can submit it again until the exam ends. The last submission counts.'),
    ).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(submitCode).not.toHaveBeenCalled();
  });
  it('warns when time is up but still allows submission', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);

    render(<SubmitCode {...props} timeIsUp={true} />);

    const dialog = ask();
    expect(dialog.getByText('Time is up. Your submission may be marked late.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Submit for grading' }));

    await submitted();

    expect(submitCode).toHaveBeenCalledWith(examId, taskId, 1, 'print(42)', expect.any(Function));

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
  });
  it('submits the current code after confirmation', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);

    render(<SubmitCode {...props} version={3} />);

    submit();

    await submitted();

    expect(submitCode).toHaveBeenCalledWith(examId, taskId, 3, 'print(42)', expect.any(Function));

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
  });

  it('does not show the receipt dialog later when the panel was off screen', async () => {
    let finish: (value: Receipt) => void = () => {};
    vi.mocked(submitCode).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { rerender } = render(<SubmitCode {...props} />);

    submit();
    rerender(<SubmitCode {...props} disabled offScreen />);
    await act(async () => finish(receipt));
    rerender(<SubmitCode {...props} />);

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the receipt that arrives while new submissions are held back', async () => {
    let finish: (value: Receipt) => void = () => {};
    vi.mocked(submitCode).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { rerender } = render(<SubmitCode {...props} />);

    submit();
    rerender(<SubmitCode {...props} disabled />);
    await act(async () => finish(receipt));

    expect(screen.getByRole('dialog', { name: 'Submitted at 16:00' })).toBeTruthy();
  });

  it('puts the focus back on the submit button when a submission fails', async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(submitCode).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SubmitCode {...props} />);

    submit();
    // the confirm dialog gives its focus to a button that is disabled by now
    // past the dialog's own, delayed, attempt to focus it
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(document.activeElement).toBe(document.body);
    await act(async () => fail(new NetworkError()));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Submit for grading' }));
  });

  it('puts the focus back on the submit button when the receipt is closed', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);
    render(<SubmitCode {...props} />);

    submit();
    await submitted();

    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Submit for grading' }),
      ),
    );
  });

  it('displays the receipt in Ljubljana time, and opens its codes', async () => {
    vi.stubEnv('TZ', 'UTC');
    render(<SubmitCode {...props} receipt={receipt} />);

    expect(screen.getByText('Submitted at 16:00')).toBeTruthy();
    const open = screen.getByRole('button', { name: 'Receipt' });
    fireEvent.click(open);
    const dialog = within(screen.getByRole('dialog', { name: 'Submitted at 16:00' }));
    expect(dialog.getByText(receipt.submissionId)).toBeTruthy();
    expect(dialog.getByText(receipt.sha256)).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(document.activeElement).toBe(open));
  });

  it('disables the button while submitting', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);

    render(<SubmitCode {...props} />);

    submit();

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Submitting …',
      }).disabled,
    ).toBe(true);

    await submitted();
  });

  it('displays the API error and clears it on a new submission', async () => {
    vi.mocked(submitCode)
      .mockRejectedValueOnce(new ApiClientError('LIMIT_EXCEEDED', 422, 'Submission limit exceeded'))
      .mockResolvedValueOnce(receipt);

    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<SubmitCode {...props} />);

    submit();

    expect((await screen.findByRole('alert')).textContent).toBe('A limit has been reached.');
    expect(props.onSubmitted).not.toHaveBeenCalled();

    submit();

    expect(screen.queryByRole('alert')).toBeNull();

    await submitted();

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a message while retrying the submission', async () => {
    let finish!: (value: Receipt) => void;

    vi.mocked(submitCode).mockImplementationOnce((_examId, _taskId, _version, _code, onRetry) => {
      onRetry?.();

      return new Promise<Receipt>((resolve) => {
        finish = resolve;
      });
    });

    render(<SubmitCode {...props} />);

    submit();

    expect(screen.getByText('Connection lost. Retrying submission …')).toBeTruthy();

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Submitting …',
      }).disabled,
    ).toBe(true);

    await act(async () => {
      finish(receipt);
    });

    expect(screen.queryByText('Connection lost. Retrying submission …')).toBeNull();

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
  });

  it('clears the retry message and enables the button after a network failure', async () => {
    vi.mocked(submitCode).mockImplementationOnce(
      async (_examId, _taskId, _version, _code, onRetry) => {
        onRetry?.();
        throw new NetworkError('Connection lost');
      },
    );

    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<SubmitCode {...props} />);

    submit();

    expect((await screen.findByRole('alert')).textContent).toBe(
      "The server isn't answering. Check your connection and try again.",
    );

    expect(screen.queryByText('Connection lost. Retrying submission …')).toBeNull();

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Submit for grading',
      }).disabled,
    ).toBe(false);

    expect(props.onSubmitted).not.toHaveBeenCalled();
  });
  it('does not warn before the first submission', () => {
    render(<SubmitCode {...props} />);

    expect(screen.queryByText('Unsubmitted changes')).toBeNull();
  });
  it('shows an error when the code hash cannot be calculated', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(new Error('Hash failed'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<SubmitCode {...props} receipt={receipt} />);

    expect(await screen.findByText('Could not check for unsubmitted changes.')).toBeTruthy();

    expect(screen.queryByText('Unsubmitted changes')).toBeNull();
  });
  it('keeps the previous warning while calculating a new hash', async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(props.code));

    const latestReceipt = {
      ...receipt,
      sha256: await sha256Hex(props.code),
    };

    const { rerender } = render(<SubmitCode {...props} receipt={latestReceipt} code="print(43)" />);

    expect(await screen.findByText('Unsubmitted changes')).toBeTruthy();

    let finish!: (value: ArrayBuffer) => void;

    vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          finish = resolve;
        }),
    );

    rerender(<SubmitCode {...props} receipt={latestReceipt} />);

    expect(screen.getByText('Unsubmitted changes')).toBeTruthy();
    await act(async () => {
      finish(digest);
    });

    expect(screen.queryByText('Unsubmitted changes')).toBeNull();
  });
  it('ignores an outdated code hash', async () => {
    const latestReceipt = {
      ...receipt,
      sha256: await sha256Hex(props.code),
    };

    const oldDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(props.code));

    let finish!: (value: ArrayBuffer) => void;

    vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          finish = resolve;
        }),
    );

    const { rerender } = render(<SubmitCode {...props} receipt={latestReceipt} />);

    rerender(<SubmitCode {...props} receipt={latestReceipt} code="print(43)" />);

    expect(await screen.findByText('Unsubmitted changes')).toBeTruthy();

    await act(async () => {
      finish(oldDigest);
    });

    expect(screen.getByText('Unsubmitted changes')).toBeTruthy();
  });
  it('warns when the code differs from the latest receipt', async () => {
    const { rerender } = render(<SubmitCode {...props} receipt={receipt} />);

    expect(await screen.findByText('Unsubmitted changes')).toBeTruthy();

    const latestReceipt = {
      ...receipt,
      sha256: await sha256Hex(props.code),
    };

    rerender(<SubmitCode {...props} receipt={latestReceipt} />);

    expect(screen.queryByText('Unsubmitted changes')).toBeNull();

    rerender(<SubmitCode {...props} receipt={latestReceipt} code="print(43)" />);

    expect(await screen.findByText('Unsubmitted changes')).toBeTruthy();
  });
  it('marks a late receipt as submitted late', () => {
    render(<SubmitCode {...props} receipt={{ ...receipt, late: true }} />);

    expect(screen.getByText('Submitted late')).toBeTruthy();
  });

  it('does not mark an on-time receipt as late', () => {
    render(<SubmitCode {...props} receipt={receipt} />);

    expect(screen.queryByText('Submitted late')).toBeNull();
  });
});
