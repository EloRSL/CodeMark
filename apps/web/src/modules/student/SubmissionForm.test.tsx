// @vitest-environment jsdom
import type { Receipt } from '@codemark/contracts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import '../../i18n';
import { submitCode } from './submitCode';
import { SubmitCode } from './SubmissionForm';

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
  code: 'print(42)',
  onSubmitted: vi.fn(),
};

beforeEach(async () => {
  vi.resetAllMocks();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SubmissionForm', () => {
  it('does not submit when confirmation is cancelled', () => {
    vi.mocked(window.confirm).mockReturnValue(false);

    render(<SubmitCode {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    expect(window.confirm).toHaveBeenCalled();
    expect(submitCode).not.toHaveBeenCalled();
  });

  it('submits the current code after confirmation', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);

    render(<SubmitCode {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    await screen.findByRole('button', {
      name: 'Submit for grading',
    });

    expect(submitCode).toHaveBeenCalledWith(examId, taskId, 1, 'print(42)', expect.any(Function));

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
  });

  it('displays the receipt in Ljubljana time', () => {
    render(<SubmitCode {...props} receipt={receipt} />);

    expect(screen.getByText('Submitted at 16:00')).toBeTruthy();
    expect(screen.getByText(receipt.submissionId)).toBeTruthy();
    expect(screen.getByText(receipt.sha256)).toBeTruthy();
  });

  it('disables the button while submitting', async () => {
    vi.mocked(submitCode).mockResolvedValueOnce(receipt);

    render(<SubmitCode {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Submitting...',
      }).disabled,
    ).toBe(true);

    await screen.findByRole('button', {
      name: 'Submit for grading',
    });
  });

  it('displays an error when submission fails', async () => {
    vi.mocked(submitCode).mockRejectedValueOnce(new Error('Submission failed'));

    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<SubmitCode {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(props.onSubmitted).not.toHaveBeenCalled();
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

    fireEvent.click(screen.getByRole('button', { name: 'Submit for grading' }));

    expect(screen.getByText('Connection lost. Retrying submission...')).toBeTruthy();

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Submitting...',
      }).disabled,
    ).toBe(true);

    await act(async () => {
      finish(receipt);
    });

    expect(screen.queryByText('Connection lost. Retrying submission...')).toBeNull();

    expect(props.onSubmitted).toHaveBeenCalledWith(receipt);
  });
});
