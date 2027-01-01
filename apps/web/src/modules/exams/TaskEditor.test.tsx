// @vitest-environment jsdom
import { LIMITS, type Task } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { TaskEditor, type TimeUnit } from './TaskEditor';

afterEach(cleanup);

const id = () => crypto.randomUUID();
const criterion = { name: 'Correctness', description: '', maxPoints: 1, kind: 'ai' as const };
const testCase = { visibility: 'public' as const, input: '', expectedOutput: '' };
const base: Task = {
  id: id(),
  title: 'Task',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [{ ...criterion, id: id() }],
  tests: [],
};
const nothing = () => undefined;
const points = (maxPoints: number) => ({ criteria: [{ ...criterion, id: id(), maxPoints }] });
const publicTests = (count: number) =>
  Array.from({ length: count }, () => ({ ...testCase, id: id() }));
const hiddenTests = (count: number) =>
  publicTests(count).map((test) => ({ ...test, visibility: 'hidden' as const }));
const { timeLimitMs } = LIMITS;

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

function renderTask(
  patch: Partial<Task>,
  timeUnit: TimeUnit = 'milliseconds',
  onChange: (task: Task) => void = nothing,
  props: Partial<ComponentProps<typeof TaskEditor>> = {},
) {
  render(
    <TaskEditor
      task={{ ...base, ...patch }}
      timeUnit={timeUnit}
      onTimeUnitChange={nothing}
      onChange={onChange}
      languageLocked={false}
      readOnly={false}
      {...props}
    />,
  );
}

/** The error next to each field with this label, in row order; an input is linked to it. */
function errorsNextTo(label: string) {
  return screen
    .getAllByText(label)
    .filter((title) => title.closest('[data-slot=field]')) // not the column headings of the tests
    .map((title) => {
      const field = title.closest('[data-slot=field]')!;
      const error = field.querySelector('[role=alert]');
      const input = field.querySelector('input, textarea');
      if (input) expect(input.getAttribute('aria-describedby')).toBe(error?.id ?? null);
      return error?.textContent ?? null;
    });
}

describe('TaskEditor limits', () => {
  it.each([
    ['taskTitle', 'maxlength', '200'],
    ['instructions', 'maxlength', '10000'],
    ['tips', 'maxlength', '10000'],
    ['criterionName', 'maxlength', '200'],
    ['criterionDescription', 'maxlength', '2000'],
    ['criterionPoints', 'max', '100'],
    ['criterionPoints', 'min', '0.5'],
  ] as const)("sets the contract's limit on %s", (field, attribute, limit) => {
    renderTask({});
    const input = screen.getByLabelText(i18n.t(`exams.fields.${field}`));
    expect(input.getAttribute(attribute)).toBe(limit);
  });

  it.each([
    ['milliseconds', String(timeLimitMs.min), String(timeLimitMs.max)],
    ['seconds', String(timeLimitMs.min / 1000), String(timeLimitMs.max / 1000)],
  ] as const)('sets the run time limits in %s', (unit, min, max) => {
    renderTask({}, unit);
    const input = screen.getByLabelText(i18n.t('exams.fields.solvingTime'));
    expect([input.getAttribute('min'), input.getAttribute('max')]).toEqual([min, max]);
  });
});

describe("TaskEditor's language", () => {
  const card = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
  const note = () => i18n.t('exams.languageNote');
  const group = () => screen.getByRole('group', { name: i18n.t('exams.fields.language') });

  it('starts as Python, and a Python task stores no language', () => {
    const onChange = vi.fn();
    renderTask({}, 'milliseconds', onChange);
    expect([card('Python').checked, card('SQL').checked]).toEqual([true, false]);
    fireEvent.click(card('SQL'));
    expect(onChange).toHaveBeenLastCalledWith({ ...base, language: 'sql' });
    cleanup();
    renderTask({ language: 'sql' }, 'milliseconds', onChange);
    expect([card('Python').checked, card('SQL').checked]).toEqual([false, true]);
    fireEvent.click(card('Python'));
    expect(onChange.mock.lastCall![0].language).toBeUndefined();
  });

  it('says what the tests of an SQL or a JavaScript task look like', () => {
    renderTask({ language: 'sql' });
    expect(screen.getByText(i18n.t('exams.testsHint.sql'))).toBeTruthy();
    cleanup();
    renderTask({ language: 'javascript' });
    expect(screen.getByText(i18n.t('exams.testsHint.javascript'))).toBeTruthy();
    cleanup();
    renderTask({});
    expect(screen.queryByText(/CREATE TABLE|readline/)).toBeNull();
  });

  it('is locked on a published task, and says why', () => {
    const described = () =>
      document.getElementById(group().getAttribute('aria-describedby')!)?.textContent;
    renderTask({}, 'milliseconds', nothing, { languageLocked: true });
    expect(group()).toHaveProperty('disabled', true);
    expect(described()).toBe(i18n.t('exams.languageLocked'));
    cleanup();
    renderTask({});
    expect(group()).toHaveProperty('disabled', false);
    expect(described()).toBe(note());
  });
});

