import { env } from 'cloudflare:workers';
import {
  DEFAULT_SETTINGS,
  LIMITS,
  type ExamContent,
  type LateDecision,
  type StoredTestResult,
} from '@codemark/contracts';
import { buildStudentView } from '@codemark/core';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../../db/client';
import { examVersions, exams } from '../../db/schema';
import {
  getCheckResult,
  getCountedSubmissions,
  getSubmission,
  isCounted,
  submissionExamId,
} from './index';
import { hiddenResults, submissions } from './schema';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3600000;
const CLOSES = T0 + HOUR;
const LATE = CLOSES + LIMITS.graceMs;

function content(taskIds: string[]): ExamContent {
  return {
    schemaVersion: 1,
    tasks: taskIds.map((id) => ({
      id,
      title: 'Task',
      instructions: 'Print the input',
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria: [
        { id: crypto.randomUUID(), name: 'Runs', description: '', maxPoints: 3, kind: 'runs' },
      ],
      tests: [{ id: crypto.randomUUID(), visibility: 'hidden', input: '1', expectedOutput: '1' }],
    })),
  };
}

/** A closed exam whose versions hold these task IDs; the last version is the final one. */
async function makeExam(versions: string[][], practice = false) {
  const examId = crypto.randomUUID();
  await db.insert(exams).values({
    id: examId,
    title: 'Counted',
    joinCode: examId.slice(0, 9).toUpperCase(),
    opensAt: T0,
    closesAt: practice ? null : CLOSES,
    phase: 'published',
    practice,
    settings: DEFAULT_SETTINGS,
    draft: content(versions.at(-1)!),
    currentVersion: versions.length,
    closedAt: practice ? null : LATE,
    releasedAt: null,
    createdBy: crypto.randomUUID(),
    createdAt: T0 - HOUR,
    updatedAt: T0 - HOUR,
  });
  for (const [i, taskIds] of versions.entries()) {
    const snapshot = content(taskIds);
    await db.insert(examVersions).values({
      examId,
      version: i + 1,
      snapshot,
      studentView: buildStudentView(snapshot),
      note: '',
      createdAt: T0 - HOUR,
    });
  }
  return examId;
}

/** Inserts a submission; a late one arrives after the grace period with this decision. */
async function submit(
  examId: string,
  taskId: string,
  studentId: string,
  arrivedAt: number,
  lateDecision: LateDecision | null = null,
) {
  const id = crypto.randomUUID();
  await db.insert(submissions).values({
    id,
    examId,
    taskId,
    studentId,
    version: 1,
    code: `print(${arrivedAt})`,
    sha256: '0'.repeat(64),
    arrivedAt,
    late: lateDecision !== null,
    lateDecision,
    retryKey: crypto.randomUUID(),
  });
  return id;
}

/** Every submission of the exam must agree: isCounted is true exactly for the counted ones. */
async function expectCounted(examId: string, ids: string[]) {
  const counted = await getCountedSubmissions(db, examId);
  expect(counted.map((c) => c.submissionId)).toEqual(ids);
  const all = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.examId, examId));
  for (const { id } of all) expect(await isCounted(db, id), id).toBe(ids.includes(id));
  return counted;
}

const ana = crypto.randomUUID();
const bor = crypto.randomUUID();

