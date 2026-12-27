import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  GradingRequest,
  LIMITS,
  TrialGradeResponse,
  type ExamContent,
  type ExamPhase,
} from '@codemark/contracts';
import { buildStudentView, DEMO_USERS, expectNoHiddenData } from '@codemark/core';
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { asc } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import {
  examMembers,
  examVersions,
  exams,
  jobs,
  scoreHistory,
  scoreRecords,
} from '../../db/schema';
import { clock } from '../../platform/clock';
import { AiTimeLimitError } from './answer';
import { createAiProvider, PROMPT_VERSION } from './index';
import { buildMessages } from './prompt';
import { aiRequests } from './schema';
import { stoppedCallNeurons } from './workersAi';

const db = createDb(env.DB);
const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-02T15:00:00.000Z');
const MIDNIGHT = Date.parse('2026-12-02T00:00:00.000Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const TASK = id(201);
const RUNS_ONLY = id(202);
const LOOP = id(302); // first in the rubric, but not the lowest ID
const READS = id(301);
const code = '\nn = int(input())\nprint(n)\n';

const draft: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      id: RUNS_ONLY,
      title: 'Only tests',
      instructions: 'Print nothing.',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [{ id: id(304), name: 'Runs', description: '', maxPoints: 1, kind: 'runs' }],
      tests: [],
    },
    {
      id: TASK,
      title: 'Sum of digits',
      instructions: 'Print the sum of the digits.',
      tips: 'Tip: use abs.',
      starterCode: '# starter',
      timeLimitMs: 2000,
      criteria: [
        { id: LOOP, name: 'Loop', description: 'for or while', maxPoints: 3, kind: 'ai' },
        { id: id(303), name: 'Runs', description: 'hidden tests', maxPoints: 4, kind: 'runs' },
        { id: READS, name: 'Reads input', description: 'one integer', maxPoints: 1, kind: 'ai' },
      ],
      tests: [
        { id: id(401), visibility: 'public', input: '7123\n', expectedOutput: '13\n' },
        { id: id(402), visibility: 'hidden', input: '-9945\n', expectedOutput: '27\n' },
        { id: id(403), visibility: 'hidden', input: 'four\n', expectedOutput: 'not a number\n' },
      ],
    },
  ],
};

/** An exam with the draft above. It has no version, so whatever is graded comes from the draft. */
async function addExam(over: Partial<typeof exams.$inferInsert> = {}, professorIsMember = true) {
  const examId = crypto.randomUUID();
  await db.insert(exams).values({
    id: examId,
    title: 'Programming 1 midterm',
    joinCode: examId.slice(0, 9),
    opensAt: NOW + HOUR,
    closesAt: NOW + 2 * HOUR,
    phase: 'draft',
    settings: DEFAULT_SETTINGS,
    draft,
    createdBy: DEMO_USERS.professor.id,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  });
  const member = { examId, joinedAt: NOW };
  await db
    .insert(examMembers)
    .values([
      { ...member, userId: DEMO_USERS.student1.id, role: 'student', enrolmentNo: '12345678' },
      ...(professorIsMember
        ? [{ ...member, userId: DEMO_USERS.professor.id, role: 'professor' as const }]
        : []),
    ]);
  return examId;
}

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let student: Client;

const pathOf = (examId: string, taskId = TASK) => `/exams/${examId}/tasks/${taskId}/trial-grade`;
const trial = (examId: string, taskId = TASK, body: unknown = { code }) =>
  professor.request('POST', pathOf(examId, taskId), body);
const errorOf = async (res: Response) => [
  res.status,
  ApiErrorBody.parse(await res.json()).error.code,
];
const aiRows = () => db.select().from(aiRequests).orderBy(asc(aiRequests.attempt));
const spyOnAi = () => vi.spyOn(createAiProvider(env), 'suggestScores');

const usage = (neurons: number) => ({ model: 'm', inputTokens: 100, outputTokens: 20, neurons });
const bad = (neurons: number) => ({ raw: 'I think it is fine.', usage: usage(neurons) });
// in another order than the rubric, with a quote that isn't in the code for LOOP
const good = (neurons: number) => ({
  raw: JSON.stringify({
    criteria: [
      {
        criterionId: READS,
        points: 1,
        reason: 'Reads it.',
        quotes: [{ line: 2, text: 'n = int(input())' }],
      },
      {
        criterionId: LOOP,
        points: 0.5,
        reason: 'No loop.',
        quotes: [{ line: 3, text: 'for d in n:' }],
      },
    ],
    runs: { smallTypo: true, reason: 'A typo.' },
  }),
  usage: usage(neurons),
});

