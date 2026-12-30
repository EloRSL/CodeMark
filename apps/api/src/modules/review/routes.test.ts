import { env } from 'cloudflare:workers';
import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  ExamStatistics,
  LIMITS,
  MyResults,
  Uuid,
  ReviewQueue,
  ScoreRecord,
  SubmissionReview,
  type ExamContent,
  type LateDecision,
  type Task,
} from '@codemark/contracts';
import { buildStudentView, expectNoHiddenData, sha256Hex } from '@codemark/core';
import { and, asc, eq, getTableColumns, type Table } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth, type LoadExam } from '../../../test/rows';
import { app } from '../../app';
import { createDb, type BatchItem, type Db } from '../../db/client';
import {
  examMembers,
  examVersions,
  exams,
  gradingRounds,
  hiddenResults,
  notices,
  submissions,
  criterionAdjustments,
  taskAdjustments,
  users,
} from '../../db/schema';
import { clock } from '../../platform/clock';
import { adjustCriterion, adjustTask, getFinalVersion } from '../exams';
import { getCountedSubmissions } from '../submissions';
import { confirmAll as confirmAllScores, confirmScore } from './confirm';
import { getConfirmedScores, scoreRecordExamId, suggest } from './index';
import { releaseResults } from './release';
import { scoreHistory, scoreRecords } from './schema';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3600000;
const CLOSES = T0 + HOUR;
const CLOSED = CLOSES + LIMITS.graceMs;
const NOW = CLOSED + HOUR;
const RELEASED = CLOSED + 1000;
const iso = (ms: number) => new Date(ms).toISOString();

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let ana: Client;
let bor: Client;
let outsider: Client;

beforeAll(async () => {
  professor = await signIn('professor');
  ana = await signIn('student1');
  bor = await signIn('student2');
  outsider = await signIn('student3');
});
afterEach(() => clock.set(null));

/** A task with "Reads" (ai, 1), "Loop" (ai, 2) and "Runs" (runs, 3), and one hidden test. */
function makeTask(title = 'Sum of digits'): Task {
  return {
    id: crypto.randomUUID(),
    title,
    instructions: 'Print the sum of the digits.',
    tips: '',
    starterCode: '',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [
      { id: crypto.randomUUID(), name: 'Reads', description: '', maxPoints: 1, kind: 'ai' },
      { id: crypto.randomUUID(), name: 'Loop', description: '', maxPoints: 2, kind: 'ai' },
      { id: crypto.randomUUID(), name: 'Runs', description: '', maxPoints: 3, kind: 'runs' },
    ],
    tests: [
      { id: crypto.randomUUID(), visibility: 'public', input: '123\n', expectedOutput: '6\n' },
      {
        id: crypto.randomUUID(),
        visibility: 'hidden',
        input: 'SECRET-INPUT\n',
        expectedOutput: 'SECRET-OUTPUT\n',
      },
    ],
  };
}

/**
 * An exam with the professor, Ana (63240001) and Bor (63240002). `versions` holds each version's
 * tasks; the last is the final version. Closed by default; open, released or practice on request.
 */
