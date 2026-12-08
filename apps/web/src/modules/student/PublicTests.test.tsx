// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudentTask } from '@codemark/contracts';
import i18n from 'i18next';
import '../../i18n';
import { createFakeRunner } from '../../lib/runner/createFakeRunner';
import { useRunner } from '../../lib/runner/useRunner';
import { PublicTests } from './PublicTests';

vi.mock('../../lib/runner/useRunner', () => ({
  useRunner: vi.fn(),
}));

const task: StudentTask = {
  id: crypto.randomUUID(),
  title: 'Public tests',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [],
  hiddenTestCount: 2,
  publicTests: [
    {
      id: crypto.randomUUID(),
      input: '42\n',
      expectedOutput: '42\n',
    },
    {
      id: crypto.randomUUID(),
      input: '10\n',
      expectedOutput: '20\n',
    },
  ],
};

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(useRunner).mockReturnValue(createFakeRunner());
  await i18n.changeLanguage('en');
});

afterEach(cleanup);

describe('PublicTests', () => {
  it('displays the note and public tests before running', () => {
    render(<PublicTests task={task} code="" />);

    expect(screen.getByText('Public test results do not decide your grade.')).toBeTruthy();

    expect(screen.getByText('Test 1')).toBeTruthy();
    expect(screen.getByText('Test 2')).toBeTruthy();
    expect(screen.queryByText('Passed')).toBeNull();
    expect(screen.queryByText('Failed')).toBeNull();
  });

  it('displays individual passed and failed results', async () => {
    render(<PublicTests task={task} code="print(input())" />);

    fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

    expect(await screen.findByText('Passed')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getAllByText('Actual output')).toHaveLength(2);
  });

  it('disables the button while running', async () => {
    render(<PublicTests task={task} code="print(input())" />);

    fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Running public tests...',
    });

    expect(button.disabled).toBe(true);

    await screen.findByText('Passed');

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Run public tests',
      }).disabled,
    ).toBe(false);
  });

  it('disables running when there are no public tests', () => {
    render(<PublicTests task={{ ...task, publicTests: [] }} code="" />);

    expect(screen.getByText('This task has no public tests.')).toBeTruthy();

    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Run public tests',
      }).disabled,
    ).toBe(true);
  });

  it('warns when the code changes after running', async () => {
    const { rerender } = render(<PublicTests task={task} code="print(input())" />);

    fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

    await screen.findByText('Passed');

    rerender(<PublicTests task={task} code="print(0)" />);

    expect(screen.getByText('The code has changed. Run the tests again.')).toBeTruthy();
  });

  it('shows an error when the runner fails', async () => {
    const runner = createFakeRunner();

    vi.spyOn(runner, 'run').mockRejectedValueOnce(new Error('Runner failed'));

    vi.mocked(useRunner).mockReturnValue(runner);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      render(<PublicTests task={task} code="" />);

      fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.queryByText('Passed')).toBeNull();
      expect(consoleError).toHaveBeenCalled();

      expect(
        screen.getByRole<HTMLButtonElement>('button', {
          name: 'Run public tests',
        }).disabled,
      ).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });
});

it('does not display old results when the task changes', async () => {
  const { rerender } = render(<PublicTests task={task} code="print(input())" />);

  fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

  await screen.findByText('Passed');

  const changedTask: StudentTask = {
    ...task,
    publicTests: task.publicTests.map((test) => ({
      ...test,
      expectedOutput: 'different\n',
    })),
  };

  rerender(<PublicTests task={changedTask} code="print(input())" />);

  expect(screen.queryByText('Passed')).toBeNull();
  expect(screen.queryByText('Failed')).toBeNull();
  expect(screen.queryByText('Actual output')).toBeNull();
});