const spent = (neurons: number, createdAt: number, kind: 'grade' | 'trial' | 'draft' = 'grade') =>
  db.insert(aiRequests).values({
    id: crypto.randomUUID(),
    examId: crypto.randomUUID(),
    kind,
    model: 'fake',
    promptVersion: 1,
    attempt: 1,
    inputTokens: 0,
    outputTokens: 0,
    neurons,
    status: 'ok',
    latencyMs: 1,
    createdAt,
  });

beforeAll(async () => {
  professor = await signIn('professor');
  student = await signIn('student1');
});
beforeEach(async () => {
  clock.set(NOW);
  await db.delete(aiRequests);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clock.set(null);
});

describe('grading.trial', () => {
  it('grades the code for a draft that was never published, with the AI fake', async () => {
    const examId = await addExam();

    const res = await trial(examId);

    expect(res.status).toBe(200);
    const suggestion = {
      reason: 'Fake grader: no tests ran.',
      quotes: [{ line: 2, text: 'n = int(input())' }],
      source: 'ai',
      flagged: false,
    };
    expect(await res.json()).toEqual({
      suggestions: [
        { criterionId: LOOP, points: 1.5, ...suggestion },
        { criterionId: READS, points: 0.5, ...suggestion },
      ],
      neuronsUsed: 0,
      model: 'fake',
    });
  });

  it("answers with each criterion's own suggestion, in the rubric's order", async () => {
    const examId = await addExam();
    spyOnAi().mockResolvedValue(good(12.5));

    const body = TrialGradeResponse.parse(await (await trial(examId)).json());

    expect(body).toEqual({
      suggestions: [
        {
          criterionId: LOOP,
          points: 0.5,
          reason: 'No loop.',
          quotes: [],
          source: 'ai',
          flagged: true,
        },
        {
          criterionId: READS,
          points: 1,
          reason: 'Reads it.',
          quotes: [{ line: 2, text: 'n = int(input())' }],
          source: 'ai',
          flagged: false,
        },
      ],
      neuronsUsed: 12.5,
      model: 'm',
    });
  });

  it('records the call as a trial and stores no score records', async () => {
    const scores = [scoreRecords, scoreHistory, jobs];
    for (const table of scores) await db.delete(table); // the demo seed's
    const examId = await addExam();
    spyOnAi().mockResolvedValue(good(12.5));

    expect((await trial(examId)).status).toBe(200);

    expect(await aiRows()).toEqual([
      {
        id: expect.any(String),
        examId,
        submissionId: null,
        kind: 'trial',
        model: 'm',
        promptVersion: PROMPT_VERSION,
        attempt: 1,
        inputTokens: 100,
        outputTokens: 20,
        neurons: 12.5,
        status: 'ok',
        error: null,
        latencyMs: expect.any(Number),
        createdAt: NOW,
      },
    ]);
    for (const table of scores) expect(await db.select().from(table)).toEqual([]);
  });

  it.each<[string, ExamPhase, number, number, number | null]>([
    ['draft', 'draft', 1, 2, null],
    ['scheduled', 'published', 1, 2, null],
    ['open', 'published', -1, 1, null],
    ['closed', 'published', -2, -1, NOW - HOUR],
    ['released', 'released', -2, -1, NOW - HOUR],
  ])('is allowed when the exam is %s', async (_, phase, opens, closes, closedAt) => {
    const times = { opensAt: NOW + opens * HOUR, closesAt: NOW + closes * HOUR, closedAt };
    const examId = await addExam({ phase, ...times });
    expect((await trial(examId)).status).toBe(200);
  });

  it('answers 404 for a task that is only in the published version, or in no exam', async () => {
    const examId = await addExam({
      phase: 'published',
      currentVersion: 1,
      draft: { ...draft, tasks: [draft.tasks[0]!] },
    });
    await db.insert(examVersions).values({
      examId,
      version: 1,
      snapshot: draft,
      studentView: buildStudentView(draft),
      note: '',
      createdAt: NOW,
    });
    expect(await errorOf(await trial(examId))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(await trial(examId, id(299)))).toEqual([404, 'NOT_FOUND']);
    expect(await aiRows()).toEqual([]);
  });

  it('answers 400 for a task without an "ai" criterion, and for too much code', async () => {
    const examId = await addExam();
    const ai = spyOnAi();
    expect(await errorOf(await trial(examId, RUNS_ONLY))).toEqual([400, 'BAD_REQUEST']);
    const tooLong = { code: 'a'.repeat(LIMITS.codeBytes + 1) };
    expect(await errorOf(await trial(examId, TASK, tooLong))).toEqual([400, 'BAD_REQUEST']);
    expect(ai).not.toHaveBeenCalled();
  });

  it("answers 422 once today's Neurons of all exams reach the daily quota", async () => {
    const examId = await addExam();
    const ai = spyOnAi();
    await spent(LIMITS.aiDailyNeuronQuota, MIDNIGHT - 1); // yesterday
    // past the budget of the grading jobs: the rest of the quota is for trial grading
    await spent(LIMITS.aiDailyNeuronQuota - 1, MIDNIGHT);
    expect((await trial(examId)).status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(1);

    await spent(1, NOW);

    expect(await errorOf(await trial(examId))).toEqual([422, 'LIMIT_EXCEEDED']);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("answers 422 once today's trials and drafts reach the quota minus the grading budget", async () => {
    const examId = await addExam();
    const ai = spyOnAi();
    const forTrials = LIMITS.aiDailyNeuronQuota - LIMITS.aiDailyGradingBudget;
    await spent(forTrials, MIDNIGHT - 1, 'trial'); // yesterday
    // grading jobs' Neurons count only for the whole quota
    await spent(LIMITS.aiDailyGradingBudget - 1, NOW, 'grade');
    await spent(forTrials - 1, MIDNIGHT, 'trial');
    expect((await trial(examId)).status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(1);

    await spent(1, NOW, 'draft'); // AI drafts share the trials' Neurons; all still below the quota

    expect(await errorOf(await trial(examId))).toEqual([422, 'LIMIT_EXCEEDED']);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it('records the estimate of a call stopped by its time limit, and 0 for another failure', async () => {
    const examId = await addExam();
    spyOnAi().mockRejectedValueOnce(new AiTimeLimitError('Workers AI stopped', 960.5));
    expect(await errorOf(await trial(examId))).toEqual([503, 'AI_UNAVAILABLE']);
    spyOnAi().mockRejectedValueOnce(new Error('3040: Capacity temporarily exceeded'));
    expect(await errorOf(await trial(examId))).toEqual([503, 'AI_UNAVAILABLE']);

    const rows = await db.select().from(aiRequests).orderBy(asc(aiRequests.neurons));
    expect(rows.map((r) => [r.status, r.inputTokens, r.outputTokens, r.neurons, r.error])).toEqual([
      ['error', 0, 0, 0, '3040: Capacity temporarily exceeded'],
      ['error', 0, 0, 960.5, 'Workers AI stopped'],
    ]);
  });

  it('keeps going when the browser leaves, until the call is recorded (waitUntil)', async () => {
    const examId = await addExam();
    const ctx = createExecutionContext();
    const waitUntil = vi.spyOn(ctx, 'waitUntil');
    const res = await app.request(
      `/api${pathOf(examId)}`,
      {
        method: 'POST',
        headers: { Cookie: professor.cookie, Origin: env.APP_ORIGIN },
        body: JSON.stringify({ code }),
      },
      env,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0]![0];
    expect((await aiRows()).map((r) => [r.kind, r.status])).toEqual([['trial', 'ok']]);
  });

  it('retries once with the error attached, and counts the Neurons of both calls', async () => {
    const examId = await addExam();
    const ai = spyOnAi().mockResolvedValueOnce(bad(5)).mockResolvedValueOnce(good(7));

    const body = TrialGradeResponse.parse(await (await trial(examId)).json());

    expect(body.neuronsUsed).toBe(12);
    expect(body.suggestions.map((s) => s.points)).toEqual([0.5, 1]);
    expect(ai.mock.calls.map((c) => c[1])).toEqual([undefined, 'The answer is not valid JSON.']);
    expect((await aiRows()).map((r) => [r.kind, r.attempt, r.status, r.neurons])).toEqual([
      ['trial', 1, 'invalid', 5],
      ['trial', 2, 'ok', 7],
    ]);
  });

  it('answers 503 when the answer fails the checks twice', async () => {
    const examId = await addExam();
    const ai = spyOnAi().mockResolvedValue(bad(5));

    expect(await errorOf(await trial(examId))).toEqual([503, 'AI_UNAVAILABLE']);

    expect(ai).toHaveBeenCalledTimes(2);
    expect((await aiRows()).map((r) => [r.attempt, r.status])).toEqual([
      [1, 'invalid'],
      [2, 'invalid'],
    ]);
  });

  it.each([
    ['an error', new Error('3040: Capacity temporarily exceeded')],
    ['something else', '3040: Capacity temporarily exceeded'],
  ])('answers 503 and records why when the provider fails with %s', async (_, failure) => {
    const examId = await addExam();
    const ai = spyOnAi().mockRejectedValue(failure);

    expect(await errorOf(await trial(examId))).toEqual([503, 'AI_UNAVAILABLE']);

    expect(ai).toHaveBeenCalledTimes(1);
    expect(await aiRows()).toEqual([
      expect.objectContaining({
        kind: 'trial',
        submissionId: null,
        status: 'error',
        error: '3040: Capacity temporarily exceeded',
        neurons: 0,
      }),
    ]);
  });

  it('answers 500, not 503, when recording a good answer fails (G21)', async () => {
    const examId = await addExam();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // our database failing is no AI outage: the caller gets INTERNAL and the log the cause
    const DB = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') {
          return (query: string) => {
            if (query.startsWith('insert into "ai_requests"')) throw new Error('D1 is full');
            return target.prepare(query);
          };
        }
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });

    const res = await app.request(
      `/api${pathOf(examId)}`,
      {
        method: 'POST',
        headers: { Cookie: professor.cookie, Origin: env.APP_ORIGIN },
        body: JSON.stringify({ code }),
      },
      { ...env, DB },
      createExecutionContext(),
    );

    expect(await errorOf(res)).toEqual([500, 'INTERNAL']);
    expect(
      logged.mock.calls.flat().some((a) => a instanceof Error && a.message === 'D1 is full'),
    ).toBe(true);
  });

  it('refuses a signed-out caller, another exam and a student of the exam', async () => {
    const examId = await addExam();
    const ai = spyOnAi();
    const signedOut = await app.request(
      `/api${pathOf(examId)}`,
      { method: 'POST', headers: { Origin: env.APP_ORIGIN }, body: JSON.stringify({ code }) },
      env,
    );
    expect(await errorOf(signedOut)).toEqual([401, 'UNAUTHENTICATED']);
    expect(await errorOf(await trial(await addExam({}, false)))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(await student.request('POST', pathOf(examId), { code }))).toEqual([
      403,
      'FORBIDDEN',
    ]);
    expect(ai).not.toHaveBeenCalled();
  });

  it('sends the AI no name, test input or expected output (SEC-10)', async () => {
    const examId = await addExam();
    const ai = spyOnAi();

    expect((await trial(examId)).status).toBe(200);

    const request = ai.mock.calls[0]![0];
    expect(GradingRequest.parse(request)).toEqual(request);
    expect(request).toEqual({
      task: { title: 'Sum of digits', instructions: 'Print the sum of the digits.' },
      criteria: [
        { id: LOOP, name: 'Loop', description: 'for or while', maxPoints: 3 },
        { id: READS, name: 'Reads input', description: 'one integer', maxPoints: 1 },
      ],
      numberedCode: '1: \n2: n = int(input())\n3: print(n)\n4: ',
      check: null,
    });
    // a public test's data is no secret from a student, but it doesn't go to the AI either
    const asHidden = (t: ExamContent['tasks'][number]['tests'][number]) => ({
      ...t,
      visibility: 'hidden' as const,
    });
    expectNoHiddenData(request, {
      ...draft,
      tasks: draft.tasks.map((t) => ({ ...t, tests: t.tests.map(asHidden) })),
    });
    const sent = JSON.stringify(request);
    const { id: userId, name, email } = professor.me;
    for (const secret of [userId, name, email, examId, student.me.name, '12345678']) {
      expect(sent).not.toContain(secret);
    }
  });

  it("reads no more as the class grows, and only today's ai_requests of other exams (CAP-8)", async () => {
    await spent(1, NOW - 1);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      method: 'POST',
      path: (exam) => pathOf(exam.examId, exam.taskIds[0]),
      body: () => ({ code }),
      // older calls, more for each exam: reading them would show as growth
      setup: async () => {
        for (let i = 0; i < 40; i++) await spent(1, MIDNIGHT - 1 - i);
      },
    });
  });
});

describe("grading.trial's time limit", () => {
  const ANSWER_WITHIN_MS = LIMITS.requestMs - 5_000;
  const never = () => new Promise<never>(() => {});

  /** Only the timers are fake, so D1 still answers. Resolves `called` at the AI's nth call. */
  function hangAtCall(n: number, before?: () => Promise<ReturnType<typeof bad>>) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let reached = () => {};
    const called = new Promise<void>((resolve) => (reached = resolve));
    const ai = spyOnAi();
    for (let i = 1; i < n; i++) ai.mockImplementationOnce(before!);
    ai.mockImplementationOnce(() => {
      reached();
      return never();
    });
    return called;
  }

  it('stops waiting 5 seconds before the app does, and records the call', async () => {
    const examId = await addExam();
    const called = hangAtCall(1);
    const res = trial(examId);
    await called;

    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1);
    expect(vi.getTimerCount()).toBe(1); // still waiting
    await vi.advanceTimersByTimeAsync(1);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    expect((await aiRows()).map((r) => [r.kind, r.attempt, r.status, r.error])).toEqual([
      ['trial', 1, 'error', "The AI didn't answer in time"],
    ]);
  });

  it('counts an upper estimate for a Workers AI call it stopped', async () => {
    const task = draft.tasks.find((t) => t.id === TASK)!;
    const many = Array.from({ length: LIMITS.criteriaPerTask }, (_, n) => ({
      ...task.criteria.find((c) => c.kind === 'ai')!,
      id: id(900 + n),
    }));
    const examId = await addExam({ draft: { ...draft, tasks: [{ ...task, criteria: many }] } });
    const provider = createAiProvider(env) as { name: string };
    provider.name = 'workers-ai'; // the fake's calls cost nothing, so only Workers AI's count
    onTestFinished(() => void (provider.name = 'fake'));
    const called = hangAtCall(1);
    const res = trial(examId);
    await called;
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    const [request] = vi.mocked(createAiProvider(env).suggestScores).mock.calls[0]!;
    const neurons = stoppedCallNeurons(env.AI_MODEL, buildMessages(request), 5500);
    expect(neurons).toBeGreaterThan(0);
    expect((await aiRows()).map((r) => [r.status, r.inputTokens, r.neurons])).toEqual([
      ['error', 0, neurons],
    ]);
  });

  it('gives the retry only the time the first call left', async () => {
    const examId = await addExam();
    let firstAsked = () => {};
    const first = new Promise<void>((resolve) => (firstAsked = resolve));
    const called = hangAtCall(2, async () => {
      const slow = new Promise((resolve) => setTimeout(resolve, 10_000));
      firstAsked();
      await slow;
      clock.set(NOW + 10_000); // the clock follows the slow answer
      return bad(5);
    });
    const res = trial(examId);
    await first;
    await vi.advanceTimersByTimeAsync(10_000);
    await called;

    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 10_000 - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    expect((await aiRows()).map((r) => [r.attempt, r.status, r.neurons])).toEqual([
      [1, 'invalid', 5],
      [2, 'error', 0],
    ]);
  });

  it('starts no retry once the first answer has used up the time', async () => {
    const examId = await addExam();
    const ai = spyOnAi().mockImplementationOnce(async () => {
      clock.set(NOW + ANSWER_WITHIN_MS); // the answer came at the very end
      return bad(5);
    });

    expect(await errorOf(await trial(examId))).toEqual([503, 'AI_UNAVAILABLE']);

    expect(ai).toHaveBeenCalledTimes(1);
    expect((await aiRows()).map((r) => [r.attempt, r.status, r.error])).toEqual([
      [1, 'invalid', 'The answer is not valid JSON.'],
      [2, 'error', 'No time was left for the AI call'],
    ]);
  });

  it('calls no AI when the body took longer than the time limit', async () => {
    const examId = await addExam();
    const ai = spyOnAi();
    const body = new ReadableStream(
      {
        pull(controller) {
          clock.set(NOW + ANSWER_WITHIN_MS + 1);
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ code })));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const res = await app.request(
      `/api${pathOf(examId)}`,
      {
        method: 'POST',
        headers: { Cookie: professor.cookie, Origin: env.APP_ORIGIN },
        body,
        duplex: 'half',
      } as RequestInit,
      env,
      createExecutionContext(),
    );

    expect(await errorOf(res)).toEqual([503, 'AI_UNAVAILABLE']);
    expect(ai).not.toHaveBeenCalled();
  });

  it('counts from when the request arrived, also when its body came slowly', async () => {
    const examId = await addExam();
    const called = hangAtCall(1);
    const body = new ReadableStream(
      {
        pull(controller) {
          clock.set(NOW + 4_000);
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ code })));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const res = app.request(
      `/api${pathOf(examId)}`,
      {
        method: 'POST',
        headers: { Cookie: professor.cookie, Origin: env.APP_ORIGIN },
        body,
        duplex: 'half',
      } as RequestInit,
      env,
      createExecutionContext(),
    );
    await called;

    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 4_000 - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    expect((await aiRows())[0]!.createdAt).toBe(NOW);
  });

  it('clears its timer once the AI has answered', async () => {
    const examId = await addExam();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    expect((await trial(examId)).status).toBe(200);
    expect(vi.getTimerCount()).toBe(0);
  });
});