async function makeExam(
  options: { versions?: Task[][]; state?: 'open' | 'closed' | 'released'; practice?: boolean } = {},
) {
  const versions = options.versions ?? [[makeTask()]];
  const state = options.state ?? 'closed';
  const practice = options.practice ?? false;
  const examId = crypto.randomUUID();
  const content = (tasks: Task[]): ExamContent => ({ schemaVersion: 1, tasks });
  await db.batch([
    db.insert(exams).values({
      id: examId,
      title: 'Review',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: practice ? null : CLOSES,
      phase: state === 'released' ? 'released' : 'published',
      practice,
      settings: DEFAULT_SETTINGS,
      draft: content(versions.at(-1)!),
      currentVersion: versions.length,
      closedAt: state === 'open' || practice ? null : CLOSED,
      releasedAt: state === 'released' ? RELEASED : null,
      createdBy: professor.me.id,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examMembers).values([
      { examId, userId: professor.me.id, role: 'professor', enrolmentNo: null, joinedAt: T0 },
      { examId, userId: ana.me.id, role: 'student', enrolmentNo: '63240001', joinedAt: T0 },
      { examId, userId: bor.me.id, role: 'student', enrolmentNo: '63240002', joinedAt: T0 },
    ]),
    ...versions.map((tasks, i) =>
      db.insert(examVersions).values({
        examId,
        version: i + 1,
        snapshot: content(tasks),
        studentView: buildStudentView(content(tasks)),
        note: '',
        createdAt: T0 - HOUR,
      }),
    ),
  ]);
  clock.set(state === 'open' ? T0 + 600000 : NOW);
  return { examId, tasks: versions.at(-1)! };
}

async function submit(
  examId: string,
  task: Task,
  studentId: string,
  options: { arrivedAt?: number; lateDecision?: LateDecision; code?: string } = {},
) {
  const id = crypto.randomUUID();
  const late = options.lateDecision !== undefined;
  await db.insert(submissions).values({
    id,
    examId,
    taskId: task.id,
    studentId,
    version: 1,
    code: options.code ?? 'n = int(input())\nprint(n)\n',
    // without a given code, a hash of its own, so that no two submissions are identical (S49)
    sha256:
      options.code === undefined ? id.replaceAll('-', '').repeat(2) : await sha256Hex(options.code),
    arrivedAt: options.arrivedAt ?? (late ? CLOSED + 1000 : T0 + 600000),
    late,
    lateDecision: options.lateDecision ?? null,
    retryKey: crypto.randomUUID(),
  });
  return id;
}

/** A stored check result with `passed` of `total` tests passing. */
async function check(submissionId: string, passed: number, total: number) {
  await db.insert(hiddenResults).values({
    submissionId,
    version: 1,
    results: Array.from({ length: total }, (_, i) => ({
      testId: crypto.randomUUID(),
      passed: i < passed,
      timedOut: false,
      exitCode: 0,
      stdout: 'STDOUT-MARK',
      stderr: '',
      durationMs: 10,
    })),
    passed,
    total,
    checkedBy: professor.me.id,
    createdAt: CLOSED,
  });
}

/** Suggestions for Reads, Loop and Runs, through suggest; null grades that criterion manually. */
async function grade(
  submissionId: string,
  task: Task,
  points: [number | null, number | null, number | null],
  at = CLOSED + 2000,
) {
  await suggest(
    db,
    {
      submissionId,
      aiRequestId: null,
      suggestions: task.criteria.map((criterion, i) => ({
        criterionId: criterion.id,
        suggestion:
          points[i] === null
            ? null
            : {
                points: points[i]!,
                reason: `Reason for ${criterion.name}.`,
                quotes: criterion.kind === 'ai' ? [{ line: 1, text: 'QUOTED-LINE' }] : [],
                source: criterion.kind === 'ai' ? ('ai' as const) : ('tests' as const),
                flagged: false,
              },
      })),
    },
    at,
  );
}

/** Grading rounds 1, 2, ... with points for Reads, Loop and Runs; null for a failed round (S46). */
async function rounds(
  submissionId: string,
  task: Task,
  points: ([number, number, number] | null)[],
) {
  await db.insert(gradingRounds).values(
    points.map((round, i) => ({
      id: crypto.randomUUID(),
      submissionId,
      round: i + 1,
      points: round && task.criteria.map((c, j) => ({ criterionId: c.id, points: round[j]! })),
      aiRequestId: null,
      createdAt: CLOSED + 2000 + i * 60000,
    })),
  );
}

const recordOf = async (submissionId: string, criterionId: string) =>
  (await db
    .select()
    .from(scoreRecords)
    .where(
      and(eq(scoreRecords.submissionId, submissionId), eq(scoreRecords.criterionId, criterionId)),
    )
    .get())!;
const historyOf = (scoreRecordId: string) =>
  db
    .select()
    .from(scoreHistory)
    .where(eq(scoreHistory.scoreRecordId, scoreRecordId))
    .orderBy(asc(scoreHistory.at));
const noticesOf = (examId: string) =>
  db.select().from(notices).where(eq(notices.examId, examId)).orderBy(asc(notices.id));

/** The db, but `meanwhile` runs just before each batch: a write that lands mid-request. */
const beforeBatch = (meanwhile: () => Promise<unknown>) =>
  new Proxy(db, {
    get: (target, key, receiver) =>
      key === 'batch'
        ? async (queries: Parameters<typeof db.batch>[0]) => {
            await meanwhile();
            return target.batch(queries);
          }
        : Reflect.get(target, key, receiver),
  });
const releasingFirst = (examId: string) =>
  beforeBatch(() => releaseResults(db, { examId, professorId: professor.me.id, now: NOW }));
const changed = {
  code: 'CONFLICT',
  message: 'The score changed while it was being confirmed; reload it',
};

async function errorOf(res: Response) {
  const body = ApiErrorBody.parse(await res.json());
  return {
    status: res.status,
    code: body.error.code,
    message: body.error.message,
    details: body.error.details,
  };
}

/** G15: signed out 401, not a member 404, the wrong role 403. */
async function expectAccessChecks(method: string, path: string, wrongRole: Client, body?: unknown) {
  const anonymous = await app.request(
    `/api${path}`,
    {
      method,
      headers: { Origin: env.APP_ORIGIN },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  expect(await errorOf(anonymous)).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  expect(await errorOf(await outsider.request(method, path, body))).toMatchObject({
    status: 404,
    code: 'NOT_FOUND',
  });
  expect(await errorOf(await wrongRole.request(method, path, body))).toMatchObject({
    status: 403,
    code: 'FORBIDDEN',
  });
}

describe('review.queue', () => {
  const queue = async (examId: string, query = '') => {
    const res = await professor.request('GET', `/exams/${examId}/review${query}`);
    expect(res.status).toBe(200);
    return ReviewQueue.parse(await res.json());
  };

  it('lists counted submissions by student, then task, with each filter', async () => {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    const { examId } = await makeExam({ versions: [[first, second]] });
    await submit(examId, first, ana.me.id, { arrivedAt: T0 + 1000 }); // not counted
    const anaFirst = await submit(examId, first, ana.me.id);
    const borFirst = await submit(examId, first, bor.me.id, { lateDecision: 'accepted' });
    const anaSecond = await submit(examId, second, ana.me.id);
    const borSecond = await submit(examId, second, bor.me.id);
    await submit(examId, second, bor.me.id, { lateDecision: 'pending' }); // not counted
    await check(anaFirst, 1, 1);
    await grade(anaFirst, first, [1, 2, 3]);
    await check(anaSecond, 0, 1);
    await grade(anaSecond, second, [0.5, null, 0]);
    await check(borSecond, 1, 1);
    await grade(borSecond, second, [1, 1, null]); // only "ai" criteria make it manual
    await db
      .update(scoreRecords)
      .set({ state: 'confirmed', points: 1, confirmedBy: professor.me.id, confirmedAt: NOW })
      .where(eq(scoreRecords.submissionId, borSecond));
    // One of Ana's three criteria confirmed isn't enough for the confirmed filter.
    await db
      .update(scoreRecords)
      .set({ state: 'confirmed', points: 1, confirmedBy: professor.me.id, confirmedAt: NOW })
      .where(
        and(
          eq(scoreRecords.submissionId, anaFirst),
          eq(scoreRecords.criterionId, first.criteria[0]!.id),
        ),
      );

    const all = await queue(examId, '?filter=all');
    expect(all.items).toEqual([
      {
        submissionId: anaFirst,
        taskId: first.id,
        studentName: 'Ana Novak',
        enrolmentNo: '63240001',
        late: false,
        checked: true,
        ai: 'done',
        confirmed: 1,
        criteria: 3,
        disagrees: false,
        rounds: 0,
        studentGraded: 0,
        studentTotal: 2,
        identical: 0,
        identicalTo: [],
      },
      expect.objectContaining({ submissionId: anaSecond, checked: true, ai: 'manual' }),
      expect.objectContaining({
        submissionId: borFirst,
        studentName: 'Bor Kranjc',
        late: true,
        checked: false,
        ai: 'waiting',
        confirmed: 0,
      }),
      expect.objectContaining({
        submissionId: borSecond,
        ai: 'done',
        confirmed: 3,
        studentGraded: 1,
        studentTotal: 2,
      }),
    ]);
    expect(all).toMatchObject({
      nextCursor: null,
      notChecked: 1,
      needsReview: 2,
      confirmed: 1,
      graded: 1,
      total: 4,
    });
    // After Ana's last task comes Bor's first, though its task position is lower.
    const afterAna = btoa(JSON.stringify({ t: 1, e: '63240001', s: anaSecond }));
    expect((await queue(examId, `?filter=all&cursor=${afterAna}`)).items).toEqual([
      expect.objectContaining({ submissionId: borFirst }),
      expect.objectContaining({ submissionId: borSecond }),
    ]);

    const ids = async (query: string) =>
      (await queue(examId, query)).items.map((i) => i.submissionId);
    expect(await ids('')).toEqual([anaFirst, anaSecond]); // needs-review is the default
    expect(await ids('?filter=not-checked')).toEqual([borFirst]);
    expect(await ids('?filter=confirmed')).toEqual([borSecond]);
    // the counts are of the whole exam, and of all the student's work, whatever the filter (rule 5)
    expect(await queue(examId, '?filter=not-checked')).toMatchObject({
      notChecked: 1,
      needsReview: 2,
      confirmed: 1,
      graded: 1,
      total: 4,
      items: [{ submissionId: borFirst, studentGraded: 1, studentTotal: 2 }],
    });

    // A new suggestion on a confirmed record puts the submission back into needs-review.
    await grade(borSecond, second, [1, 0, 3], NOW);
    expect(await ids('')).toEqual([anaFirst, anaSecond, borSecond]);
    expect(await ids('?filter=confirmed')).toEqual([]);
    expect(await queue(examId)).toMatchObject({ needsReview: 3, confirmed: 0, total: 4 });
  });

  it("pages through the queue with the cursor, also between a student's two tasks", async () => {
    const [task, secondTask] = [makeTask('First'), makeTask('Second')];
    const { examId } = await makeExam({ versions: [[task, secondTask]] });
    // The first student has one submission and the others two, so page 1 ends on a first task.
    const count = Math.floor(LIMITS.reviewPageSize / 2) + 1;
    const students = Array.from({ length: count }, (_, i) => ({
      id: crypto.randomUUID(),
      enrolmentNo: String(70000000 + i),
    }));
    // One statement per row: D1 allows at most 100 bound parameters per statement.
    const rows = students.flatMap(({ id, enrolmentNo }) => [
      db.insert(users).values({
        id,
        email: `${id}@example.com`,
        name: `Student ${enrolmentNo}`,
        role: 'student',
        createdAt: T0,
      }),
      db
        .insert(examMembers)
        .values({ examId, userId: id, role: 'student', enrolmentNo, joinedAt: T0 }),
    ]);
    await db.batch([rows[0]!, ...rows.slice(1)]);
    const ids: string[] = [];
    for (const [i, student] of students.entries()) {
      ids.push(await submit(examId, task, student.id));
      if (i > 0) ids.push(await submit(examId, secondTask, student.id));
    }

    const first = await queue(examId, '?filter=all');
    expect(first.items.map((i) => i.submissionId)).toEqual(ids.slice(0, LIMITS.reviewPageSize));
    expect(first.nextCursor).not.toBeNull();
    const second = await queue(examId, `?filter=all&cursor=${first.nextCursor}`);
    expect(second.items.map((i) => i.submissionId)).toEqual(ids.slice(LIMITS.reviewPageSize));
    expect(second.nextCursor).toBeNull();
    expect(second.notChecked).toBe(ids.length);

    for (const cursor of ['%%%', btoa('{"t":"0","e":null,"s":"x"}'), btoa('null')]) {
      const res = await professor.request('GET', `/exams/${examId}/review?cursor=${cursor}`);
      expect(await errorOf(res)).toMatchObject({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'The cursor is not one this endpoint returned',
      });
    }
  });

  it('lists a submission under needs-review only once it is checked', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const id = await submit(examId, task, ana.me.id);
    await grade(id, task, [1, 2, 3]); // records before the check result: not ready to review
    expect((await queue(examId)).items).toEqual([]);
    await check(id, 1, 1);
    expect((await queue(examId)).items.map((i) => i.submissionId)).toEqual([id]);
  });

  it('puts students without an enrolment number first, by submission ID', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const unnumbered = [crypto.randomUUID(), crypto.randomUUID()];
    const rows = unnumbered.flatMap((id) => [
      db.insert(users).values({
        id,
        email: `${id}@example.com`,
        name: 'No Number',
        role: 'student',
        createdAt: T0,
      }),
      db
        .insert(examMembers)
        .values({ examId, userId: id, role: 'student', enrolmentNo: null, joinedAt: T0 }),
    ]);
    await db.batch([rows[0]!, ...rows.slice(1)]);
    const withNumber = await submit(examId, task, ana.me.id, { arrivedAt: T0 + 1000 });
    const pair = [
      await submit(examId, task, unnumbered[0]!),
      await submit(examId, task, unnumbered[1]!),
    ];
    const [low, high] = pair.toSorted() as [string, string];
    // The higher ID arrives first, so the queue's own sort has to put them in order.
    await db
      .update(submissions)
      .set({ arrivedAt: T0 + 2000 })
      .where(eq(submissions.id, high));
    await db
      .update(submissions)
      .set({ arrivedAt: T0 + 3000 })
      .where(eq(submissions.id, low));

    const all = await queue(examId, '?filter=all');
    expect(all.items.map((i) => i.submissionId)).toEqual([low, high, withNumber]);
    // The page after the first of them: a cursor whose enrolment number is null.
    const cursor = btoa(JSON.stringify({ t: 0, e: null, s: low }));
    const after = await queue(examId, `?filter=all&cursor=${cursor}`);
    expect(after.items.map((i) => i.submissionId)).toEqual([high, withNumber]);
  });

  it('flags the items whose rounds disagree on an "ai" criterion, and counts the rounds (S46)', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const anaId = await submit(examId, task, ana.me.id);
    const borId = await submit(examId, task, bor.me.id);
    for (const id of [anaId, borId]) {
      await check(id, 1, 1);
      await grade(id, task, [1, 2, 3]);
    }
    // Ana: Reads 1 and 0, over its margin of 0.5. Bor: "ai" criteria within their margins, and a
    // failed round; Runs 3 and 0 doesn't count, because its points come from the tests.
    await rounds(anaId, task, [[1, 2, 3], [0, 2, 3], null]);
    await rounds(borId, task, [
      [1, 2, 3],
      [0.5, 1.5, 0],
    ]);
    expect(
      (await queue(examId, '?filter=all')).items.map((i) => [
        i.submissionId,
        i.disagrees,
        i.rounds,
      ]),
    ).toEqual([
      [anaId, true, 3],
      [borId, false, 2],
    ]);

    // One round, or rounds of another submission, are no disagreement.
    await db.delete(gradingRounds).where(eq(gradingRounds.submissionId, anaId));
    await rounds(anaId, task, [[0, 0, 0]]);
    expect((await queue(examId, '?filter=all')).items.map((i) => [i.disagrees, i.rounds])).toEqual([
      [false, 1],
      [false, 2],
    ]);
  });

  it('flags identical solutions to the same task, and names the first of them (S49)', async () => {
    const [first, second] = [
      { ...makeTask('First'), starterCode: 'n = 0\n' },
      { ...makeTask('Second'), starterCode: 'm = 0\n' }, // not empty, so empty code has its own check
    ];
    const { examId } = await makeExam({ versions: [[first, second]] });
    const others = Array.from({ length: LIMITS.identicalShown + 1 }, (_, i) => ({
      id: crypto.randomUUID(),
      enrolmentNo: String(70000000 + i),
      name: `Student ${i}`,
    }));
    const rows = others.flatMap(({ id, enrolmentNo, name }) => [
      db
        .insert(users)
        .values({ id, email: `${id}@example.com`, name, role: 'student', createdAt: T0 }),
      db
        .insert(examMembers)
        .values({ examId, userId: id, role: 'student', enrolmentNo, joinedAt: T0 }),
    ]);
    await db.batch([rows[0]!, ...rows.slice(1)]);

    const code = 'print(sum(map(int, input())))\n';
    // Ana's earlier version isn't counted, and her counted one differs by a space.
    await submit(examId, first, ana.me.id, { code, arrivedAt: T0 + 1000 });
    const anaFirst = await submit(examId, first, ana.me.id, { code: `${code} ` });
    const anaSecond = await submit(examId, second, ana.me.id, { code }); // another task
    const borFirst = await submit(examId, first, bor.me.id, { code });
    // Bor and one other left the second task empty.
    const borSecond = await submit(examId, second, bor.me.id, { code: '' });
    const same: string[] = [];
    for (const { id } of others) same.push(await submit(examId, first, id, { code }));
    const empty = await submit(examId, second, others[0]!.id, { code: '' });

    const flags = async (query = '?filter=all') =>
      new Map(
        (await queue(examId, query)).items.map((i) => [
          i.submissionId,
          [i.identical, i.identicalTo.map((o) => o.submissionId)],
        ]),
      );
    const all = await flags();
    for (const id of [anaFirst, anaSecond, borSecond, empty]) expect(all.get(id)).toEqual([0, []]);
    // Six others have Bor's code: all are counted, and the first five in queue order named.
    expect(all.get(borFirst)).toEqual([6, same.slice(0, 5)]);
    expect(all.get(same[0]!)).toEqual([6, [borFirst, ...same.slice(1, 5)]]);
    const [bors] = (await queue(examId, '?filter=all')).items.filter(
      (i) => i.submissionId === borFirst,
    );
    expect(bors!.identicalTo[0]).toEqual({ submissionId: same[0], studentName: 'Student 0' });

    // The others count whatever the filter: here only Bor's submission is checked.
    await check(borFirst, 1, 1);
    await grade(borFirst, first, [1, 2, 3]);
    expect([...(await flags('?filter=needs-review'))]).toEqual([[borFirst, [6, same.slice(0, 5)]]]);

    // Unchanged starter code is nobody's own solution, also that of an older version, but
    // another task's starter code is.
    const newer = { ...first, starterCode: 'n = 1\n' };
    for (const [code, identical] of [
      [first.starterCode, 0],
      [newer.starterCode, 0],
      [second.starterCode, 1],
    ] as const) {
      const left = await makeExam({
        versions: [
          [first, second],
          [newer, second],
        ],
      });
      for (const student of [ana, bor]) await submit(left.examId, newer, student.me.id, { code });
      expect((await queue(left.examId, '?filter=all')).items.map((i) => i.identical)).toEqual([
        identical,
        identical,
      ]);
    }
  });

  it('answers CONFLICT unless the exam is closed or released', async () => {
    const { examId } = await makeExam({ state: 'open' });
    expect(await errorOf(await professor.request('GET', `/exams/${examId}/review`))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'The exam is open, not closed or released',
    });
  });

  it('checks the caller', async () => {
    const { examId } = await makeExam();
    await expectAccessChecks('GET', `/exams/${examId}/review`, ana);
  });
});

