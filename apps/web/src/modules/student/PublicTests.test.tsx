// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  it('shows text as a quoted string and numbers bare, in the editor colours', () => {
    const values = { ...task.publicTests[0]!, input: 'Ana, na!\n', expectedOutput: 'True\n' };
    const empty = { ...task.publicTests[1]!, input: '1 2\n', expectedOutput: '' };
    render(<PublicTests task={{ ...task, publicTests: [values, empty] }} code="" />);

    // rgb of PYTHON_COLOURS.string and .number
    expect(screen.getByText('"Ana, na!"').style.color).toBe('rgb(23, 102, 63)');
    expect(screen.getByText('True').style.color).toBe('rgb(138, 75, 0)');
    expect(screen.getByText('1 2').style.color).toBe('rgb(138, 75, 0)');
    expect(screen.getByText('""')).toBeTruthy();
  });

  it('escapes a text that has both quote marks', () => {
    const values = { ...task.publicTests[0]!, input: `say "it's"`, expectedOutput: 'a "b"' };
    render(<PublicTests task={{ ...task, publicTests: [values] }} code="" />);

    expect(screen.getByText(`"say \\"it's\\""`)).toBeTruthy();
    expect(screen.getByText(`'a "b"'`)).toBeTruthy();
  });

  it('displays individual passed and failed results', async () => {
    render(<PublicTests task={task} code="print(input())" />);

    fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

    expect(await screen.findByText('Passed')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getAllByText('Actual output:')).toHaveLength(2);

    const [first, second] = screen.getAllByRole('article');

    expect(within(first!).getByText('Passed')).toBeTruthy();
    expect(within(second!).getByText('Failed')).toBeTruthy();
    expect(within(second!).getAllByText('10')).toHaveLength(2);
  });

  it('displays the note and public tests before running', () => {
    render(<PublicTests task={task} code="" />);

    expect(screen.getByText('Public test results do not decide your grade.')).toBeTruthy();

    expect(screen.getByText('Test 1')).toBeTruthy();
    expect(screen.getByText('Test 2')).toBeTruthy();
    expect(screen.queryByText('Passed')).toBeNull();
    expect(screen.queryByText('Failed')).toBeNull();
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

    expect(screen.queryByText('The code or the task has changed. Run the tests again.')).toBeNull();

    rerender(<PublicTests task={task} code="print(0)" />);

    expect(screen.getByText('The code or the task has changed. Run the tests again.')).toBeTruthy();
  });

  it('clears previous results and errors between runs', async () => {
    const runner = createFakeRunner();
    const results = await runner.run(
      'print(input())',
      task.publicTests.map((test) => test.input),
      task.timeLimitMs,
    );

    vi.spyOn(runner, 'run')
      .mockResolvedValueOnce(results)
      .mockRejectedValueOnce(new Error('Runner failed'))
      .mockResolvedValueOnce(results);

    vi.mocked(useRunner).mockReturnValue(runner);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      render(<PublicTests task={task} code="print(input())" />);

      fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

      await screen.findByText('Passed');
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

      expect((await screen.findByRole('alert')).textContent).toBe(
        'Something went wrong. Try again.',
      );

      expect(screen.queryByText('Passed')).toBeNull();
      expect(screen.queryByText('Failed')).toBeNull();
      expect(screen.queryByText('Actual output:')).toBeNull();
      expect(consoleError).toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

      await screen.findByText('Passed');

      expect(screen.queryByRole('alert')).toBeNull();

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
  expect(screen.queryByText('Actual output:')).toBeNull();
  expect(screen.getByText('The code or the task has changed. Run the tests again.')).toBeTruthy();
});

it('warns when the task changes while public tests are running', async () => {
  const runner = createFakeRunner();
  const results = await runner.run(
    'print(input())',
    task.publicTests.map((test) => test.input),
    task.timeLimitMs,
  );

  let finish!: () => void;

  vi.spyOn(runner, 'run').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(results);
      }),
  );

  vi.mocked(useRunner).mockReturnValue(runner);

  const { rerender } = render(<PublicTests task={task} code="print(input())" />);

  fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

  rerender(<PublicTests task={{ ...task, instructions: 'Fixed typo' }} code="print(input())" />);

  await act(async () => {
    finish();
  });

  expect(screen.getByText('The code or the task has changed. Run the tests again.')).toBeTruthy();

  expect(screen.queryByText('Passed')).toBeNull();
  expect(screen.queryByText('Failed')).toBeNull();
  expect(screen.queryByText('Actual output:')).toBeNull();
});

it('says in the test results that the program crashed, not only in the program output', async () => {
  const runner = createFakeRunner();
  vi.spyOn(runner, 'run').mockResolvedValueOnce([
    {
      stdout: '',
      stderr: 'NameError: name x is not defined',
      exitCode: 1,
      timedOut: false,
      durationMs: 5,
    },
  ]);
  vi.mocked(useRunner).mockReturnValue(runner);
  render(<PublicTests task={{ ...task, publicTests: [task.publicTests[0]!] }} code="print(x)" />);

  fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

  expect(
    await screen.findByText(
      'The program stopped with an error. The details are in the Program output tab.',
    ),
  ).toBeTruthy();
});

it('goes by the exit code, not the error output, to say that the program crashed', async () => {
  const runner = createFakeRunner();
  vi.spyOn(runner, 'run').mockResolvedValueOnce([
    { stdout: '41\n', stderr: 'debug', exitCode: 0, timedOut: false, durationMs: 5 },
    { stdout: '20\n', stderr: '', exitCode: 2, timedOut: false, durationMs: 5 },
  ]);
  vi.mocked(useRunner).mockReturnValue(runner);
  render(<PublicTests task={task} code="print(41)" />);

  fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

  await screen.findAllByText('Failed');
  const crashed = 'The program stopped with an error. The details are in the Program output tab.';
  const [wrongAnswer, exited] = screen.getAllByRole('article');
  expect(within(wrongAnswer!).queryByText(crashed)).toBeNull();
  expect(within(exited!).getByText(crashed)).toBeTruthy();
});

it('displays timeout and exit code for individual results', async () => {
  const runner = createFakeRunner();

  vi.spyOn(runner, 'run').mockResolvedValueOnce([
    {
      stdout: '',
      stderr: '',
      exitCode: 1,
      timedOut: true,
      durationMs: 2000,
    },
    {
      stdout: '20\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      durationMs: 5,
    },
  ]);

  vi.mocked(useRunner).mockReturnValue(runner);

  render(<PublicTests task={task} code="print(input())" />);

  fireEvent.click(screen.getByRole('button', { name: 'Run public tests' }));

  await screen.findByText('Passed');
  // in the test results too, or the timeout would look like an empty output
  expect(within(screen.getAllByRole('article')[0]!).getByText('Time limit exceeded')).toBeTruthy();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Program output' }));

  const [first, second] = screen.getAllByRole('article');

  expect(screen.getAllByText('Time limit exceeded')).toHaveLength(1);
  expect(within(first!).getByText('Time limit exceeded')).toBeTruthy();
  expect(within(first!).getByText('Exit code: 1')).toBeTruthy();

  expect(within(second!).queryByText('Time limit exceeded')).toBeNull();
  expect(within(second!).getByText('Exit code: 0')).toBeTruthy();
});
