import {
  DEFAULT_SETTINGS,
  LIMITS,
  MyResults,
  RecheckBatch,
  Receipt,
  type ExamContent,
} from '@codemark/contracts';
import { buildStudentView } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { examMembers, examVersions, exams, scoreRecords } from '../src/db/schema';
import { clock } from '../src/platform/clock';
import { runCron, signIn } from './client';

// ADR2-7: an accepted late submission joins the next hidden-test check batch and is graded, before
// and after the release; after it, its scores reach the student when the professor confirms them.

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;
const CLOSED = T0 + 2 * HOUR;

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let ana: Client;
beforeAll(async () => {
  [professor, ana] = await Promise.all([signIn('professor'), signIn('student1')]);
});
afterEach(() => clock.set(null));

const hidden = { id: crypto.randomUUID(), input: '5\n', expectedOutput: '5\n' };
const taskId = crypto.randomUUID();
const content: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      id: taskId,
      title: 'Echo',
      instructions: 'Print the input.',
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria: [
        { id: crypto.randomUUID(), name: 'Runs', description: '', maxPoints: 2, kind: 'runs' },
        { id: crypto.randomUUID(), name: 'Reads', description: '', maxPoints: 1, kind: 'ai' },
      ],
      tests: [{ ...hidden, visibility: 'hidden' }],
    },
  ],
};

/** A published exam, open from T0 to T0 + 1 hour and closed since, with Ana as its student. */
async function makeExam() {
  const examId = crypto.randomUUID();
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'Late work',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: T0 + HOUR,
      closedAt: T0 + HOUR + LIMITS.graceMs,
      phase: 'published',
      settings: DEFAULT_SETTINGS,
      draft: content,
      currentVersion: 1,
      createdBy: professor.me.id,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examMembers).values([
      { examId, userId: professor.me.id, role: 'professor', enrolmentNo: null, joinedAt: T0 },
      { examId, userId: ana.me.id, role: 'student', enrolmentNo: '63240001', joinedAt: T0 },
    ]),
    db.insert(examVersions).values({
      examId,
      version: 1,
      snapshot: content,
      studentView: buildStudentView(content),
      note: '',
      createdAt: T0 - HOUR,
    }),
  ]);
  return examId;
}

async function ok(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`${res.url} answered ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Ana submits after the closing: the receipt says late, and the decision is pending. */
async function submitLate(examId: string): Promise<string> {
  const receipt = Receipt.parse(
    await ok(
      await ana.request('POST', `/exams/${examId}/tasks/${taskId}/submissions`, {
        code: 'print(input())',
        version: 1,
        retryKey: crypto.randomUUID(),
      }),
    ),
  );
  expect(receipt.late).toBe(true);
  return receipt.submissionId;
}

const nextBatch = async (examId: string) =>
  RecheckBatch.parse(await ok(await professor.request('GET', `/exams/${examId}/recheck`)));

/** The professor's browser checks the batch: the output matches the hidden test. */
async function check(examId: string, submissionId: string) {
  expect(
    await ok(
      await professor.request('POST', `/exams/${examId}/recheck`, {
        results: [
          {
            submissionId,
            version: 1,
            outputs: [
              {
                testId: hidden.id,
                stdout: '5\n',
                stderr: '',
                exitCode: 0,
                timedOut: false,
                durationMs: 3,
              },
            ],
          },
        ],
      }),
    ),
  ).toEqual({ stored: 1, gradingJobsQueued: 1 });
}

const recordsOf = (submissionId: string) =>
  db
    .select({ state: scoreRecords.state, points: scoreRecords.points })
    .from(scoreRecords)
    .where(eq(scoreRecords.submissionId, submissionId));

/** Accepts, checks, grades with the AI fake and confirms Ana's late submission. */
async function acceptCheckGradeConfirm(
  examId: string,
  submissionId: string,
  whileSuggested?: () => Promise<void>,
) {
  expect(await nextBatch(examId)).toEqual({ items: [], remaining: 0, sandbox: false }); // pending: not counted
  await ok(
    await professor.request('POST', `/submissions/${submissionId}/late-decision`, {
      decision: 'accepted',
    }),
  );
  expect(await nextBatch(examId)).toEqual({
    items: [
      {
        submissionId,
        version: 1,
        code: 'print(input())',
        timeLimitMs: LIMITS.timeLimitMs.default,
        tests: [{ testId: hidden.id, input: hidden.input }],
      },
    ],
    remaining: 0,
    sandbox: false,
  });
  await check(examId, submissionId);

  await runCron(); // the grading job
  const graded = await recordsOf(submissionId);
  expect(graded).toHaveLength(2);
  expect(graded.every((r) => r.state === 'suggested')).toBe(true);
  await whileSuggested?.();

  await ok(await professor.request('POST', `/submissions/${submissionId}/confirm-all`));
  expect((await recordsOf(submissionId)).every((r) => r.state === 'confirmed')).toBe(true);
}

const resultsOf = async (examId: string) =>
  MyResults.parse(await ok(await ana.request('GET', `/exams/${examId}/my-results`)));

/** Ana sees the check and the confirmed suggestions: 2 from the tests, 1 from the AI fake. */
async function expectReleased(examId: string) {
  const results = await resultsOf(examId);
  expect(results.released).toBe(true);
  expect(results.tasks[0]!.check).toEqual({ passed: 1, total: 1 });
  expect(results.tasks[0]!.criteria.map((c) => [c.name, c.points, c.reason])).toEqual([
    ['Runs', 2, ''],
    ['Reads', 1, 'Fake grader: all hidden tests passed.'],
  ]);
}

describe('an accepted late submission (ADR2-7)', () => {
  it('is checked and graded before the release, and its scores reach the student with it', async () => {
    clock.set(CLOSED);
    const examId = await makeExam();
    const submissionId = await submitLate(examId);

    await acceptCheckGradeConfirm(examId, submissionId);
    // Confirmed, but not released yet: Ana sees nothing.
    expect(await resultsOf(examId)).toMatchObject({ released: false, tasks: [] });
    await ok(await professor.request('POST', `/exams/${examId}/release`));

    await expectReleased(examId);
  });

  it('is checked and graded after the release, and its scores reach the student once confirmed', async () => {
    clock.set(CLOSED);
    const examId = await makeExam();
    const submissionId = await submitLate(examId);
    // Released while the late submission waits: it isn't counted, so nothing holds the release.
    await ok(await professor.request('POST', `/exams/${examId}/release`));
    expect((await resultsOf(examId)).tasks[0]!.check).toBeNull();

    await acceptCheckGradeConfirm(examId, submissionId, async () => {
      // Released and graded, but not confirmed: Ana sees the check and no suggested points (ADR-003).
      const results = await resultsOf(examId);
      expect(results.tasks[0]!.check).toEqual({ passed: 1, total: 1 });
      expect(results.tasks[0]!.criteria.map((c) => [c.name, c.points, c.reason])).toEqual([
        ['Runs', null, null],
        ['Reads', null, null],
      ]);
      expect(results.total).toBe(0);
    });

    await expectReleased(examId);
  });
});