describe('review.submission', () => {
  const open = async (submissionId: string) => {
    const res = await professor.request('GET', `/submissions/${submissionId}/review`);
    expect(res.status).toBe(200);
    return SubmissionReview.parse(await res.json());
  };

  it('returns the code, task, check, records and history', async () => {
    const task = makeTask();
    // Criterion IDs that sort backwards, so the records' index order isn't the task's order.
    for (const [i, criterion] of task.criteria.entries()) {
      criterion.id = `${3 - i}0000000-0000-4000-8000-000000000000`;
    }
    const { examId } = await makeExam({ versions: [[task]] });
    const older = await submit(examId, task, ana.me.id, { arrivedAt: T0 + 1000 });
    const counted = await submit(examId, task, ana.me.id);
    const borId = await submit(examId, task, bor.me.id);
    for (const id of [counted, borId]) {
      await check(id, 1, 1);
      await grade(id, task, [1, 2, 3]);
    }
    const [reads, loop, runs] = task.criteria;
    const loopRecord = await recordOf(counted, loop!.id);
    const confirm = { points: 1.5, comment: 'Loops, but over the wrong range.' };
    expect(
      (await professor.request('POST', `/score-records/${loopRecord.id}/confirm`, confirm)).status,
    ).toBe(200);

    const review = await open(counted);
    expect(review.submission).toEqual({
      submissionId: counted,
      taskId: task.id,
      version: 1,
      sha256: counted.replaceAll('-', '').repeat(2),
      arrivedAt: iso(T0 + 600000),
      late: false,
      code: 'n = int(input())\nprint(n)\n',
      studentName: 'Ana Novak',
      enrolmentNo: '63240001',
    });
    expect(review.task).toEqual(task); // with the expected outputs: professor only
    expect(review.check).toMatchObject({ version: 1, passed: 1, total: 1 });
    expect(review.scoreRecords.map((r) => [r.criterionId, r.state, r.points])).toEqual([
      [reads!.id, 'suggested', null],
      [loop!.id, 'confirmed', 1.5],
      [runs!.id, 'suggested', null],
    ]);
    expect(review.scoreRecords[0]!.suggestion).toEqual({
      points: 1,
      reason: 'Reason for Reads.',
      quotes: [{ line: 1, text: 'QUOTED-LINE' }],
      source: 'ai',
      flagged: false,
    });
    expect(review.history.map((h) => [h.actorName, h.newState, h.newPoints, h.note])).toEqual([
      ['Demo Professor', 'confirmed', 1.5, confirm.comment],
      ['Tests', 'suggested', 3, 'tests'],
      ['AI', 'suggested', 2, 'ai'],
      ['AI', 'suggested', 1, 'ai'],
    ]);
    expect(review.history[0]).toMatchObject({
      oldPoints: null,
      oldState: 'suggested',
      at: iso(NOW),
    });
    expect((await open(borId)).submission).toMatchObject({
      studentName: 'Bor Kranjc',
      enrolmentNo: '63240002',
    });

    // Any submission of the exam may be opened, counted or not.
    const fromOlder = await open(older);
    expect(fromOlder.check).toBeNull();
    expect(fromOlder.scoreRecords).toEqual([]);
    expect(fromOlder.history).toEqual([]);

    // Without a suggestion the row has no note, so the criterion's kind names it.
    await grade(older, task, [null, null, null]);
    expect((await open(older)).history.map((h) => h.actorName)).toEqual(['Tests', 'AI', 'AI']);
  });

  it('returns the grading rounds, oldest first, and the criteria they disagree on (S46)', async () => {
    const task = makeTask();
    // Criterion IDs that sort backwards, so the list must follow the task's order.
    for (const [i, criterion] of task.criteria.entries()) {
      criterion.id = `${3 - i}0000000-0000-4000-8000-000000000000`;
    }
    const { examId } = await makeExam({ versions: [[task]] });
    const anaId = await submit(examId, task, ana.me.id);
    const borId = await submit(examId, task, bor.me.id);
    await check(anaId, 0, 1);
    await grade(anaId, task, [1, 2, 0]);
    // Reads 1 and 0 (margin 0.5) disagree; Loop 2 and 1.5 doesn't; Runs 0 and 1 isn't compared.
    await rounds(anaId, task, [[1, 2, 0], null, [0, 1.5, 1]]);
    await rounds(borId, task, [
      [0, 0, 0],
      [1, 2, 3],
    ]);
    const [reads, loop, runs] = task.criteria;

    const review = await open(anaId);
    expect(review.rounds).toEqual([
      {
        round: 1,
        points: [
          { criterionId: reads!.id, points: 1 },
          { criterionId: loop!.id, points: 2 },
          { criterionId: runs!.id, points: 0 },
        ],
        at: iso(CLOSED + 2000),
      },
      { round: 2, points: null, at: iso(CLOSED + 62000) },
      {
        round: 3,
        points: [
          { criterionId: reads!.id, points: 0 },
          { criterionId: loop!.id, points: 1.5 },
          { criterionId: runs!.id, points: 1 },
        ],
        at: iso(CLOSED + 122000),
      },
    ]);
    expect(review.disagreeing).toEqual([reads!.id]);

    // A submission without rounds has none.
    const older = await submit(examId, task, ana.me.id, { arrivedAt: T0 + 1000 });
    expect(await open(older)).toMatchObject({ rounds: [], disagreeing: [] });
  });

  it("answers NOT_FOUND when the submission's task isn't in the final version", async () => {
    const [kept, dropped] = [makeTask(), makeTask()];
    const { examId } = await makeExam({ versions: [[kept, dropped], [kept]] });
    const id = await submit(examId, dropped, ana.me.id);
    expect(
      await errorOf(await professor.request('GET', `/submissions/${id}/review`)),
    ).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: "The submission's task is not in the final version",
    });
  });

  it('checks the caller, and an unknown submission is NOT_FOUND', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const id = await submit(examId, task, ana.me.id);
    await expectAccessChecks('GET', `/submissions/${id}/review`, ana);
    expect(
      await errorOf(await professor.request('GET', `/submissions/${crypto.randomUUID()}/review`)),
    ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('review.confirm', () => {
  async function graded(state: 'closed' | 'released' | 'open' = 'closed') {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]], state });
    const submissionId = await submit(examId, task, ana.me.id);
    await check(submissionId, 1, 1);
    await grade(submissionId, task, [1, null, 3]);
    const [reads, loop, runs] = await Promise.all(
      task.criteria.map((c) => recordOf(submissionId, c.id)),
    );
    return { examId, task, submissionId, reads: reads!, loop: loop!, runs: runs! };
  }
  const confirm = (id: string, body: unknown = {}) =>
    professor.request('POST', `/score-records/${id}/confirm`, body);
  const confirmed = async (id: string, body: unknown = {}) => {
    const res = await confirm(id, body);
    expect(res.status).toBe(200);
    return ScoreRecord.parse(await res.json());
  };

  it('keeps the suggested points when none are given, with a history row', async () => {
    const { reads } = await graded();
    expect(await confirmed(reads.id)).toEqual({
      id: reads.id,
      submissionId: reads.submissionId,
      criterionId: reads.criterionId,
      state: 'confirmed',
      points: 1,
      suggestion: expect.objectContaining({ points: 1, source: 'ai' }),
      newSuggestion: false,
      comment: null,
      confirmedAt: iso(NOW),
      releasedAt: null,
    });
    expect(await recordOf(reads.submissionId, reads.criterionId)).toMatchObject({
      state: 'confirmed',
      points: 1,
      confirmedBy: professor.me.id,
      confirmedAt: NOW,
    });
    expect((await historyOf(reads.id)).at(-1)).toMatchObject({
      oldPoints: null,
      newPoints: 1,
      oldState: 'suggested',
      newState: 'confirmed',
      actorId: professor.me.id,
      at: NOW,
      note: null,
    });
  });

  it('changes the points, and keeps the comment until a new one comes', async () => {
    const { runs } = await graded();
    await confirmed(runs.id, { points: 2, comment: 'Two of three cases.' });
    clock.set(NOW + 1000);
    expect(await confirmed(runs.id, { points: 2.5 })).toMatchObject({
      points: 2.5,
      comment: 'Two of three cases.',
    });
    expect(
      (await historyOf(runs.id)).slice(-2).map((h) => [h.oldPoints, h.newPoints, h.note]),
    ).toEqual([
      [null, 2, 'Two of three cases.'],
      [2, 2.5, 'Two of three cases.'],
    ]);
  });

  it('answers BAD_REQUEST for points over the maximum, or none without a suggestion', async () => {
    const { reads, loop } = await graded();
    const noSuggestion = 'Give points: this score has no suggestion to keep';
    for (const [id, body, message] of [
      [reads.id, { points: 1.5 }, "points is more than the criterion's 1"],
      [loop.id, {}, noSuggestion],
      [loop.id, { comment: 'Only a comment.' }, noSuggestion],
    ] as const) {
      expect(await errorOf(await confirm(id, body))).toMatchObject({
        status: 400,
        code: 'BAD_REQUEST',
        message,
      });
    }
    expect(await historyOf(loop.id)).toHaveLength(1);
    expect(await confirmed(loop.id, { points: 2 })).toMatchObject({ points: 2, suggestion: null });
  });

  it('writes nothing when nothing changes', async () => {
    const { reads } = await graded();
    const first = await confirmed(reads.id, { comment: 'Fine.' });
    clock.set(NOW + 1000);
    expect(await confirmed(reads.id, { points: 1, comment: 'Fine.' })).toEqual(first);
    expect(await confirmed(reads.id)).toEqual(first);
    expect(await historyOf(reads.id)).toHaveLength(2);
    expect((await recordOf(reads.submissionId, reads.criterionId)).updatedAt).toBe(NOW);
    // A new comment alone is a change.
    expect(await confirmed(reads.id, { comment: 'Better.' })).toMatchObject({ comment: 'Better.' });
    expect(await historyOf(reads.id)).toHaveLength(3);
  });

  it('keeps confirmed points when a new suggestion arrives, until confirmed again (ADR3-2)', async () => {
    const { task, submissionId, runs } = await graded();
    await confirmed(runs.id, { points: 2 });
    await grade(submissionId, task, [1, null, 0], NOW + 1000);
    expect(await recordOf(submissionId, runs.criterionId)).toMatchObject({
      state: 'confirmed',
      points: 2,
      suggestedPoints: 0,
      newSuggestion: true,
    });
    clock.set(NOW + 2000);
    // The same points again aren't a no-op: confirming clears newSuggestion.
    expect(await confirmed(runs.id, { points: 2 })).toMatchObject({
      points: 2,
      newSuggestion: false,
      suggestion: expect.objectContaining({ points: 0 }),
    });
    expect((await historyOf(runs.id)).at(-1)).toMatchObject({ oldPoints: 2, newPoints: 2 });
  });

  it('after the release, sets releasedAt and tells the student when the score changes', async () => {
    const { examId, task, reads, loop } = await graded('released');
    // Released before: reads with 1 point. Not released yet: loop and runs.
    await db
      .update(scoreRecords)
      .set({ state: 'confirmed', points: 1, releasedAt: RELEASED })
      .where(eq(scoreRecords.id, reads.id));

    expect(await confirmed(loop.id, { points: 1 })).toMatchObject({ releasedAt: iso(NOW) });
    clock.set(NOW + 1000);
    await confirmed(reads.id, { comment: 'Same points, new comment.' });
    clock.set(NOW + 2000);
    await confirmed(reads.id, { points: 0.5 });
    expect(await recordOf(reads.submissionId, reads.criterionId)).toMatchObject({
      points: 0.5,
      releasedAt: NOW + 2000,
    });

    const sent = (await noticesOf(examId)).map((n) => [n.kind, n.userId, n.payload, n.createdAt]);
    const changed = ['grade_changed', ana.me.id, { taskId: task.id }];
    expect(sent).toEqual([
      [...changed, NOW],
      [...changed, NOW + 2000],
    ]);
  });

  it('keeps a score released when the release lands between its read and its write', async () => {
    const { examId, submissionId, reads, loop } = await graded();
    await confirmed(loop.id, { points: 2 });
    await professor.request('POST', `/submissions/${submissionId}/confirm-all`);

    const input = { examId, professorId: professor.me.id, now: NOW };
    await confirmScore(releasingFirst(examId), {
      ...input,
      scoreRecordId: reads.id,
      body: { points: 0 },
    });
    expect(await recordOf(submissionId, reads.criterionId)).toMatchObject({
      state: 'confirmed',
      points: 0,
      releasedAt: NOW,
    });
    const res = await ana.request('GET', `/exams/${examId}/my-results`);
    const results = MyResults.parse(await res.json());
    expect(results.tasks[0]!.criteria.map((c) => c.points)).toEqual([0, 2, 3]);
    expect(results.total).toBe(5);
  });

  it("confirms a record of the exam's second task against that task's criterion", async () => {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    second.criteria[0]!.maxPoints = 4;
    const { examId } = await makeExam({ versions: [[first, second]] });
    const submissionId = await submit(examId, second, ana.me.id);
    await grade(submissionId, second, [4, 2, 3]);
    const reads = await recordOf(submissionId, second.criteria[0]!.id);
    expect(await confirmed(reads.id)).toMatchObject({ state: 'confirmed', points: 4 });
  });

  it.each([
    ['state', { state: 'confirmed' as const }],
    ['points', { points: 1 }],
    ['comment', { comment: 'Changed meanwhile.' }],
    ['suggested points', { suggestedPoints: 2 }],
    ['new-suggestion mark', { newSuggestion: true }],
    ['reason', { reason: 'A new reason.' }],
    ['quotes', { quotes: [{ line: 2, text: 'print(n)' }] }],
    ['source', { source: 'ai' as const }],
    ['flag', { flagged: true }],
    ['AI request', { aiRequestId: crypto.randomUUID() }],
  ])('writes nothing when the %s changes after the read', async (_field, change) => {
    const { examId, runs } = await graded();
    const meanwhile = () => db.update(scoreRecords).set(change).where(eq(scoreRecords.id, runs.id));
    const input = { examId, scoreRecordId: runs.id, professorId: professor.me.id, now: NOW };
    await expect(
      confirmScore(beforeBatch(meanwhile), { ...input, body: { points: 2 } }),
    ).rejects.toMatchObject(changed);
    expect(await recordOf(runs.submissionId, runs.criterionId)).toMatchObject({
      ...change,
      confirmedAt: null,
    });
    expect(await historyOf(runs.id)).toHaveLength(1); // only the suggestion's
  });

  it('passes on any other error of the batch', async () => {
    const { examId, runs } = await graded();
    const failing = new Proxy(db, {
      get: (target, key, receiver) =>
        key === 'batch'
          ? () => Promise.reject(new Error('D1 is unreachable'))
          : Reflect.get(target, key, receiver),
    });
    const input = { examId, scoreRecordId: runs.id, professorId: professor.me.id, now: NOW };
    await expect(confirmScore(failing, { ...input, body: {} })).rejects.toThrow(
      'D1 is unreachable',
    );
  });

  it('answers CONFLICT unless the exam is closed or released', async () => {
    const { reads } = await graded('open');
    expect(await errorOf(await confirm(reads.id))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'The exam is open, not closed or released',
    });
  });

  it('checks the caller, and an unknown score record is NOT_FOUND', async () => {
    const { reads } = await graded();
    await expectAccessChecks('POST', `/score-records/${reads.id}/confirm`, ana, {});
    expect(await errorOf(await confirm(crypto.randomUUID()))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(await scoreRecordExamId(db, crypto.randomUUID())).toBeNull();
  });
});

