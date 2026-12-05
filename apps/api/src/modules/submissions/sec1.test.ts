import { env } from 'cloudflare:workers';
import {
  ApiErrorBody,
  ExamForStudent,
  LIMITS,
  Receipt,
  type ExamContent,
} from '@codemark/contracts';
import { expectNoHiddenData } from '@codemark/core';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { signIn } from '../../../test/client';
import { createDb } from '../../db/client';
import { examMembers, exams } from '../../db/schema';
import { clock } from '../../platform/clock';

// SEC-1: no response to a student from exams.get (#13), submissions.create (#20) or
// submissions.mine (#21) contains a hidden test's input or expected output, in any exam state.

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const MIN = 60000;

afterEach(() => clock.set(null));

/** Version 1, and version 2 with changed hidden tests and a second task. */
function contents(): [ExamContent, ExamContent] {
  const taskId = crypto.randomUUID();
  const task = (tests: [string, string, string][]) => ({
    id: taskId,
    title: 'Sum of digits',
    instructions: 'Read an integer n and print the sum of its digits.',
    tips: '`abs()` helps.',
    starterCode: 'n = int(input())\n',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [
      {
        id: crypto.randomUUID(),
        name: 'Runs',
        description: '',
        maxPoints: 3,
        kind: 'runs' as const,
      },
    ],
    tests: tests.map(([visibility, input, expectedOutput]) => ({
      id: crypto.randomUUID(),
      visibility: visibility as 'public' | 'hidden',
      input,
      expectedOutput,
    })),
  });
  const v1: ExamContent = {
    schemaVersion: 1,
    tasks: [
      task([
        ['public', '123\n', '6\n'],
        ['hidden', 'hidden-input-one\n', 'hidden-output-one\n'],
        ['hidden', '-45\n', '9\n'],
      ]),
    ],
  };
  const v2: ExamContent = {
    schemaVersion: 1,
    tasks: [
      task([
        ['public', '123\n', '6\n'],
        ['hidden', 'hidden-input-two\n', 'hidden-output-two\n'],
      ]),
      {
        ...task([['hidden', 'second task input\n', 'second task output\n']]),
        id: crypto.randomUUID(),
        title: 'Second',
      },
    ],
  };
  return [v1, v2];
}

describe('SEC-1 for exams.get, submissions.create and submissions.mine', () => {
  it('sends a student no hidden input or expected output in any state', async () => {
    const professor = await signIn('professor');
    const student = await signIn('student2');
    const [v1, v2] = contents();
    const taskId = v1.tasks[0]!.id;

    clock.set(T0 - 2 * 3600000);
    const created = await professor.request('POST', '/exams', {
      title: 'SEC-1',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 60 * MIN).toISOString(),
      practice: false,
    });
    const examId = ((await created.json()) as { id: string }).id;
    await db
      .insert(examMembers)
      .values({
        examId,
        userId: student.me.id,
        role: 'student',
        enrolmentNo: '63240002',
        joinedAt: T0,
      })
      .run();
    expect((await professor.request('PUT', `/exams/${examId}/draft`, v1)).status).toBe(200);

    /** Every student response is checked against both versions. */
    const studentSees = async (res: Response) => {
      const json: unknown = await res.json();
      expectNoHiddenData(json, v1);
      expectNoHiddenData(json, v2);
      return json;
    };
    const getAsStudent = async () => {
      const res = await student.request('GET', `/exams/${examId}`);
      expect(res.status).toBe(200);
      return ExamForStudent.parse(await studentSees(res));
    };
    const submit = async (version: number) => {
      const res = await student.request('POST', `/exams/${examId}/tasks/${taskId}/submissions`, {
        code: 'n = int(input())\nprint(n)\n',
        version,
        retryKey: crypto.randomUUID(),
      });
      return { status: res.status, json: await studentSees(res) };
    };
    const receiptOf = async (version: number) => Receipt.parse((await submit(version)).json);
    const refusedWith = async (version: number) => {
      const { status, json } = await submit(version);
      return { status, code: ApiErrorBody.parse(json).error.code };
    };
    const mine = async () => {
      const res = await student.request('GET', `/exams/${examId}/my-submissions`);
      expect(res.status).toBe(200);
      return studentSees(res);
    };

    // The fixture is effective: the professor's own response holds the hidden data.
    const professorJson: unknown = await (
      await professor.request('GET', `/exams/${examId}`)
    ).json();
    expect(() => expectNoHiddenData(professorJson, v1)).toThrow('SEC-1');

    // Draft: no view; submitting is refused.
    expect((await getAsStudent()).exam.state).toBe('draft');
    expect(await refusedWith(1)).toEqual({ status: 409, code: 'EXAM_NOT_OPEN' });

    // Scheduled.
    expect((await professor.request('POST', `/exams/${examId}/publish`)).status).toBe(200);
    expect((await getAsStudent()).view).toBeNull();
    expect(await refusedWith(1)).toEqual({ status: 409, code: 'EXAM_NOT_OPEN' });

    // Open at version 1, then at version 2.
    clock.set(T0 + MIN);
    expect((await getAsStudent()).view?.tasks[0]?.hiddenTestCount).toBe(2);
    await receiptOf(1);
    expect((await professor.request('PUT', `/exams/${examId}/draft`, v2)).status).toBe(200);
    const versioned = await professor.request('POST', `/exams/${examId}/versions`, {
      note: 'More tests',
    });
    expect(versioned.status).toBe(200);
    expect((await getAsStudent()).view?.tasks).toHaveLength(2);
    await receiptOf(2);
    await mine();

    // Closed: a late submission.
    clock.set(T0 + 62 * MIN);
    expect((await getAsStudent()).exam.state).toBe('closed');
    expect((await receiptOf(2)).late).toBe(true);

    // Released: submitting is refused, the receipts stay.
    await db
      .update(exams)
      .set({ phase: 'released', closedAt: T0 + 61 * MIN, releasedAt: T0 + 90 * MIN })
      .where(eq(exams.id, examId));
    clock.set(T0 + 120 * MIN);
    expect((await getAsStudent()).exam.state).toBe('released');
    expect(await refusedWith(2)).toEqual({ status: 409, code: 'EXAM_CLOSED' });
    expect(await mine()).toMatchObject({ receipts: { length: 3 } });
  });
});
