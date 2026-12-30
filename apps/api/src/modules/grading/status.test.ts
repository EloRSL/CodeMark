import { AiStatus, ApiErrorBody, LIMITS, type JobStatus } from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { app } from '../../app';
import { signIn } from '../../../test/client';
import {
  countRowsRead,
  expectRowsGrowth,
  seedLoadExam,
  T0,
  type LoadExam,
} from '../../../test/rows';
import { createDb, type Db } from '../../db/client';
import { jobs, submissions } from '../../db/schema';
import { clock } from '../../platform/clock';
import { aiRequests } from './schema';
import { estimatedFinish } from './status';

const db = createDb(env.DB);
const MINUTE = 60_000;
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-02T15:00:00.000Z');
const TOMORROW = Date.parse('2026-12-03T00:05:00.000Z');

describe('estimatedFinish', () => {
  const budget = LIMITS.aiDailyGradingBudget;
  it.each([
    ['nothing is queued', 0, 0, 100, null],
    ['no grading has succeeded yet', 5, 0, null, null],
    // four jobs a minute (LIMITS.cronRunsPerMinute): ceil(jobs / 4) minutes
    ['the queue fits today', 5, 0, 100, NOW + 2 * MINUTE],
    ['the queue just fits today', 10, budget - 1000, 100, NOW + 3 * MINUTE],
    // today holds 1 more; the 10 others fit tomorrow
    ['the queue passes today', 11, budget - 100, 100, TOMORROW + 3 * MINUTE],
    ['the budget is already overspent', 3, budget + 500, 100, TOMORROW + 1 * MINUTE],
    // 90 a day: 200 jobs are 90 + 90 + 20
    ['the queue needs three days', 200, budget, 100, TOMORROW + 2 * DAY + 5 * MINUTE],
    ['a day is exactly full', 180, budget, 100, TOMORROW + DAY + 23 * MINUTE],
    ['one grading costs more than the budget', 2, 0, budget * 2, TOMORROW + DAY + MINUTE],
    // the AI fake records 0 Neurons: the average counts as at least 1
    ['gradings cost nothing', 5, 0, 0, NOW + 2 * MINUTE],
  ])('when %s', (_, jobsQueued, neuronsUsedToday, average, expected) => {
    expect(estimatedFinish({ now: NOW, jobsQueued, neuronsUsedToday, average })).toBe(expected);
  });
});

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let student: Client;
let outsider: Client;

beforeAll(async () => {
  professor = await signIn('professor');
  student = await signIn('student1');
  outsider = await signIn('student2');
});

/** A "grade.submission" job for each of the exam's first submissions, one per status. */
async function addJobs(base: Db, exam: LoadExam, statuses: JobStatus[]) {
  const rows = await base
    .select({ id: submissions.id, examId: submissions.examId })
    .from(submissions);
  const ids = rows.filter((r) => r.examId === exam.examId).map((r) => r.id);
  for (const [i, status] of statuses.entries()) {
    await base.insert(jobs).values({
      id: crypto.randomUUID(),
      type: 'grade.submission',
      payload: { submissionId: ids[i]! },
      status,
      runAfter: T0,
      dedupeKey: `grade:${ids[i]}`,
      createdAt: T0,
      updatedAt: T0,
    });
  }
}

const addRequest = (neurons: number, createdAt: number, over: Record<string, unknown> = {}) =>
  db.insert(aiRequests).values({
    id: crypto.randomUUID(),
    examId: crypto.randomUUID(),
    submissionId: null,
    kind: 'grade',
    model: 'fake',
    promptVersion: 1,
    attempt: 1,
    inputTokens: 0,
    outputTokens: 0,
    neurons,
    status: 'ok',
    error: null,
    latencyMs: 1,
    createdAt,
    ...over,
  });

const status = (client: Client, examId: string) =>
  client.request('GET', `/exams/${examId}/ai-status`);

async function setup() {
  await db.delete(aiRequests);
  await db.delete(jobs);
  clock.set(NOW);
  onTestFinished(() => clock.set(null));
  return seedLoadExam(db, { students: 2, perTask: 1, closed: true });
}