describe('review.confirmAll', () => {
  const confirmAll = (submissionId: string) =>
    professor.request('POST', `/submissions/${submissionId}/confirm-all`);

  it('confirms suggested scores at their points and leaves the others', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const submissionId = await submit(examId, task, ana.me.id);
    await check(submissionId, 1, 1);
    await grade(submissionId, task, [1, null, 3]);
    const [reads, loop, runs] = task.criteria;
    const readsId = (await recordOf(submissionId, reads!.id)).id;
    await professor.request('POST', `/score-records/${readsId}/confirm`, { points: 0 });

    clock.set(NOW + 1000);
    const res = await confirmAll(submissionId);
    expect(await res.json()).toEqual({ confirmed: 1 });
    expect(await recordOf(submissionId, reads!.id)).toMatchObject({ points: 0, confirmedAt: NOW });
    expect(await recordOf(submissionId, loop!.id)).toMatchObject({ state: 'suggested' });
    const runsRecord = await recordOf(submissionId, runs!.id);
    expect(runsRecord).toMatchObject({
      state: 'confirmed',
      points: 3,
      confirmedBy: professor.me.id,
      confirmedAt: NOW + 1000,
      releasedAt: null,
    });
    expect((await historyOf(runsRecord.id)).at(-1)).toMatchObject({
      oldState: 'suggested',
      newState: 'confirmed',
      newPoints: 3,
      actorId: professor.me.id,
    });
    expect(await noticesOf(examId)).toEqual([]);
  });

  it('after the release, sends one notice when it confirms something', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]], state: 'released' });
    const submissionId = await submit(examId, task, bor.me.id, { lateDecision: 'accepted' });
    await check(submissionId, 1, 1);
    await grade(submissionId, task, [1, 2, 3]);

    const notified = async () => (await noticesOf(examId)).map((n) => [n.kind, n.userId]);
    expect(await (await confirmAll(submissionId)).json()).toEqual({ confirmed: 3 });
    expect(await notified()).toEqual([['grade_changed', bor.me.id]]);
    expect(await (await confirmAll(submissionId)).json()).toEqual({ confirmed: 0 });
    const rows = await db
      .select()
      .from(scoreRecords)
      .where(eq(scoreRecords.submissionId, submissionId));
    expect(rows.map((r) => r.releasedAt)).toEqual([NOW, NOW, NOW]);
    expect((await noticesOf(examId)).map((n) => [n.kind, n.userId, n.payload])).toEqual([
      ['grade_changed', bor.me.id, { taskId: task.id }],
    ]);
  });

  it('releases what it confirms when the release lands between its read and its write', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const counted = await submit(examId, task, ana.me.id);
    const pending = await submit(examId, task, ana.me.id, { lateDecision: 'pending' });
    await check(counted, 1, 1);
    await grade(counted, task, [1, 2, 3]);
    await grade(pending, task, [1, 1, 1]);
    await confirmAll(counted);

    const input = { examId, professorId: professor.me.id, now: NOW };
    const result = await confirmAllScores(releasingFirst(examId), {
      ...input,
      submissionId: pending,
    });
    expect(result).toEqual({ confirmed: 3 });
    const rows = await db.select().from(scoreRecords).where(eq(scoreRecords.submissionId, pending));
    expect(rows.map((r) => [r.state, r.releasedAt])).toEqual([
      ['confirmed', NOW],
      ['confirmed', NOW],
      ['confirmed', NOW],
    ]);
  });

  it("doesn't overwrite a confirm made in another tab after its read", async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const submissionId = await submit(examId, task, ana.me.id);
    await check(submissionId, 1, 1);
    await grade(submissionId, task, [1, 2, 3]);
    const runs = await recordOf(submissionId, task.criteria[2]!.id);
    const input = { examId, professorId: professor.me.id, now: NOW };
    const otherTab = () =>
      confirmScore(db, { ...input, scoreRecordId: runs.id, body: { points: 1 } });

    await expect(
      confirmAllScores(beforeBatch(otherTab), { ...input, submissionId }),
    ).rejects.toMatchObject(changed);
    // The whole batch rolled back: the other two records got no confirmation row either.
    const [reads, loop] = await Promise.all(
      task.criteria.slice(0, 2).map((c) => recordOf(submissionId, c.id)),
    );
    expect(await historyOf(reads!.id)).toHaveLength(1);
    expect(await historyOf(loop!.id)).toHaveLength(1);
    const rows = await db
      .select()
      .from(scoreRecords)
      .where(eq(scoreRecords.submissionId, submissionId));
    expect(rows.map((r) => [r.criterionId, r.state, r.points])).toEqual(
      expect.arrayContaining([
        [task.criteria[0]!.id, 'suggested', null],
        [task.criteria[1]!.id, 'suggested', null],
        [runs.criterionId, 'confirmed', 1],
      ]),
    );
  });

  it('answers CONFLICT unless closed or released, and checks the caller', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]], state: 'open' });
    const submissionId = await submit(examId, task, ana.me.id);
    expect(await errorOf(await confirmAll(submissionId))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    clock.set(NOW);
    await expectAccessChecks('POST', `/submissions/${submissionId}/confirm-all`, ana);
  });
});

