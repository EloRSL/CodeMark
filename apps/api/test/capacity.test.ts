import { afterEach, describe, expect, it } from 'vitest';
import { clock } from '../src/platform/clock';
import { expectRowsGrowth, T0 } from './rows';

// CAP-8 for the endpoints in main that read an exam; each module tests its own new ones.
afterEach(() => clock.set(null));

const OPEN = T0 + 600_000;
const CLOSED = T0 + 2 * 3_600_000;

describe('rows read as the exam grows (CAP-8)', () => {
  it.each([
    ['student1', 'exams.status', (id: string) => `/exams/${id}/status`],
    ['student1', 'exams.get', (id: string) => `/exams/${id}`],
    ['professor', 'exams.get', (id: string) => `/exams/${id}`],
    ['student1', 'exams.list', () => '/exams'],
    ['professor', 'exams.list', () => '/exams'],
  ] as const)("%s's %s doesn't grow with the class", async (user, _, path) => {
    clock.set(OPEN);
    await expectRowsGrowth({ user, growth: 'none', path: (exam) => path(exam.examId) });
  });

  it("student1's submissions.create doesn't grow with the class", async () => {
    clock.set(OPEN);
    await expectRowsGrowth({
      user: 'student1',
      growth: 'none',
      method: 'POST',
      path: (exam) => `/exams/${exam.examId}/tasks/${exam.taskIds[0]}/submissions`,
      body: () => ({ code: 'print(1)', version: 1, retryKey: crypto.randomUUID() }),
    });
  });

  it('exams.gradesCsv grows at most linearly', async () => {
    clock.set(CLOSED);
    const rows = await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      closed: true,
      path: (exam) => `/exams/${exam.examId}/grades.csv`,
    });
    expect(rows.large).toBeGreaterThan(rows.small); // it does read every student
  });
});