describe('grading.aiStatus', () => {
  it("counts this exam's grading jobs and the Neurons of all exams today", async () => {
    const exam = await setup();
    const other = await seedLoadExam(db, { students: 1, perTask: 1 });
    await addJobs(db, exam, ['queued', 'running', 'failed', 'done', 'queued']);
    await addJobs(db, other, ['queued', 'failed']);
    await addRequest(200, NOW - MINUTE);
    await addRequest(50, Date.parse('2026-12-02T00:00:00.000Z'), { kind: 'trial' });
    await addRequest(7000, Date.parse('2026-12-01T23:59:59.999Z'));

    const res = await status(professor, exam.examId);

    expect(res.status).toBe(200);
    expect(AiStatus.parse(await res.json())).toEqual({
      jobsQueued: 3,
      jobsFailed: 1,
      neuronsUsedToday: 250,
      dailyBudget: LIMITS.aiDailyGradingBudget,
      // the average is (200 + 7000) / 2, so today still holds 2 of the 3 queued jobs
      estimatedFinish: new Date(TOMORROW + MINUTE).toISOString(),
    });
  });

  it('counts a job as failed while only its onFailed is tried again', async () => {
    const exam = await setup();
    await addJobs(db, exam, ['queued', 'running', 'done']);
    await db.update(jobs).set({ attempts: LIMITS.jobMaxAttempts });
    // the running one is on its fifth attempt, which can still succeed
    expect(await (await status(professor, exam.examId)).json()).toMatchObject({
      jobsQueued: 1,
      jobsFailed: 1,
    });
    // a sixth attempt runs only onFailed
    await db.update(jobs).set({ attempts: LIMITS.jobMaxAttempts + 1 });
    expect(await (await status(professor, exam.examId)).json()).toMatchObject({
      jobsQueued: 0,
      jobsFailed: 2,
    });
  });

  it('averages only the last 20 successful gradings', async () => {
    const exam = await setup();
    await addJobs(db, exam, ['queued']);
    // older than the last 20, so its cost doesn't count
    await addRequest(1_000_000, NOW - 2 * DAY);
    for (let i = 0; i < 20; i++) await addRequest(1, NOW - DAY + i);
    await addRequest(1_000_000, NOW - DAY + 30, { status: 'invalid' });
    await addRequest(1_000_000, NOW - DAY + 31, { kind: 'trial' });

    const body = AiStatus.parse(await (await status(professor, exam.examId)).json());

    expect(body.estimatedFinish).toBe(new Date(NOW + MINUTE).toISOString());
  });

  it('has no estimate for an exam without jobs', async () => {
    const exam = await setup();
    expect(await (await status(professor, exam.examId)).json()).toEqual({
      jobsQueued: 0,
      jobsFailed: 0,
      neuronsUsedToday: 0,
      dailyBudget: LIMITS.aiDailyGradingBudget,
      estimatedFinish: null,
    });
  });

  it.each([
    ['a signed-out caller', () => null, 401, 'UNAUTHENTICATED'],
    ['a non-member', () => outsider, 404, 'NOT_FOUND'],
    ['a student of the exam', () => student, 403, 'FORBIDDEN'],
  ])('refuses %s', async (_, client, code, error) => {
    const exam = await setup();
    const caller = client();
    const res = caller
      ? await status(caller, exam.examId)
      : await app.request(`/api/exams/${exam.examId}/ai-status`, {}, env);
    expect(res.status).toBe(code);
    expect(ApiErrorBody.parse(await res.json()).error.code).toBe(error);
  });

  it('reads rows that grow with the exam, not with other exams (CAP-8)', async () => {
    await db.delete(aiRequests);
    await db.delete(jobs);
    clock.set(NOW);
    onTestFinished(() => clock.set(null));
    // The two reads of ai_requests are global (ADR-006, ADR6-5): today's calls and the last 20,
    // whatever the exam. The test below shows they don't grow with older calls; they are filled
    // once here, so a second exam doesn't add to them.
    let filled = false;
    await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      closed: true,
      path: (exam) => `/exams/${exam.examId}/ai-status`,
      setup: async (base, exam) => {
        await addJobs(base, exam, Array<JobStatus>(40).fill('queued'));
        if (filled) return;
        filled = true;
        for (let i = 0; i < 30; i++) {
          await addRequest(1, NOW - i * MINUTE);
          await addRequest(1, NOW - 2 * DAY - i * MINUTE);
        }
      },
    });
  });

  it('reads no more of ai_requests as older calls pile up (CAP-8)', async () => {
    const exam = await setup();
    await addJobs(db, exam, ['queued']);
    for (let i = 0; i < 25; i++) await addRequest(1, NOW - i * MINUTE);
    const { cookie } = professor;
    const rowsRead = async () => {
      const counted = countRowsRead();
      const res = await app.request(
        `/api/exams/${exam.examId}/ai-status`,
        { headers: { Cookie: cookie, Origin: env.APP_ORIGIN } },
        counted.env,
      );
      expect(res.status).toBe(200);
      return counted.statements.reduce((sum, s) => sum + s.rows, 0);
    };
    const before = await rowsRead();

    // older than today and than the last 20: neither read may reach them
    for (let i = 0; i < 100; i++) await addRequest(1, NOW - 3 * DAY - i * MINUTE);

    expect(await rowsRead()).toBe(before);
  });
});