describe('review.release and review.myResults', () => {
  const release = (examId: string) => professor.request('POST', `/exams/${examId}/release`);
  const resultsOf = async (examId: string, student = ana) => {
    const res = await student.request('GET', `/exams/${examId}/my-results`);
    expect(res.status).toBe(200);
    const text = await res.text();
    return { results: MyResults.parse(JSON.parse(text)), text };
  };

  /** Ana and Bor submitted the first task; Ana also the second. Every score is suggested. */
  async function closedExam() {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    const { examId } = await makeExam({ versions: [[first, second]] });
    const anaFirst = await submit(examId, first, ana.me.id, { code: 'print("ana first")\n' });
    const borFirst = await submit(examId, first, bor.me.id, { code: 'print("bor first")\n' });
    const anaSecond = await submit(examId, second, ana.me.id, { code: 'print("ana second")\n' });
    await check(anaFirst, 1, 1);
    await grade(anaFirst, first, [1, 2, 3]);
    await check(anaSecond, 0, 1);
    await grade(anaSecond, second, [0.5, 1, 0]);
    return { examId, first, second, anaFirst, borFirst, anaSecond };
  }
  const confirmAll = (id: string) => professor.request('POST', `/submissions/${id}/confirm-all`);

  it('answers RELEASE_NOT_READY with the counts until every counted submission is ready', async () => {
    const { examId, anaFirst, borFirst, anaSecond, first } = await closedExam();
    const notReady = async () => {
      const error = await errorOf(await release(examId));
      expect(error).toMatchObject({
        status: 409,
        code: 'RELEASE_NOT_READY',
        message: 'Some counted submissions are not ready',
      });
      return error.details;
    };
    // Bor's isn't checked (and so not confirmed either); Ana's aren't confirmed.
    expect(await notReady()).toEqual({ notChecked: 1, notConfirmed: 3 });
    await confirmAll(anaFirst);
    await confirmAll(anaSecond);
    expect(await notReady()).toEqual({ notChecked: 1, notConfirmed: 1 });
    await check(borFirst, 0, 1);
    await grade(borFirst, first, [null, 1, 0]);
    await confirmAll(borFirst);
    expect(await notReady()).toEqual({ notChecked: 0, notConfirmed: 1 }); // "Reads" is manual
    const readsId = (await recordOf(borFirst, first.criteria[0]!.id)).id;
    await professor.request('POST', `/score-records/${readsId}/confirm`, { points: 0 });
    expect((await release(examId)).status).toBe(200);
  });

  it("doesn't wait for a task removed without bonus, but does with bonus", async () => {
    const { examId, anaSecond, borFirst, first } = await closedExam();
    await confirmAll(anaSecond);
    await check(borFirst, 1, 1);
    await grade(borFirst, first, [1, 2, 3]);
    await confirmAll(borFirst);
    const adjust = (keepAsBonus: boolean) =>
      db
        .insert(taskAdjustments)
        .values({
          examId,
          taskId: first.id,
          removed: true,
          keepAsBonus,
          decidedBy: professor.me.id,
          decidedAt: NOW,
        })
        .onConflictDoUpdate({
          target: [taskAdjustments.examId, taskAdjustments.taskId],
          set: { keepAsBonus },
        });
    await adjust(true);
    expect(await errorOf(await release(examId))).toMatchObject({
      details: { notChecked: 0, notConfirmed: 1 },
    });
    await adjust(false);
    expect((await release(examId)).status).toBe(200);
    // Ana's unconfirmed scores of the removed task stay hidden.
    const { results } = await resultsOf(examId);
    expect(results.tasks[0]).toMatchObject({
      removed: true,
      keepAsBonus: false,
      code: 'print("ana first")\n',
    });
    expect(results.tasks[0]!.criteria.map((c) => c.points)).toEqual([null, null, null]);
    expect(results.tasks[1]).toMatchObject({ removed: false, keepAsBonus: false });
  });

  it("doesn't wait for a criterion removed without bonus, but does with bonus (S50)", async () => {
    // Both tasks have the same criterion IDs, as IDs are unique only within a task.
    const first = makeTask('First');
    const second = { ...makeTask('Second'), criteria: first.criteria };
    const { examId } = await makeExam({ versions: [[first, second]] });
    const [reads, loop, runs] = first.criteria;
    for (const task of [first, second]) {
      const id = await submit(examId, task, ana.me.id);
      await check(id, 1, 1);
      await grade(id, task, [1, 2, 3]);
      // Reads of the first task stays unconfirmed.
      for (const criterion of task === first ? [loop!, runs!] : first.criteria) {
        const record = await recordOf(id, criterion.id);
        await professor.request('POST', `/score-records/${record.id}/confirm`, {});
      }
    }
    const adjust = async (
      task: Task,
      criterionId: string,
      keepAsBonus: boolean,
      removed = true,
    ) => {
      const path = `/exams/${examId}/tasks/${task.id}/criteria/${criterionId}/adjustment`;
      const res = await professor.request('PUT', path, { removed, keepAsBonus });
      expect(res.status).toBe(200);
    };
    const notReady = { details: { notChecked: 0, notConfirmed: 1 } };
    await adjust(second, reads!.id, false); // the same criterion ID in the other task
    expect(await errorOf(await release(examId))).toMatchObject(notReady);
    await adjust(first, reads!.id, true);
    expect(await errorOf(await release(examId))).toMatchObject(notReady);
    await adjust(first, reads!.id, false, false); // counted again
    expect(await errorOf(await release(examId))).toMatchObject(notReady);
    await adjust(first, reads!.id, false);
    await adjust(first, loop!.id, true);
    expect((await release(examId)).status).toBe(200);

    const { results } = await resultsOf(examId);
    expect(
      results.tasks.map((t) => t.criteria.map((c) => [c.removed, c.keepAsBonus, c.points])),
    ).toEqual([
      [
        [true, false, null],
        [true, true, 2],
        [false, false, 3],
      ],
      [
        [true, false, 1],
        [false, false, 2],
        [false, false, 3],
      ],
    ]);
    // First: 3 of 3 and 2 as a bonus. Second: 5 of 5, without the point for Reads.
    expect(results).toMatchObject({ total: 10, max: 8, percent: 125, grade: 10 });
  });

  it('tells the students when the release lands between the read and the write of a removal (S50)', async () => {
    const task = makeTask();
    const removal = { removed: true, keepAsBonus: false };
    for (const adjust of [
      (examId: string) =>
        adjustTask(releasingFirst(examId), examId, task.id, removal, NOW, professor.me.id),
      (examId: string) =>
        adjustCriterion(
          releasingFirst(examId),
          examId,
          { taskId: task.id, criterionId: task.criteria[0]!.id },
          removal,
          NOW,
          professor.me.id,
        ),
    ]) {
      const { examId } = await makeExam({ versions: [[task]] });
      await adjust(examId);
      const sent = await db.select().from(notices).where(eq(notices.examId, examId));
      expect(sent.map((notice) => notice.kind)).toEqual(['results_released', 'grade_changed']);
    }
  });

  it.each([
    ['task', { removed: false, keepAsBonus: false }],
    ['task', { removed: true, keepAsBonus: true }],
    ['criterion', { removed: false, keepAsBonus: false }],
    ['criterion', { removed: true, keepAsBonus: true }],
  ])(
    'refuses when a removed %s gets %o between the check and the release (#218)',
    async (what, back) => {
      const [task, other] = [makeTask('First'), makeTask('Second')];
      const { examId } = await makeExam({ versions: [[task, other]] });
      const open = await submit(examId, task, ana.me.id);
      await check(open, 1, 1);
      await grade(open, task, [1, 2, 3]);
      const ready = await submit(examId, other, ana.me.id);
      await check(ready, 1, 1);
      await grade(ready, other, [1, 2, 3]);
      await professor.request('POST', `/submissions/${ready}/confirm-all`);
      const by = [NOW, professor.me.id] as const;
      const adjust = async (body: { removed: boolean; keepAsBonus: boolean }) => {
        if (what === 'task') return void (await adjustTask(db, examId, task.id, body, ...by));
        for (const { id } of task.criteria) {
          await adjustCriterion(db, examId, { taskId: task.id, criterionId: id }, body, ...by);
        }
      };
      await adjust({ removed: true, keepAsBonus: false });
      const input = { examId, professorId: professor.me.id, now: NOW };

      await expect(
        releaseResults(
          beforeBatch(() => adjust(back)),
          input,
        ),
      ).rejects.toMatchObject({
        code: 'RELEASE_NOT_READY',
        details: { notChecked: 0, notConfirmed: 1 },
      });
      // the whole batch rolled back
      const exam = await db.select().from(exams).where(eq(exams.id, examId)).get();
      expect(exam).toMatchObject({ phase: 'published', releasedAt: null });
      const { id, releasedAt } = await recordOf(ready, other.criteria[0]!.id);
      expect(releasedAt).toBeNull();
      expect(await historyOf(id)).toHaveLength(2); // the suggestion and the confirmation
      expect(await noticesOf(examId)).toEqual([]);

      // removing something more meanwhile leaves nothing missing, so that doesn't stop it
      await adjust({ removed: true, keepAsBonus: false });
      const more = () =>
        adjustTask(db, examId, other.id, { removed: true, keepAsBonus: false }, ...by);
      expect(await releaseResults(beforeBatch(more), input)).toEqual({
        releasedAt: new Date(NOW).toISOString(),
      });
    },
  );

  it('releases when what was put back or removed meanwhile leaves no score missing (#218)', async () => {
    const [task, other] = [makeTask('First'), makeTask('Second')];
    const { examId } = await makeExam({ versions: [[task, other]] });
    for (const each of [task, other]) {
      const id = await submit(examId, each, ana.me.id);
      await check(id, 1, 1);
      await grade(id, each, [1, 2, 3]);
      await professor.request('POST', `/submissions/${id}/confirm-all`);
    }
    const out = { removed: true, keepAsBonus: false };
    const back = { removed: false, keepAsBonus: false };
    const by = [NOW, professor.me.id] as const;
    const adjust = (id: string, body: typeof out) => adjustTask(db, examId, id, body, ...by);
    const criterion = { taskId: other.id, criterionId: other.criteria[0]!.id };
    await adjust(other.id, out);
    await adjust(other.id, back); // already counted again before the release
    await adjust(task.id, out);

    let first = true;
    const meanwhile = async () => {
      if (first) await adjust(task.id, back);
      else await adjustCriterion(db, examId, criterion, out, ...by);
      first = false;
    };
    const input = { examId, professorId: professor.me.id, now: NOW };
    expect(await releaseResults(beforeBatch(meanwhile), input)).toEqual({
      releasedAt: new Date(NOW).toISOString(),
    });
    expect(first).toBe(false);
  });

  it('checks a release again only once', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const by = [NOW, professor.me.id] as const;
    const adjust = (removed: boolean) =>
      adjustTask(db, examId, task.id, { removed, keepAsBonus: false }, ...by);
    await adjust(true);
    let batches = 0;
    // put back before every batch, and removed again before every check
    const flipping = beforeBatch(async () => {
      if (++batches < 4) await adjust(false); // ends, so a missing limit fails this test
    });
    const removedAgain = new Proxy(flipping, {
      get: (target, key, receiver) =>
        key === 'batch'
          ? (queries: Parameters<typeof db.batch>[0]) =>
              target.batch(queries).catch(async (error: unknown) => {
                await adjust(true);
                throw error;
              })
          : Reflect.get(target, key, receiver),
    });
    await expect(
      releaseResults(removedAgain, { examId, professorId: professor.me.id, now: NOW }),
    ).rejects.toThrow('exams.phase');
    expect(batches).toBe(2);
  });

  it('passes on any other error of the release', async () => {
    const { examId } = await makeExam({ versions: [[makeTask()]] });
    const outage = vi.fn(() => Promise.reject(new Error('D1 is unreachable')));
    await expect(
      releaseResults(beforeBatch(outage), { examId, professorId: professor.me.id, now: NOW }),
    ).rejects.toThrow('D1 is unreachable');
    expect(outage).toHaveBeenCalledOnce();
  });

  it('treats a task whose criteria are all removed without bonus as a removed task (S50)', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    await submit(examId, task, ana.me.id); // not even checked
    expect(await errorOf(await release(examId))).toMatchObject({
      details: { notChecked: 1, notConfirmed: 1 },
    });
    for (const { id } of task.criteria) {
      await db.insert(criterionAdjustments).values({
        examId,
        taskId: task.id,
        criterionId: id,
        removed: true,
        keepAsBonus: false,
        decidedBy: professor.me.id,
        decidedAt: NOW,
      });
    }
    const statistics = await professor.request('GET', `/exams/${examId}/statistics`);
    expect(ExamStatistics.parse(await statistics.json())).toMatchObject({
      submitted: 0,
      max: 0,
      tasks: [],
    });
    expect((await release(examId)).status).toBe(200);
  });

  it('answers RELEASE_NOT_READY for a practice exam and before the exam closes', async () => {
    for (const options of [{ practice: true }, { state: 'open' as const }]) {
      const task = makeTask();
      const { examId } = await makeExam({ versions: [[task]], ...options });
      await submit(examId, task, ana.me.id);
      expect(await errorOf(await release(examId))).toMatchObject({
        status: 409,
        code: 'RELEASE_NOT_READY',
        message: options.practice
          ? 'A practice exam is never released'
          : 'The exam is open, not closed',
        details: options.practice
          ? { notChecked: 0, notConfirmed: 0 }
          : { notChecked: 1, notConfirmed: 1 },
      });
    }
    // Nothing to wait for, but still open; and a draft, which has no version yet.
    const { examId } = await makeExam({ state: 'open' });
    expect(await errorOf(await release(examId))).toMatchObject({
      code: 'RELEASE_NOT_READY',
      details: { notChecked: 0, notConfirmed: 0 },
    });
    await db.update(exams).set({ phase: 'draft', currentVersion: 0 }).where(eq(exams.id, examId));
    expect(await errorOf(await release(examId))).toMatchObject({
      code: 'RELEASE_NOT_READY',
      message: 'The exam is draft, not closed',
      details: { notChecked: 0, notConfirmed: 0 },
    });
  });

  it('releases once: phase, released scores and one notice, then the stored time', async () => {
    const { examId, first, anaFirst, borFirst, anaSecond } = await closedExam();
    const older = await submit(examId, first, ana.me.id, { arrivedAt: T0 + 1000 });
    await check(borFirst, 1, 1);
    await grade(borFirst, first, [1, 2, 3]);
    await grade(older, first, [1, 1, 1]);
    for (const id of [anaFirst, borFirst, anaSecond, older]) await confirmAll(id);

    const res = await release(examId);
    expect(await res.json()).toEqual({ releasedAt: iso(NOW) });
    expect(await db.select().from(exams).where(eq(exams.id, examId)).get()).toMatchObject({
      phase: 'released',
      releasedAt: NOW,
    });
    const records = await db
      .select()
      .from(scoreRecords)
      .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
      .where(eq(submissions.examId, examId));
    expect(records).toHaveLength(12);
    expect(records.every((r) => r.score_records.releasedAt === NOW)).toBe(true);
    // ADR3-1: a history row for each released record, its points and state unchanged. The
    // confirmations before it went from suggested to confirmed.
    const releaseRows = async () =>
      (await db.select().from(scoreHistory).where(eq(scoreHistory.oldState, 'confirmed'))).filter(
        (row) => records.some((r) => r.score_records.id === row.scoreRecordId),
      );
    const rows = await releaseRows();
    expect(rows.map((row) => row.scoreRecordId).toSorted()).toEqual(
      records.map((r) => r.score_records.id).toSorted(),
    );
    for (const row of rows) {
      const record = records.find((r) => r.score_records.id === row.scoreRecordId)!;
      expect(row).toMatchObject({
        oldPoints: record.score_records.points,
        newPoints: record.score_records.points,
        oldState: 'confirmed',
        newState: 'confirmed',
        actorId: professor.me.id,
        at: NOW,
        note: null,
      });
      expect(Uuid.safeParse(row.id).success, row.id).toBe(true);
    }
    expect(new Set(rows.map((row) => row.id)).size).toBe(12);

    clock.set(NOW + 1000);
    expect(await (await release(examId)).json()).toEqual({ releasedAt: iso(NOW) });
    expect((await noticesOf(examId)).map((n) => [n.kind, n.userId, n.payload])).toEqual([
      ['results_released', null, {}],
    ]);
    expect(await releaseRows()).toHaveLength(12);
  });

  it('shows students no points before the release, then their released results', async () => {
    const { examId, first, second, anaFirst, anaSecond, borFirst } = await closedExam();
    expect((await resultsOf(examId)).results).toEqual({
      released: false,
      grading: [
        { taskId: first.id, title: 'First', graded: false },
        { taskId: second.id, title: 'Second', graded: false },
      ],
      tasks: [],
      total: 0,
      max: 0,
      percent: 0,
      grade: null,
    });
    const loopId = (await recordOf(anaFirst, first.criteria[1]!.id)).id;
    await professor.request('POST', `/score-records/${loopId}/confirm`, {
      points: 1.5,
      comment: 'Off by one.',
    });
    await check(borFirst, 1, 1);
    await grade(borFirst, first, [1, 2, 3]);
    for (const id of [anaFirst, anaSecond, borFirst]) await confirmAll(id);
    expect((await release(examId)).status).toBe(200);

    const { results, text } = await resultsOf(examId);
    expect(results).toEqual({
      released: true,
      grading: [],
      tasks: [
        {
          taskId: first.id,
          title: 'First',
          removed: false,
          keepAsBonus: false,
          check: { passed: 1, total: 1 },
          code: 'print("ana first")\n',
          criteria: [
            { name: 'Reads', points: 1, reason: 'Reason for Reads.', comment: null },
            { name: 'Loop', points: 1.5, reason: 'Reason for Loop.', comment: 'Off by one.' },
            { name: 'Runs', points: 3, reason: 'Reason for Runs.', comment: null },
          ].map((c, i) => ({
            criterionId: first.criteria[i]!.id,
            kind: first.criteria[i]!.kind,
            maxPoints: first.criteria[i]!.maxPoints,
            removed: false,
            keepAsBonus: false,
            ...c,
          })),
        },
        expect.objectContaining({
          taskId: second.id,
          check: { passed: 0, total: 1 },
          code: 'print("ana second")\n',
        }),
      ],
      total: 7, // 5.5 + 1.5
      max: 12,
      percent: 58.33,
      grade: 6,
    });
    // SEC-1: no hidden input or expected output, and no suggestion, quote or test output.
    expectNoHiddenData(JSON.parse(text), { schemaVersion: 1, tasks: [first, second] });
    for (const hidden of ['suggest', 'quotes', 'QUOTED-LINE', 'STDOUT-MARK']) {
      expect(text).not.toContain(hidden);
    }
    // Bor gets only his own code, and none for the task he didn't submit.
    expect((await resultsOf(examId, bor)).results.tasks).toEqual([
      expect.objectContaining({ taskId: first.id, code: 'print("bor first")\n' }),
      expect.objectContaining({ taskId: second.id, check: null, code: null }),
    ]);
  });

  it('tells a student which submissions are graded before the release, without points (S47)', async () => {
    const { examId, first, second, anaFirst } = await closedExam();
    const gradedOf = async (student = ana) =>
      (await resultsOf(examId, student)).results.grading.map((g) => [g.taskId, g.graded]);

    // All but one criterion confirmed, one of them with other points than suggested.
    for (const criterion of first.criteria.slice(0, 2)) {
      const { id } = await recordOf(anaFirst, criterion.id);
      await professor.request('POST', `/score-records/${id}/confirm`, { points: 0.5 });
    }
    expect(await gradedOf()).toEqual([
      [first.id, false],
      [second.id, false],
    ]);
    await confirmAll(anaFirst);
    expect(await gradedOf()).toEqual([
      [first.id, true],
      [second.id, false],
    ]);
    // Bor's own: no suggestion yet, and no entry for the task he didn't submit.
    expect(await gradedOf(bor)).toEqual([[first.id, false]]);

    // SEC-1: only the three fields, so no points, suggestion, comment or hidden test.
    const { text } = await resultsOf(examId);
    expect(JSON.parse(text)).toEqual({
      released: false,
      grading: [
        { taskId: first.id, title: 'First', graded: true },
        { taskId: second.id, title: 'Second', graded: false },
      ],
      tasks: [],
      total: 0,
      max: 0,
      percent: 0,
      grade: null,
    });
    expectNoHiddenData(JSON.parse(text), { schemaVersion: 1, tasks: [first, second] });

    // Removing a task changes nothing: only the confirmed scores decide.
    for (const task of [first, second]) {
      const path = `/exams/${examId}/tasks/${task.id}/adjustment`;
      const removal = { removed: true, keepAsBonus: false };
      expect((await professor.request('PUT', path, removal)).status).toBe(200);
    }
    expect(await gradedOf()).toEqual([
      [first.id, true],
      [second.id, false],
    ]);
  });

  it("doesn't wait for a criterion removed on its own without bonus in the grading status (S47, S50)", async () => {
    const { examId, first, second, anaFirst } = await closedExam();
    for (const criterion of first.criteria.slice(0, 2)) {
      const { id } = await recordOf(anaFirst, criterion.id);
      await professor.request('POST', `/score-records/${id}/confirm`, { points: 0.5 });
    }
    const remove = async (task: Task, criterionId: string, keepAsBonus: boolean) => {
      const path = `/exams/${examId}/tasks/${task.id}/criteria/${criterionId}/adjustment`;
      const res = await professor.request('PUT', path, { removed: true, keepAsBonus });
      expect(res.status).toBe(200);
    };
    const graded = async () => (await resultsOf(examId)).results.grading.map((g) => g.graded);

    await remove(first, first.criteria[2]!.id, true); // its points still count as a bonus
    expect(await graded()).toEqual([false, false]);
    await remove(first, first.criteria[2]!.id, false);
    // nobody graded the second task: with no criterion left it still isn't graded
    for (const { id } of second.criteria) await remove(second, id, false);
    expect(await graded()).toEqual([true, false]);
  });

  it("reads the final version's tasks for the grading status, and never the snapshot (CAP-5)", async () => {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    // Criterion IDs only have to be unique within a task (ExamContent).
    for (const [i, criterion] of second.criteria.entries()) criterion.id = first.criteria[i]!.id;
    // The final version renames the first task and adds the second.
    const { examId } = await makeExam({
      versions: [[{ ...first, title: 'Old title' }], [first, second]],
    });
    for (const task of [first, second]) {
      const id = await submit(examId, task, ana.me.id);
      await grade(id, task, [1, 2, 3]);
      if (task === first) await confirmAll(id);
    }
    // Reading this snapshot would fail to parse and end in 500.
    await env.DB.prepare("UPDATE exam_versions SET snapshot = 'not JSON' WHERE exam_id = ?")
      .bind(examId)
      .run();
    expect((await resultsOf(examId)).results.grading).toEqual([
      { taskId: first.id, title: 'First', graded: true },
      { taskId: second.id, title: 'Second', graded: false },
    ]);
  });

  it('gives no grading status while the exam is open, in a practice exam, or to a student without a submission', async () => {
    const task = makeTask();
    for (const options of [{ state: 'open' as const }, { practice: true }]) {
      const { examId } = await makeExam({ versions: [[task]], ...options });
      await submit(examId, task, ana.me.id);
      const { results } = await resultsOf(examId);
      expect(results).toMatchObject({ released: false, grading: [], tasks: [] });
    }
    const { examId } = await makeExam({ versions: [[task]] });
    await submit(examId, task, bor.me.id);
    expect((await resultsOf(examId)).results.grading).toEqual([]);
    // A late submission the professor hasn't accepted doesn't count, so it isn't listed.
    const late = await submit(examId, task, ana.me.id, { lateDecision: 'pending' });
    expect((await resultsOf(examId)).results.grading).toEqual([]);
    const decision = { decision: 'accepted' };
    const accepted = await professor.request(
      'POST',
      `/submissions/${late}/late-decision`,
      decision,
    );
    expect(accepted.status).toBe(200);
    expect((await resultsOf(examId)).results.grading).toEqual([
      { taskId: task.id, title: task.title, graded: false },
    ]);
  });

  it('keeps the tasks apart when two tasks share criterion IDs', async () => {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    // Criterion IDs only have to be unique within a task (ExamContent).
    for (const [i, criterion] of second.criteria.entries()) criterion.id = first.criteria[i]!.id;
    const { examId } = await makeExam({ versions: [[first, second]] });
    const graded = [
      [await submit(examId, first, ana.me.id), first, [1, 2, 3]],
      [await submit(examId, second, ana.me.id), second, [0, 0.5, 0]],
    ] as const;
    for (const [id, task, points] of graded) {
      await check(id, 1, 1);
      await grade(id, task, [...points]);
      await confirmAll(id);
    }
    expect((await release(examId)).status).toBe(200);

    const { results } = await resultsOf(examId);
    expect(results.tasks.map((t) => t.criteria.map((c) => c.points))).toEqual([
      [1, 2, 3],
      [0, 0.5, 0],
    ]);
  });

  it("shows null points for a counted submission whose scores aren't released yet", async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]], state: 'released' });
    const onTime = await submit(examId, task, ana.me.id);
    await check(onTime, 1, 1);
    await grade(onTime, task, [1, 2, 3]);
    await db
      .update(scoreRecords)
      .set({ state: 'confirmed', points: 1, releasedAt: RELEASED })
      .where(eq(scoreRecords.submissionId, onTime));
    // An accepted late submission now counts: checked and graded, not confirmed yet.
    const late = await submit(examId, task, ana.me.id, {
      lateDecision: 'accepted',
      code: 'print("late")\n',
    });
    await check(late, 0, 1);
    await grade(late, task, [0, 0, 0]);
    // Rule 2 shows a record only once it has released_at, even when it's confirmed.
    await db
      .update(scoreRecords)
      .set({ state: 'confirmed', points: 0 })
      .where(
        and(
          eq(scoreRecords.submissionId, late),
          eq(scoreRecords.criterionId, task.criteria[0]!.id),
        ),
      );

    const { results } = await resultsOf(examId);
    expect(results.tasks[0]).toMatchObject({
      check: { passed: 0, total: 1 },
      code: 'print("late")\n',
    });
    expect(results.tasks[0]!.criteria.map((c) => [c.points, c.reason])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(results).toMatchObject({ total: 0, max: 6, percent: 0, grade: 5 });
  });

  it('checks the caller of both', async () => {
    const { examId } = await closedExam();
    await expectAccessChecks('POST', `/exams/${examId}/release`, ana);
    await expectAccessChecks('GET', `/exams/${examId}/my-results`, professor);
  });

  it('getConfirmedScores gives confirmed points of counted submissions only', async () => {
    const { examId, first, anaFirst } = await closedExam();
    const older = await submit(examId, first, ana.me.id, { arrivedAt: T0 + 1000 });
    await grade(older, first, [1, 1, 1]);
    await confirmAll(older);
    await confirmAll(anaFirst);
    const scores = await getConfirmedScores(db, examId);
    expect(scores).toHaveLength(3);
    expect(scores).toEqual(
      expect.arrayContaining(
        first.criteria.map((c, i) => ({
          studentId: ana.me.id,
          taskId: first.id,
          criterionId: c.id,
          points: [1, 2, 3][i],
        })),
      ),
    );
  });
});