describe('TaskEditor run time limit', () => {
  it('shows 2000 ms as 2.000 s and sends 2500 ms for 2.5 s', () => {
    const onChange = vi.fn();
    renderTask({ timeLimitMs: 2000 }, 'seconds', onChange);
    const input = screen.getByLabelText<HTMLInputElement>(i18n.t('exams.fields.solvingTime'));
    expect(input.value).toBe('2.000');
    fireEvent.change(input, { target: { value: '2.5' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...base, timeLimitMs: 2500 });
    cleanup();
    renderTask({}, 'milliseconds', onChange);
    const inMs = screen.getByLabelText<HTMLInputElement>(i18n.t('exams.fields.solvingTime'));
    expect(inMs.value).toBe('2000');
    fireEvent.change(inMs, { target: { value: '2500' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...base, timeLimitMs: 2500 });
  });
});

describe('TaskEditor number fields', () => {
  /** The browser reports "" after "2.", so a page that made it 0 would turn "2.5" into 5. */
  function typeHalf(label: string, unit: TimeUnit, before: string) {
    function Page() {
      const [task, setTask] = useState(base);
      return (
        <TaskEditor
          task={task}
          timeUnit={unit}
          onTimeUnitChange={nothing}
          onChange={setTask}
          languageLocked={false}
          readOnly={false}
        />
      );
    }
    render(<Page />);
    const input = screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(input, { target: { value: before } });
    expect(input.value).toBe(before);
    fireEvent.change(input, { target: { value: '' } });
    return input.value;
  }

  it('keep "2." while the points are half typed', () => {
    expect(typeHalf(i18n.t('exams.fields.criterionPoints'), 'milliseconds', '2')).toBe('');
  });

  it('keep "3." while the run time limit is half typed in seconds', () => {
    expect(typeHalf(i18n.t('exams.fields.solvingTime'), 'seconds', '3')).toBe('');
  });
});

describe('TaskEditor edits', () => {
  const criteria: Task['criteria'] = [
    { id: id(), name: 'Correctness', description: 'Right answers', maxPoints: 2, kind: 'ai' },
    { id: id(), name: 'Runs', description: 'No crash', maxPoints: 1.5, kind: 'runs' },
  ];
  const tests: Task['tests'] = [
    { id: id(), visibility: 'public', input: '1\n', expectedOutput: '2\n' },
    { id: id(), visibility: 'hidden', input: '3\n', expectedOutput: '4\n' },
  ];

  it('changes only the criterion that was edited', () => {
    const onChange = vi.fn();
    renderTask({ criteria, tests }, 'milliseconds', onChange);
    const names = screen.getAllByLabelText<HTMLInputElement>(i18n.t('exams.fields.criterionName'));
    expect(names.map((input) => input.value)).toEqual(['Correctness', 'Runs']);
    fireEvent.change(names[1]!, { target: { value: 'Speed' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...base,
      criteria: [criteria[0], { ...criteria[1], name: 'Speed' }],
      tests,
    });
  });

  it("names a new criterion in the professor's language", async () => {
    const onChange = vi.fn();
    renderTask({ criteria }, 'milliseconds', onChange);
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj merilo' }));
    expect(onChange.mock.lastCall?.[0].criteria.at(-1)).toMatchObject({ name: 'Pravilnost' });
    cleanup();
    await i18n.changeLanguage('en');
    renderTask({ criteria }, 'milliseconds', onChange);
    fireEvent.click(screen.getByRole('button', { name: 'Add criterion' }));
    expect(onChange.mock.lastCall?.[0].criteria.at(-1)).toMatchObject({ name: 'Correctness' });
  });

  it('removes only the test or the criterion that was chosen', () => {
    const onChange = vi.fn();
    renderTask({ criteria, tests }, 'milliseconds', onChange);
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('exams.removeTest') })[1]!);
    expect(onChange).toHaveBeenLastCalledWith({ ...base, criteria, tests: [tests[0]] });
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('exams.removeCriterion') })[0]!);
    expect(onChange).toHaveBeenLastCalledWith({ ...base, criteria: [criteria[1]], tests });
  });

  it('tells the rows apart: each test and each criterion is a group with its number', () => {
    renderTask({ criteria, tests });
    const valueIn = (group: string, label: string) =>
      within(screen.getByRole('group', { name: group })).getByLabelText<HTMLInputElement>(label)
        .value;
    const [input, name] = [i18n.t('exams.fields.testInput'), i18n.t('exams.fields.criterionName')];
    expect(['Test 1', 'Test 2'].map((group) => valueIn(group, input))).toEqual(['1\n', '3\n']);
    expect(['Merilo 1', 'Merilo 2'].map((group) => valueIn(group, name))).toEqual([
      'Correctness',
      'Runs',
    ]);
  });

  it('leaves the focus on the next row when one goes away, and on Add after the last', () => {
    function Editor() {
      const [task, setTask] = useState<Task>({ ...base, criteria, tests });
      return (
        <TaskEditor
          task={task}
          timeUnit="milliseconds"
          onTimeUnitChange={nothing}
          onChange={setTask}
          languageLocked={false}
          readOnly={false}
        />
      );
    }
    render(<Editor />);
    const remove = (label: 'exams.removeTest' | 'exams.removeCriterion', index: number) =>
      fireEvent.click(screen.getAllByRole('button', { name: i18n.t(label) })[index]!);

    remove('exams.removeTest', 0);
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Test 1' }));
    remove('exams.removeTest', 0);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: i18n.t('exams.addTest') }),
    );
    remove('exams.removeCriterion', 1);
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Merilo 1' }));
  });

  it('formats the selected instructions with the toolbar', () => {
    const onChange = vi.fn();
    renderTask({ instructions: 'one two' }, 'milliseconds', onChange);
    const field = screen.getByLabelText<HTMLTextAreaElement>(i18n.t('exams.fields.instructions'));
    field.setSelectionRange(4, 7);
    const toolbar = screen.getByRole('toolbar', { name: /Navodila/ });
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Ležeče' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...base, instructions: 'one *two*' });
  });

  it('changes only the test that was edited', () => {
    const onChange = vi.fn();
    renderTask({ criteria, tests }, 'milliseconds', onChange);
    const outputs = screen.getAllByLabelText<HTMLTextAreaElement>(
      i18n.t('exams.fields.testOutput'),
    );
    expect(outputs.map((input) => input.value)).toEqual(['2\n', '4\n']);
    fireEvent.change(outputs[1]!, { target: { value: '5\n' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...base,
      criteria,
      tests: [tests[0], { ...tests[1], expectedOutput: '5\n' }],
    });
  });
});

