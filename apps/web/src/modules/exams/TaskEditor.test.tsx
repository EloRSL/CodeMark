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

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

function fieldErrors(
  patch: Partial<Task>,
  label: string,
  timeUnit: 'milliseconds' | 'seconds' = 'milliseconds',
) {
  render(
    <TaskEditor
      task={{ ...base, ...patch }}
      number={1}
      timeUnit={timeUnit}
      onTimeUnitChange={nothing}
      onChange={nothing}
      onRemove={nothing}
    />,
  );
  return screen
    .getAllByText(label)
    .map((span) => span.parentElement?.querySelector('.text-red-700')?.textContent ?? null);
}

describe('TaskEditor validation messages', () => {
  it('shows an error only next to the invalid criterion', () => {
    const criteria = [
      { ...criterion, id: id() },
      { ...criterion, id: id(), name: '' },
    ];
    expect(fieldErrors({ criteria }, 'Ime merila')).toEqual([null, 'Polje je obvezno.']);
  });

  it('shows text-length errors next to the correct test field', () => {
    const tests = [
      { ...testCase, id: id() },
      { ...testCase, id: id(), expectedOutput: 'x'.repeat(LIMITS.testIoBytes + 1) },
    ];
    expect(fieldErrors({ tests }, 'Pričakovani izhod')).toEqual([null, 'Besedilo je predolgo.']);
    cleanup();
    expect(fieldErrors({ tests }, 'Vhod preizkusa')).toEqual([null, null]);
  });

  it('shows field-specific limit details and the time unit', () => {
    expect(fieldErrors({ timeLimitMs: 500 }, 'Čas reševanja', 'seconds')).toEqual([
      'Čas reševanja mora biti najmanj 1000 ms.',
    ]);
    cleanup();
    expect(
      fieldErrors(
        {
          criteria: [{ ...base.criteria[0]!, description: 'x'.repeat(2001) }],
        },
        'Opis',
      ),
    ).toEqual(['Največ 2000 znakov.']);
  });

  it('states the maximum length for a task title', () => {
    expect(fieldErrors({ title: 'x'.repeat(201) }, 'Naslov naloge')).toEqual([
      'Največ 200 znakov.',
    ]);
  });

  it('interpolates numeric limits and increments', () => {
    expect(
      fieldErrors({ criteria: [{ ...base.criteria[0]!, maxPoints: 101 }] }, 'Največ točk'),
    ).toEqual(['Največ 100.']);
    cleanup();
    expect(
      fieldErrors({ criteria: [{ ...base.criteria[0]!, maxPoints: 0.3 }] }, 'Največ točk'),
    ).toEqual(['V korakih po 0,5.']);
  });

  it('shows the test-count limit from the contract', () => {
    const tests = Array.from({ length: LIMITS.publicTestsPerTask + 1 }, () => ({
      ...testCase,
      id: id(),
    }));
    render(
      <TaskEditor
        task={{ ...base, tests }}
        number={1}
        timeUnit="milliseconds"
        onTimeUnitChange={nothing}
        onChange={nothing}
        onRemove={nothing}
      />,
    );
    expect(screen.getByText(`Največ ${LIMITS.publicTestsPerTask} javnih preizkusov.`)).toBeTruthy();
  });
});