describe('rows read as the class grows (CAP-8)', () => {
  /** student1's counted submission of the first task, and its score record, per load exam. */
  const own = new Map<string, { submissionId: string; recordId: string }>();

  /**
   * A check result and a score record for every counted submission of a load exam: suggested,
   * confirmed, or confirmed and released with the exam.
   */
  const graded =
    (state: 'suggested' | 'confirmed' | 'released') => async (load: Db, exam: LoadExam) => {
      const { snapshot } = await getFinalVersion(load, exam.examId);
      const criterionOf = new Map(snapshot.tasks.map((t) => [t.id, t.criteria[0]!.id]));
      const counted = await getCountedSubmissions(load, exam.examId);
      const confirmed = state !== 'suggested';
      const records = counted.map((c) => ({
        id: crypto.randomUUID(),
        submissionId: c.submissionId,
        criterionId: criterionOf.get(c.taskId)!,
        state: confirmed ? ('confirmed' as const) : ('suggested' as const),
        points: confirmed ? 1 : null,
        suggestedPoints: 1,
        reason: 'Fine.',
        quotes: [],
        source: 'ai' as const,
        confirmedBy: confirmed ? professor.me.id : null,
        confirmedAt: confirmed ? NOW : null,
        releasedAt: state === 'released' ? NOW : null,
        updatedAt: NOW,
      }));
      const roundRows = counted.flatMap((c) =>
        Array.from({ length: LIMITS.gradingRounds }, (_, i) => ({
          id: crypto.randomUUID(),
          submissionId: c.submissionId,
          round: i + 1,
          points: [{ criterionId: criterionOf.get(c.taskId)!, points: i }],
          aiRequestId: null,
          createdAt: NOW,
        })),
      );
      const checks = counted.map((c) => ({
        submissionId: c.submissionId,
        version: 1,
        results: [],
        passed: 0,
        total: 0,
        checkedBy: professor.me.id,
        createdAt: NOW,
      }));
      // D1 allows 100 bound parameters per statement.
      const chunks = <T>(table: Table, rows: T[], insert: (part: T[]) => BatchItem) => {
        const size = Math.floor(100 / Object.keys(getTableColumns(table)).length);
        return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
          insert(rows.slice(i * size, (i + 1) * size)),
        );
      };
      const writes = [
        ...chunks(hiddenResults, checks, (part) => load.insert(hiddenResults).values(part)),
        ...chunks(scoreRecords, records, (part) => load.insert(scoreRecords).values(part)),
        ...chunks(gradingRounds, roundRows, (part) => load.insert(gradingRounds).values(part)),
        ...(state === 'released'
          ? [
              load
                .update(exams)
                .set({ phase: 'released', releasedAt: NOW })
                .where(eq(exams.id, exam.examId)),
            ]
          : []),
      ];
      await load.batch([writes[0]!, ...writes.slice(1)]);
      const mine = counted.find((c) => c.studentId === ana.me.id && c.taskId === exam.taskIds[0]);
      const record = records.find((r) => r.submissionId === mine?.submissionId);
      if (!mine || !record) throw new Error('seedLoadExam gave student1 no counted submission');
      own.set(exam.examId, { submissionId: mine.submissionId, recordId: record.id });
    };
  // expectRowsGrowth also names the path with the placeholder ':examId'.
  const ownOf = (exam: LoadExam) =>
    own.get(exam.examId) ?? { submissionId: ':submissionId', recordId: ':scoreRecordId' };

  it.each([
    [
      'review.queue',
      'GET',
      (exam: LoadExam) => `/exams/${exam.examId}/review?filter=all`,
      'suggested',
    ],
    ['review.release', 'POST', (exam: LoadExam) => `/exams/${exam.examId}/release`, 'confirmed'],
    [
      'review.statistics',
      'GET',
      (exam: LoadExam) => `/exams/${exam.examId}/statistics`,
      'confirmed',
    ],
  ] as const)('%s grows at most linearly', async (_, method, path, state) => {
    clock.set(NOW);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      method,
      closed: true,
      path,
      setup: graded(state),
    });
  });

  it.each([
    ['review.submission', 'GET', (e: LoadExam) => `/submissions/${ownOf(e).submissionId}/review`],
    ['review.confirm', 'POST', (e: LoadExam) => `/score-records/${ownOf(e).recordId}/confirm`, {}],
    [
      'review.confirmAll',
      'POST',
      (e: LoadExam) => `/submissions/${ownOf(e).submissionId}/confirm-all`,
    ],
  ] as const)("%s doesn't grow with the class", async (_, method, path, body?: object) => {
    clock.set(NOW);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      method,
      closed: true,
      path,
      body: () => body,
      setup: graded('suggested'),
    });
  });

  it.each(['confirmed', 'released'] as const)(
    "student1's review.myResults doesn't grow with the class (%s)",
    async (state) => {
      clock.set(NOW);
      await expectRowsGrowth({
        user: 'student1',
        growth: 'none',
        closed: true,
        path: (exam) => `/exams/${exam.examId}/my-results`,
        setup: graded(state),
      });
    },
  );
});