describe('the height of a test', () => {
  // jsdom has no layout: 20 px a line, and the text wraps on a narrow window
  let perLine = 20;
  beforeEach(() => {
    perLine = 20;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this as HTMLTextAreaElement).value.split('\n').length * perLine;
    });
  });
  afterEach(() => void vi.restoreAllMocks());
  const input = () => screen.getByLabelText<HTMLTextAreaElement>(i18n.t('exams.fields.testInput'));
  const show = (text: string) => renderTask({ tests: [{ ...testCase, id: id(), input: text }] });

  it('leaves out the last newline until the box is used, and never shrinks on blur', () => {
    show('1\n2\n');
    expect([input().style.height, input().value]).toEqual(['40px', '1\n2\n']);
    input().focus();
    expect(input().style.height).toBe('60px');
    input().blur(); // a smaller box would move the button under the mouse, and lose the click
    expect(input().style.height).toBe('60px');
  });

  it('keeps a long text where it was scrolled', () => {
    show('1\n'.repeat(500));
    // jsdom has no layout: a browser scrolls to the start when the box is as high as its text
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => {
      input().scrollTop = 0;
      return 10_000;
    });
    input().scrollTop = 500;
    input().focus();
    expect(input().scrollTop).toBe(500);
  });

  it('fits again on a narrower window, and scrolls a long text', () => {
    show('1');
    perLine = 40;
    fireEvent(window, new Event('resize'));
    expect([input().style.height, input().style.overflowY]).toEqual(['40px', 'hidden']);
    cleanup();
    show('1\n'.repeat(500));
    expect([input().style.height, input().style.overflowY]).toEqual(['256px', 'auto']);
  });
});