describe('getCountedSubmissions and isCounted (S19)', () => {
  it("count each student's latest on-time submission of each task, oldest first", async () => {
    const [sum, vowels] = [crypto.randomUUID(), crypto.randomUUID()];
    const examId = await makeExam([[sum, vowels]]);
    await submit(examId, sum, ana, T0 + 1000);
    const anaSum = await submit(examId, sum, ana, T0 + 3000);
    const anaVowels = await submit(examId, vowels, ana, T0 + 2000);
    await submit(examId, sum, bor, T0 + 500);
    const borSum = await submit(examId, sum, bor, LATE - 1); // inside the grace period: on time

    expect(await expectCounted(examId, [anaVowels, anaSum, borSum])).toEqual([
      {
        submissionId: anaVowels,
        studentId: ana,
        taskId: vowels,
        arrivedAt: T0 + 2000,
        late: false,
      },
      { submissionId: anaSum, studentId: ana, taskId: sum, arrivedAt: T0 + 3000, late: false },
      { submissionId: borSum, studentId: bor, taskId: sum, arrivedAt: LATE - 1, late: false },
    ]);
  });

  it('count the latest accepted late submission over every on-time one', async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    await submit(examId, taskId, ana, T0 + 1000);
    await submit(examId, taskId, ana, LATE, 'accepted');
    const accepted = await submit(examId, taskId, ana, LATE + 1000, 'accepted');
    await submit(examId, taskId, ana, LATE + 2000, 'pending');
    await submit(examId, taskId, ana, LATE + 3000, 'rejected');

    const [counted] = await expectCounted(examId, [accepted]);
    expect(counted).toMatchObject({ late: true, arrivedAt: LATE + 1000 });

    // The rule puts an accepted late submission first, even before a later on-time one, which
    // the API can't store: data-model.md, "the latest accepted late submission if there is one".
    const other = await makeExam([[taskId]]);
    const late = await submit(other, taskId, bor, LATE, 'accepted');
    await submit(other, taskId, bor, LATE + 1000);
    await expectCounted(other, [late]);
  });

  it('never count a pending or rejected late submission', async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    const onTime = await submit(examId, taskId, ana, T0 + 1000);
    await submit(examId, taskId, ana, LATE, 'rejected');
    await submit(examId, taskId, ana, LATE + 1000, 'pending');
    await submit(examId, taskId, bor, LATE, 'pending');
    await submit(examId, taskId, bor, LATE + 1000, 'rejected');

    await expectCounted(examId, [onTime]);
  });

  it('leave out tasks missing from the final version', async () => {
    const [kept, removed] = [crypto.randomUUID(), crypto.randomUUID()];
    const examId = await makeExam([[kept, removed], [kept]]);
    const counted = await submit(examId, kept, ana, T0 + 1000);
    await submit(examId, removed, ana, T0 + 2000);
    await submit(examId, crypto.randomUUID(), ana, T0 + 3000);

    await expectCounted(examId, [counted]);
  });

  it('count nothing in a practice exam', async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]], true);
    await submit(examId, taskId, ana, T0 + 1000);

    await expectCounted(examId, []);
  });

  it('take the later insert of two arrivals in the same millisecond', async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    await submit(examId, taskId, ana, T0 + 1000);
    const later = await submit(examId, taskId, ana, T0 + 1000);

    await expectCounted(examId, [later]);
  });

  it("leave out other exams' submissions, even with the same task ID", async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    const otherExam = await makeExam([[taskId]]);
    const counted = await submit(examId, taskId, ana, T0 + 1000);
    const elsewhere = await submit(otherExam, taskId, ana, T0 + 2000);

    await expectCounted(examId, [counted]);
    await expectCounted(otherExam, [elsewhere]);
  });

  it("return only one student's counted submissions for a studentId", async () => {
    const [sum, vowels] = [crypto.randomUUID(), crypto.randomUUID()];
    const examId = await makeExam([[sum, vowels]]);
    await submit(examId, sum, ana, T0 + 1000);
    const anaSum = await submit(examId, sum, ana, T0 + 2000);
    const anaVowels = await submit(examId, vowels, ana, T0 + 3000);
    const borSum = await submit(examId, sum, bor, T0 + 4000);

    const ids = async (studentId: string) =>
      (await getCountedSubmissions(db, examId, studentId)).map((c) => c.submissionId);
    expect(await ids(ana)).toEqual([anaSum, anaVowels]);
    expect(await ids(bor)).toEqual([borSum]);
    expect(await ids(crypto.randomUUID())).toEqual([]);
  });

  it('isCounted is false for an unknown submission', async () => {
    expect(await isCounted(db, crypto.randomUUID())).toBe(false);
  });

  it('getCountedSubmissions returns nothing for an unknown exam', async () => {
    expect(await getCountedSubmissions(db, crypto.randomUUID())).toEqual([]);
  });
});

describe('an exam whose current version has no row (G21)', () => {
  async function examWithoutVersionRow() {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    const submissionId = await submit(examId, taskId, ana, T0 + 1000);
    await db.delete(examVersions).where(eq(examVersions.examId, examId));
    return { examId, submissionId, message: `Exam ${examId} has no row for its current version 1` };
  }

  it('getCountedSubmissions throws instead of counting nothing', async () => {
    const { examId, message } = await examWithoutVersionRow();
    await expect(getCountedSubmissions(db, examId)).rejects.toThrow(message);
    await expect(getCountedSubmissions(db, examId, ana)).rejects.toThrow(message);
  });

  it('isCounted throws instead of answering false', async () => {
    const { submissionId, message } = await examWithoutVersionRow();
    await expect(isCounted(db, submissionId)).rejects.toThrow(message);
  });
});

describe('getSubmission and submissionExamId', () => {
  it('return the stored submission and its exam', async () => {
    const taskId = crypto.randomUUID();
    const examId = await makeExam([[taskId]]);
    const id = await submit(examId, taskId, ana, LATE, 'pending');

    expect(await getSubmission(db, id)).toEqual({
      id,
      examId,
      taskId,
      studentId: ana,
      version: 1,
      code: `print(${LATE})`,
      sha256: '0'.repeat(64),
      arrivedAt: LATE,
      late: true,
      lateDecision: 'pending',
    });
    expect(await submissionExamId(db, id)).toBe(examId);
  });

  it('return null for an unknown submission', async () => {
    const unknown = crypto.randomUUID();
    expect(await getSubmission(db, unknown)).toBeNull();
    expect(await submissionExamId(db, unknown)).toBeNull();
  });
});

describe('getCheckResult', () => {
  const tests: StoredTestResult[] = [
    {
      testId: crypto.randomUUID(),
      passed: true,
      timedOut: false,
      exitCode: 0,
      stdout: '6\n',
      stderr: '',
      durationMs: 12,
    },
    {
      testId: crypto.randomUUID(),
      passed: false,
      timedOut: true,
      exitCode: -1,
      stdout: '',
      stderr: '',
      durationMs: 2000,
    },
  ];
  const store = (submissionId: string, results: unknown) =>
    db.insert(hiddenResults).values({
      submissionId,
      version: 2,
      results: results as StoredTestResult[],
      passed: 1,
      total: 2,
      checkedBy: crypto.randomUUID(),
      createdAt: LATE,
    });

  it('returns the stored check result', async () => {
    const submissionId = crypto.randomUUID();
    await store(submissionId, tests);
    expect(await getCheckResult(db, submissionId)).toEqual({
      version: 2,
      passed: 1,
      total: 2,
      tests,
    });
  });

  it('returns null for a submission without a check result', async () => {
    expect(await getCheckResult(db, crypto.randomUUID())).toBeNull();
  });

  it('throws when the stored results break their schema (DM-2)', async () => {
    const submissionId = crypto.randomUUID();
    await store(submissionId, [{ ...tests[0], passed: 'yes' }]);
    await expect(getCheckResult(db, submissionId)).rejects.toThrow();
  });
});