describe('review.statistics', () => {
  const statisticsOf = (examId: string, client = professor) =>
    client.request('GET', `/exams/${examId}/statistics`);

  it('counts only the students whose submissions are all confirmed', async () => {
    const task = makeTask('First');
    const { examId } = await makeExam({ versions: [[task]] });
    const anas = await submit(examId, task, ana.me.id);
    const bors = await submit(examId, task, bor.me.id);
    await check(anas, 1, 1);
    await check(bors, 0, 1);
    await grade(anas, task, [1, 2, 3]);
    await grade(bors, task, [0, 1, 0]);
    await professor.request('POST', `/submissions/${anas}/confirm-all`);

    const res = await statisticsOf(examId);
    expect(res.status).toBe(200);
    expect(ExamStatistics.parse(await res.json())).toMatchObject({
      students: 2,
      submitted: 2,
      graded: 1,
      max: 6,
      averageGrade: 10,
      medianGrade: 10,
      averagePoints: 6,
      averagePercent: 100,
      passed: 1,
      grades: [0, 0, 0, 0, 0, 1],
      ai: { count: 2, total: 2, higher: 0, lower: 0 },
      tasks: [{ title: 'First', averagePercent: 100, tests: { count: 1, total: 2 } }],
    });
  });

  it('counts no suggestion that arrived after the confirm', async () => {
    const task = makeTask('First');
    const { examId } = await makeExam({ versions: [[task]] });
    const anas = await submit(examId, task, ana.me.id);
    await grade(anas, task, [1, 2, 3]);
    await professor.request('POST', `/submissions/${anas}/confirm-all`);
    // the first of the two AI records
    await db
      .update(scoreRecords)
      .set({ suggestedPoints: 0, newSuggestion: true })
      .where(
        and(
          eq(scoreRecords.submissionId, anas),
          eq(scoreRecords.criterionId, task.criteria[0]!.id),
        ),
      );

    expect(await (await statisticsOf(examId)).json()).toMatchObject({
      ai: { count: 1, total: 1, higher: 0, lower: 0 },
    });
  });

  it('leaves out a task removed without bonus, and keeps a bonus task', async () => {
    const [kept, dropped] = [makeTask('Bonus'), makeTask('Removed')];
    const { examId } = await makeExam({ versions: [[kept, dropped]] });
    for (const task of [kept, dropped]) {
      await grade(await submit(examId, task, ana.me.id), task, [1, 2, 3]);
      await db.insert(taskAdjustments).values({
        examId,
        taskId: task.id,
        removed: true,
        keepAsBonus: task === kept,
        decidedBy: professor.me.id,
        decidedAt: NOW,
      });
    }

    const body = ExamStatistics.parse(await (await statisticsOf(examId)).json());
    expect(body.tasks.map((task) => task.title)).toEqual(['Bonus']);
    expect(body.ai.total).toBe(body.tasks[0]!.ai.total);
  });

  it('leaves out a criterion removed without bonus, and keeps a bonus one (S50)', async () => {
    const task = makeTask('First');
    const { examId } = await makeExam({ versions: [[task]] });
    const anas = await submit(examId, task, ana.me.id);
    await grade(anas, task, [1, 1, 3]);
    const [reads, loop, runs] = task.criteria;
    const setAside = (criterionId: string, keepAsBonus: boolean) =>
      db.insert(criterionAdjustments).values({
        examId,
        taskId: task.id,
        criterionId,
        removed: true,
        keepAsBonus,
        decidedBy: professor.me.id,
        decidedAt: NOW,
      });
    await setAside(runs!.id, false);
    for (const { id } of [reads!, loop!]) {
      const record = await recordOf(anas, id);
      await professor.request('POST', `/score-records/${record.id}/confirm`, {});
    }
    // Graded without Runs, which nobody confirmed: 2 of 3 points.
    const read = async () => ExamStatistics.parse(await (await statisticsOf(examId)).json());
    const before = await read();
    expect(before).toMatchObject({ graded: 1, max: 3, averagePoints: 2, ai: { total: 2 } });
    expect(before.tasks[0]!.averagePercent).toBeCloseTo(200 / 3);

    // Its points count nowhere once confirmed either.
    const removed = await recordOf(anas, runs!.id);
    await professor.request('POST', `/score-records/${removed.id}/confirm`, {});
    expect(await read()).toEqual(before);

    await setAside(loop!.id, true);
    // The grade is 2 of 1; the task's average is still of all the points that count.
    const after = await read();
    expect(after).toMatchObject({ graded: 1, max: 1, averagePoints: 2, ai: { total: 2 } });
    expect(after.tasks[0]!.averagePercent).toBeCloseTo(200 / 3);
  });

  it('counts no student who submitted only a task removed without bonus', async () => {
    const [kept, dropped] = [makeTask('Kept'), makeTask('Removed')];
    const { examId } = await makeExam({ versions: [[kept, dropped]] });
    const anas = await submit(examId, kept, ana.me.id);
    await grade(anas, kept, [1, 2, 3]);
    await professor.request('POST', `/submissions/${anas}/confirm-all`);
    await submit(examId, dropped, bor.me.id);
    await db.insert(taskAdjustments).values({
      examId,
      taskId: dropped.id,
      removed: true,
      keepAsBonus: false,
      decidedBy: professor.me.id,
      decidedAt: NOW,
    });

    expect(await (await statisticsOf(examId)).json()).toMatchObject({
      submitted: 1,
      graded: 1,
      averageGrade: 10,
      tasks: [{ title: 'Kept', averagePercent: 100 }],
    });
  });

  it('counts a raised AI suggestion, and has no averages without a graded student', async () => {
    const task = makeTask();
    const { examId } = await makeExam({ versions: [[task]] });
    const anas = await submit(examId, task, ana.me.id);
    await grade(anas, task, [0, 1, 0]);
    const reads = (await recordOf(anas, task.criteria[0]!.id)).id;
    await professor.request('POST', `/score-records/${reads}/confirm`, { points: 1 });

    const body = ExamStatistics.parse(await (await statisticsOf(examId)).json());
    expect(body).toMatchObject({
      graded: 0,
      averageGrade: null,
      medianGrade: null,
      ai: { count: 0, total: 1, higher: 1, lower: 0 },
    });
  });

  it('computes the class figures over several graded students', async () => {
    const [first, second] = [makeTask('First'), makeTask('Second')];
    const { examId } = await makeExam({ versions: [[first, second]] });
    // Ana: everything right in both tasks, 12 of 12 (grade 10)
    for (const task of [first, second]) {
      const id = await submit(examId, task, ana.me.id);
      await check(id, 1, 1);
      await grade(id, task, [1, 2, 3]);
      await professor.request('POST', `/submissions/${id}/confirm-all`);
    }
    // Bor: only the first task, 1 of 12 (grade 5); his older, checked submission doesn't count
    await check(await submit(examId, first, bor.me.id, { arrivedAt: T0 + 300000 }), 1, 1);
    const bors = await submit(examId, first, bor.me.id);
    await check(bors, 0, 1);
    await grade(bors, first, [1, 1, 0]);
    const loop = (await recordOf(bors, first.criteria[1]!.id)).id;
    await professor.request('POST', `/score-records/${loop}/confirm`, { points: 0 });
    await professor.request('POST', `/submissions/${bors}/confirm-all`);

    const body = ExamStatistics.parse(await (await statisticsOf(examId)).json());
    expect(body).toMatchObject({
      submitted: 2,
      graded: 2,
      averageGrade: 7.5,
      medianGrade: 7.5,
      averagePoints: 6.5,
      passed: 1,
      grades: [1, 0, 0, 0, 0, 1],
      ai: { count: 5, total: 6, higher: 0, lower: 1 },
    });
    expect(body.averagePercent).toBeCloseTo((100 + 100 / 12) / 2);
    // Bor counts with 0 in the task he didn't submit
    expect(body.tasks[0]!.averagePercent).toBeCloseTo((100 + 100 / 6) / 2);
    expect(body.tasks[0]!.tests).toEqual({ count: 1, total: 2 });
    expect(body.tasks[1]).toMatchObject({ averagePercent: 50, tests: { count: 1, total: 1 } });
  });

  it('is only for the professor, and only after the exam closes', async () => {
    const { examId } = await makeExam();
    await expectAccessChecks('GET', `/exams/${examId}/statistics`, ana);
    const open = await makeExam({ state: 'open' });
    expect(await errorOf(await statisticsOf(open.examId))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });
});