describe('TaskEditor validation messages', () => {
  it('shows each criterion error only next to its own criterion and field', () => {
    renderTask({
      criteria: [
        { ...criterion, id: id() },
        { ...criterion, id: id(), name: '', maxPoints: 101, description: 'x'.repeat(2001) },
      ],
    });
    expect(errorsNextTo('Ime merila')).toEqual([null, 'Polje je obvezno.']);
    expect(errorsNextTo('Največ točk')).toEqual([null, 'Največ 100.']);
    expect(errorsNextTo('Opis')).toEqual([null, 'Največ 2000 znakov.']);
  });

  it('shows each test error only next to its own test and field', () => {
    const tooLong = 'x'.repeat(LIMITS.testIoBytes + 1);
    renderTask({
      tests: [
        { ...testCase, id: id() },
        { ...testCase, id: id(), input: tooLong },
        { ...testCase, id: id(), expectedOutput: tooLong },
      ],
    });
    expect(errorsNextTo(i18n.t('exams.fields.testInput'))).toEqual([
      null,
      'Največ 8 KB besedila.',
      null,
    ]);
    expect(errorsNextTo(i18n.t('exams.fields.testOutput'))).toEqual([
      null,
      null,
      'Največ 8 KB besedila.',
    ]);
  });

  it('shows text errors next to instructions, tips and starter code', () => {
    renderTask({
      instructions: 'x'.repeat(10001),
      starterCode: 'x'.repeat(LIMITS.codeBytes + 1),
    });
    expect(errorsNextTo('Navodila')).toEqual(['Največ 10000 znakov.']);
    expect(errorsNextTo('Namigi')).toEqual([null]);
    expect(errorsNextTo('Začetna koda')).toEqual(['Največ 100 KB besedila.']);
    cleanup();
    renderTask({ tips: 'x'.repeat(10001) });
    expect(errorsNextTo('Navodila')).toEqual([null]);
    expect(errorsNextTo('Namigi')).toEqual(['Največ 10000 znakov.']);
  });

  it.each([
    [
      { title: 'x'.repeat(201) },
      'taskTitle' as const,
      'Največ 200 znakov.',
      'Use at most 200 characters.',
    ],
    [
      { timeLimitMs: timeLimitMs.min - 1 },
      'solvingTime' as const,
      `Časovna omejitev izvajanja testa mora biti najmanj ${timeLimitMs.min} ms.`,
      `The run time limit must be at least ${timeLimitMs.min} milliseconds.`,
    ],
    [
      { timeLimitMs: timeLimitMs.max + 1 },
      'solvingTime' as const,
      `Časovna omejitev izvajanja testa mora biti največ ${timeLimitMs.max} ms.`,
      `The run time limit must be at most ${timeLimitMs.max} milliseconds.`,
    ],
    [
      { starterCode: 'x'.repeat(LIMITS.codeBytes + 1) },
      'starterCode' as const,
      'Največ 100 KB besedila.',
      'Use at most 100 KB of text.',
    ],
    [
      { tests: [{ ...testCase, id: id(), expectedOutput: 'x'.repeat(LIMITS.testIoBytes + 1) }] },
      'testOutput' as const,
      'Največ 8 KB besedila.',
      'Use at most 8 KB of text.',
    ],
    [points(0), 'criterionPoints' as const, 'Več kot 0.', 'More than 0.'],
    [points(101), 'criterionPoints' as const, 'Največ 100.', 'At most 100.'],
    [points(0.3), 'criterionPoints' as const, 'V korakih po 0,5.', 'Use increments of 0.5.'],
  ])('states the limit next to the field in both languages (%#)', async (patch, field, sl, en) => {
    for (const [language, text] of [
      ['sl', sl],
      ['en', en],
    ] as const) {
      await i18n.changeLanguage(language);
      renderTask(patch);
      expect(errorsNextTo(i18n.t(`exams.fields.${field}`))).toEqual([text]);
      cleanup();
    }
  });

  it.each([
    [
      { tests: publicTests(LIMITS.publicTestsPerTask + 1) },
      `Največ ${LIMITS.publicTestsPerTask} javnih testov.`,
      `Use at most ${LIMITS.publicTestsPerTask} public tests.`,
    ],
    [
      { tests: hiddenTests(LIMITS.hiddenTestsPerTask + 1) },
      `Največ ${LIMITS.hiddenTestsPerTask} skritih testov.`,
      `Use at most ${LIMITS.hiddenTestsPerTask} hidden tests.`,
    ],
    [
      {
        criteria: [
          { ...criterion, id: id(), kind: 'runs' as const },
          { ...criterion, id: id(), kind: 'runs' as const },
        ],
        tests: hiddenTests(1),
      },
      'Dovoljeno je samo eno merilo Iz testov.',
      'Only one From tests criterion is allowed.',
    ],
  ])('shows the task-level limit in both languages (%#)', async (patch, sl, en) => {
    for (const [language, text] of [
      ['sl', sl],
      ['en', en],
    ] as const) {
      await i18n.changeLanguage(language);
      renderTask(patch);
      expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
  });
});
