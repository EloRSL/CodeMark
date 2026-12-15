// @vitest-environment jsdom
import { LIMITS, type Task } from '@codemark/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import i18n from 'i18next';
import { TaskEditor } from './TaskEditor';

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

function renderTask(patch: Partial<Task>) {
  render(
    <TaskEditor
      task={{ ...base, ...patch }}
      number={1}
      timeUnit="milliseconds"
      onTimeUnitChange={nothing}
      onChange={nothing}
      onRemove={nothing}
    />,
  );
}

/** The error next to each field with this label, in row order. */
function errorsNextTo(label: string) {
  return screen
    .getAllByText(label)
    .map((span) => span.parentElement?.querySelector('.text-red-700')?.textContent ?? null);
}

describe('TaskEditor limits', () => {
  it.each([
    ['taskTitle', 'maxlength', '200'],
    ['instructions', 'maxlength', '10000'],
    ['tips', 'maxlength', '10000'],
    ['criterionName', 'maxlength', '200'],
    ['criterionDescription', 'maxlength', '2000'],
    ['criterionPoints', 'max', '100'],
  ] as const)("sets the contract's limit on %s", (field, attribute, limit) => {
    renderTask({});
    const input = screen.getByLabelText(i18n.t(`exams.fields.${field}`));
    expect(input.getAttribute(attribute)).toBe(limit);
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
    expect(errorsNextTo('Vhod preizkusa')).toEqual([null, 'Največ 8 KB besedila.', null]);
    expect(errorsNextTo('Pričakovani izhod')).toEqual([null, null, 'Največ 8 KB besedila.']);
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
      `Čas reševanja mora biti najmanj ${timeLimitMs.min} ms.`,
      `The time limit must be at least ${timeLimitMs.min} milliseconds.`,
    ],
    [
      { timeLimitMs: timeLimitMs.max + 1 },
      'solvingTime' as const,
      `Čas reševanja mora biti največ ${timeLimitMs.max} ms.`,
      `The time limit must be at most ${timeLimitMs.max} milliseconds.`,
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
      `Največ ${LIMITS.publicTestsPerTask} javnih preizkusov.`,
      `Use at most ${LIMITS.publicTestsPerTask} public tests.`,
    ],
    [
      { tests: hiddenTests(LIMITS.hiddenTestsPerTask + 1) },
      `Največ ${LIMITS.hiddenTestsPerTask} skritih preizkusov.`,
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
      'Dovoljeno je samo eno merilo Izvajanje testov.',
      'Only one runs criterion is allowed.',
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
