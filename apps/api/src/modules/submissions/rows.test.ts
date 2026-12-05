import { afterEach, describe, it } from 'vitest';
import { expectRowsGrowth, T0 } from '../../../test/rows';
import { clock } from '../../platform/clock';

afterEach(() => clock.set(null));

describe('rows read as the exam grows (CAP-8)', () => {
  it("student1's submissions.mine doesn't grow with the class", async () => {
    clock.set(T0 + 600_000);
    await expectRowsGrowth({
      user: 'student1',
      growth: 'none',
      path: (exam) => `/exams/${exam.examId}/my-submissions`,
    });
  });
});
