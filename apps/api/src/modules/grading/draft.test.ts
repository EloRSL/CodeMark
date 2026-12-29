import {
  AiDraftResponse,
  ApiErrorBody,
  DEFAULT_SETTINGS,
  DraftRequest,
  LIMITS,
  Task,
  type ExamContent,
} from '@codemark/contracts';
import { DEMO_USERS } from '@codemark/core';
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import { examMembers, exams } from '../../db/schema';
import { clock } from '../../platform/clock';
import { AiTimeLimitError } from './answer';
import { buildDraftMessages } from './draftPrompt';
import { createAiProvider, DRAFT_PROMPT_VERSION } from './index';
import { aiRequests } from './schema';
import { stoppedCallNeurons } from './workersAi';

const db = createDb(env.DB);
const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-02T15:00:00.000Z');
const MIDNIGHT = Date.parse('2026-12-02T00:00:00.000Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const TASK = id(201); // has a hidden test
const NO_HIDDEN = id(202);
const EMPTY = id(203);
const SQL = id(204);

const draft: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      id: TASK,
      title: 'Sum of digits',
      instructions: 'Print the sum of the digits.',
      tips: 'Tip: use abs.',
      starterCode: '# starter',
      timeLimitMs: 2000,
      criteria: [{ id: id(301), name: 'Loop', description: 'for', maxPoints: 3, kind: 'ai' }],
      tests: [
        { id: id(401), visibility: 'public', input: '7123\n', expectedOutput: '13\n' },
        { id: id(402), visibility: 'hidden', input: 'SECRET-IN\n', expectedOutput: 'SECRET-OUT\n' },
      ],
    },
    {
      id: NO_HIDDEN,
      title: 'Echo',
      instructions: 'Print the input.',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [{ id: id(302), name: 'Echo', description: '', maxPoints: 1, kind: 'ai' }],
      tests: [{ id: id(403), visibility: 'public', input: 'a\n', expectedOutput: 'a\n' }],
    },
    {
      id: EMPTY,
      title: 'Not written yet',
      instructions: ' \n\t',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [{ id: id(303), name: 'Any', description: '', maxPoints: 1, kind: 'ai' }],
      tests: [],
    },
    {
      id: SQL,
      title: 'Average',
      language: 'sql',
      instructions: 'Select the average.',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [{ id: id(304), name: 'Any', description: '', maxPoints: 1, kind: 'ai' }],
      tests: [],
    },
  ],
};

/** An exam with the draft above and no version: drafts come from the draft. */
async function addExam(professorIsMember = true) {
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

const pathOf = (examId: string, taskId = TASK) => `/exams/${examId}/tasks/${taskId}/ai-draft`;
const ask = (examId: string, part: 'rubric' | 'tests', taskId = TASK) =>
  professor.request('POST', pathOf(examId, taskId), { part });
const errorOf = async (res: Response) => [
  res.status,
  ApiErrorBody.parse(await res.json()).error.code,
];
const aiRows = () => db.select().from(aiRequests).orderBy(asc(aiRequests.attempt));
const spyOn = (method: 'draftRubric' | 'draftTests') => vi.spyOn(createAiProvider(env), method);
const usage = (neurons: number) => ({ model: 'm', inputTokens: 100, outputTokens: 20, neurons });
const reply = (answer: unknown, neurons: number) => ({
  raw: typeof answer === 'string' ? answer : JSON.stringify(answer),
  usage: usage(neurons),
});
const criterion = (name: string, maxPoints: number) => ({
  name,
  description: `${name} earns the points.`,
  maxPoints,
  kind: 'ai',
});
const spent = (neurons: number, createdAt: number, kind: 'grade' | 'trial' | 'draft') =>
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

describe('grading.draft', () => {
  it('refuses test drafts for an SQL task and calls no AI', async () => {
    const examId = await addExam();
    expect(await errorOf(await ask(examId, 'tests', SQL))).toEqual([400, 'BAD_REQUEST']);
    expect(await aiRows()).toEqual([]);
    const ai = spyOn('draftRubric');
    expect((await ask(examId, 'rubric', SQL)).status).toBe(200);
    expect(ai.mock.calls[0]![0].language).toBe('sql');
  });

  it('drafts a rubric and tests with the AI fake, each item with a new ID', async () => {
    const examId = await addExam();

    const rubric = AiDraftResponse.parse(await (await ask(examId, 'rubric')).json());
    const tests = AiDraftResponse.parse(await (await ask(examId, 'tests')).json());

    const noId = <T extends { id: string }>(item: T) => ({ ...item, id: undefined });
    expect(rubric.part === 'rubric' && rubric.criteria.map(noId)).toEqual([
      expect.objectContaining({ name: 'Correct result', maxPoints: 2, kind: 'runs' }),
      expect.objectContaining({ name: 'Clear code', maxPoints: 1, kind: 'ai' }),
      expect.objectContaining({ name: 'Reads the input', maxPoints: 1, kind: 'ai' }),
    ]);
    expect(tests.part === 'tests' && tests.tests.map(noId)).toEqual([
      { id: undefined, visibility: 'public', input: '1\n', expectedOutput: '1\n' },
      { id: undefined, visibility: 'hidden', input: '2\n', expectedOutput: '2\n' },
      { id: undefined, visibility: 'hidden', input: '3\n', expectedOutput: '3\n' },
    ]);
    expect([rubric.neuronsUsed, rubric.model, tests.neuronsUsed, tests.model]).toEqual([
      0,
      'fake',
      0,
      'fake',
    ]);
    const ids = [
      ...(rubric.part === 'rubric' ? rubric.criteria : []),
      ...(tests.part === 'tests' ? tests.tests : []),
    ].map((item) => item.id);
    expect(new Set(ids).size).toBe(6);
    const taken = [...draft.tasks.flatMap((t) => [...t.criteria, ...t.tests]).map((x) => x.id)];
    expect(ids.some((x) => taken.includes(x))).toBe(false);
  });

  it('leaves out a "runs" criterion without a hidden test, so the accepted rubric saves', async () => {
    const examId = await addExam();
    const ai = spyOn('draftRubric');

    const body = AiDraftResponse.parse(await (await ask(examId, 'rubric', NO_HIDDEN)).json());

    expect(ai.mock.calls[0]![0].hasHiddenTests).toBe(false);
    if (body.part !== 'rubric') throw new Error('expected a rubric');
    expect(body.criteria.map((c) => c.kind)).toEqual(['ai', 'ai']);
    // accepting replaces the task's criteria (rule 4); exams.saveDraft then checks the task
    const task = draft.tasks.find((t) => t.id === NO_HIDDEN)!;
    expect(Task.safeParse({ ...task, criteria: body.criteria }).success).toBe(true);
  });

  it('records each call as a draft with its prompt version, and stores nothing else', async () => {
    const examId = await addExam();

    expect((await ask(examId, 'tests')).status).toBe(200);

    expect(await aiRows()).toEqual([
      expect.objectContaining({
        examId,
        submissionId: null,
        kind: 'draft',
        promptVersion: DRAFT_PROMPT_VERSION, // same as PROMPT_VERSION (1) until a prompt changes
        attempt: 1,
        status: 'ok',
        createdAt: NOW,
      }),
    ]);
    const stored = await db.select().from(exams).where(eq(exams.id, examId)).get();
    expect(stored!.draft).toEqual(draft);
    expect(stored!.updatedAt).toBe(NOW);
  });

  it('sends the AI only the title, the instructions and whether a hidden test exists (G7)', async () => {
    const examId = await addExam();
    const ai = spyOn('draftTests');

    expect((await ask(examId, 'tests')).status).toBe(200);

    const request = ai.mock.calls[0]![0];
    expect(DraftRequest.parse(request)).toEqual(request);
    expect(request).toEqual({
      task: { title: 'Sum of digits', instructions: 'Print the sum of the digits.' },
      hasHiddenTests: true,
    });
    const sent = JSON.stringify(ai.mock.calls[0]);
    const { id: userId, name, email } = professor.me;
    for (const secret of ['SECRET', '7123', 'Tip', 'Loop', examId, userId, name, email]) {
      expect(sent).not.toContain(secret);
    }
  });

  it('answers 404 for a task that is not in the draft', async () => {
    const examId = await addExam();
    const ai = spyOn('draftRubric');
    expect(await errorOf(await ask(examId, 'rubric', id(999)))).toEqual([404, 'NOT_FOUND']);
    // a task of another exam that this professor may also edit
    const other = await addExam();
    await db
      .update(exams)
      .set({ draft: { ...draft, tasks: [{ ...draft.tasks[0]!, id: id(998) }] } })
      .where(eq(exams.id, other));
    expect(await errorOf(await ask(examId, 'rubric', id(998)))).toEqual([404, 'NOT_FOUND']);
    expect(ai).not.toHaveBeenCalled();
  });

  it('answers 400 when the instructions are empty after trimming', async () => {
    const examId = await addExam();
    const ai = spyOn('draftRubric');
    expect(await errorOf(await ask(examId, 'rubric', EMPTY))).toEqual([400, 'BAD_REQUEST']);
    expect(ai).not.toHaveBeenCalled();
    const wrongPart = await professor.request('POST', pathOf(examId), { part: 'solution' });
    expect(await errorOf(wrongPart)).toEqual([400, 'BAD_REQUEST']);
  });

  it("answers 422 once today's Neurons of all exams reach the daily quota", async () => {
    const examId = await addExam();
    const ai = spyOn('draftRubric');
    await spent(LIMITS.aiDailyNeuronQuota - 1, NOW, 'grade');
    expect((await ask(examId, 'rubric')).status).toBe(200);
    await spent(1, MIDNIGHT, 'grade');
    expect(await errorOf(await ask(examId, 'rubric'))).toEqual([422, 'LIMIT_EXCEEDED']);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("answers 422 once today's trials and drafts reach the quota minus the grading budget", async () => {
    const examId = await addExam();
    const ai = spyOn('draftTests');
    const forBoth = LIMITS.aiDailyNeuronQuota - LIMITS.aiDailyGradingBudget;
    await spent(forBoth, MIDNIGHT - 1, 'draft'); // yesterday
    await spent(forBoth - 2, NOW, 'trial');
    await spent(1, NOW, 'draft');
    expect((await ask(examId, 'tests')).status).toBe(200);
    await spent(1, NOW, 'draft');
    expect(await errorOf(await ask(examId, 'tests'))).toEqual([422, 'LIMIT_EXCEEDED']);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it('retries once with the error attached, and counts the Neurons of both calls', async () => {
    const examId = await addExam();
    const sixWords = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => criterion(n, 1));
    const ai = spyOn('draftRubric')
      .mockResolvedValueOnce(reply({ criteria: sixWords }, 5)) // one criterion too many
      .mockResolvedValueOnce(reply({ criteria: sixWords.slice(0, 2) }, 7));

    const body = AiDraftResponse.parse(await (await ask(examId, 'rubric')).json());

    expect(body).toMatchObject({ part: 'rubric', neuronsUsed: 12, model: 'm' });
    expect(body.part === 'rubric' && body.criteria.map((c) => c.name)).toEqual(['A', 'B']);
    expect(ai.mock.calls.map((c) => c[1])).toEqual([
      undefined,
      `Give ${LIMITS.draftCriteria.min} to ${LIMITS.draftCriteria.max} criteria, got 7.`,
    ]);
    expect((await aiRows()).map((r) => [r.kind, r.attempt, r.status, r.neurons])).toEqual([
      ['draft', 1, 'invalid', 5],
      ['draft', 2, 'ok', 7],
    ]);
  });

  it.each([
    ['is not JSON', 'Here is a rubric: clear code.'],
    ['misses a field', { criteria: [{ name: 'A', maxPoints: 1, kind: 'ai' }] }],
  ])('answers 503 when the answer %s twice, and shows no draft', async (_, answer) => {
    const examId = await addExam();
    const ai = spyOn('draftRubric').mockResolvedValue(reply(answer, 3));

    expect(await errorOf(await ask(examId, 'rubric'))).toEqual([503, 'AI_UNAVAILABLE']);

    expect(ai).toHaveBeenCalledTimes(2);
    expect((await aiRows()).map((r) => [r.attempt, r.status])).toEqual([
      [1, 'invalid'],
      [2, 'invalid'],
    ]);
  });

  it('answers 503 and records the estimate of a stopped call, 0 for another failure', async () => {
    const examId = await addExam();
    spyOn('draftTests').mockRejectedValueOnce(new AiTimeLimitError('Workers AI stopped', 960.5));
    expect(await errorOf(await ask(examId, 'tests'))).toEqual([503, 'AI_UNAVAILABLE']);
    spyOn('draftTests').mockRejectedValueOnce('3040: Capacity temporarily exceeded');
    expect(await errorOf(await ask(examId, 'tests'))).toEqual([503, 'AI_UNAVAILABLE']);

    const rows = await db.select().from(aiRequests).orderBy(asc(aiRequests.neurons));
    expect(rows.map((r) => [r.kind, r.status, r.neurons, r.error])).toEqual([
      ['draft', 'error', 0, '3040: Capacity temporarily exceeded'],
      ['draft', 'error', 960.5, 'Workers AI stopped'],
    ]);
  });

  it('answers 503 when the retry fails after a bad first answer', async () => {
    const examId = await addExam();
    spyOn('draftTests')
      .mockResolvedValueOnce(reply('not JSON', 4))
      .mockRejectedValueOnce(new Error('3040: Capacity temporarily exceeded'));

    expect(await errorOf(await ask(examId, 'tests'))).toEqual([503, 'AI_UNAVAILABLE']);

    expect((await aiRows()).map((r) => [r.attempt, r.status, r.neurons])).toEqual([
      [1, 'invalid', 4],
      [2, 'error', 0],
    ]);
  });

  it('answers 500, not 503, when recording a good answer fails (G21)', async () => {
    const examId = await addExam();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
        body: JSON.stringify({ part: 'rubric' }),
      },
      { ...env, DB },
      createExecutionContext(),
    );

    expect(await errorOf(res)).toEqual([500, 'INTERNAL']);
    expect(
      logged.mock.calls.flat().some((a) => a instanceof Error && a.message === 'D1 is full'),
    ).toBe(true);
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
        body: JSON.stringify({ part: 'tests' }),
      },
      env,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0]![0];
    expect((await aiRows()).map((r) => [r.kind, r.status])).toEqual([['draft', 'ok']]);
  });

  it('refuses a signed-out caller, another exam and a student of the exam', async () => {
    const examId = await addExam();
    const ai = spyOn('draftRubric');
    const signedOut = await app.request(
      `/api${pathOf(examId)}`,
      { method: 'POST', headers: { Origin: env.APP_ORIGIN }, body: '{"part":"rubric"}' },
      env,
    );
    expect(await errorOf(signedOut)).toEqual([401, 'UNAUTHENTICATED']);
    expect(await errorOf(await ask(await addExam(false), 'rubric'))).toEqual([404, 'NOT_FOUND']);
    const asStudent = await student.request('POST', pathOf(examId), { part: 'rubric' });
    expect(await errorOf(asStudent)).toEqual([403, 'FORBIDDEN']);
    expect(ai).not.toHaveBeenCalled();
  });

  it("reads no more as the class grows, and only today's ai_requests of other exams (CAP-8)", async () => {
    await spent(1, NOW - 1, 'draft');
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      method: 'POST',
      path: (exam) => pathOf(exam.examId, exam.taskIds[0]),
      body: () => ({ part: 'rubric' }),
      setup: async () => {
        for (let i = 0; i < 40; i++) await spent(1, MIDNIGHT - 1 - i, 'draft');
      },
    });
  });
});

describe("grading.draft's time limit", () => {
  const ANSWER_WITHIN_MS = LIMITS.requestMs - 5_000;
  const never = () => new Promise<never>(() => {});

  /** Only the timers are fake, so D1 still answers. Resolves when the AI is called. */
  function hang(method: 'draftRubric' | 'draftTests') {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let reached = () => {};
    const called = new Promise<void>((resolve) => (reached = resolve));
    spyOn(method).mockImplementationOnce(() => {
      reached();
      return never();
    });
    return called;
  }

  it('stops waiting 5 seconds before the app does, and records the call', async () => {
    const examId = await addExam();
    const called = hang('draftRubric');
    const res = ask(examId, 'rubric');
    await called;

    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    expect((await aiRows()).map((r) => [r.kind, r.status, r.error])).toEqual([
      ['draft', 'error', "The AI didn't answer in time"],
    ]);
  });

  it("gives the retry only the time the first call left, and none once it's gone", async () => {
    const examId = await addExam();
    const ai = spyOn('draftTests').mockImplementationOnce(async () => {
      clock.set(NOW + ANSWER_WITHIN_MS); // the answer came at the very end
      return reply('not JSON', 5);
    });

    expect(await errorOf(await ask(examId, 'tests'))).toEqual([503, 'AI_UNAVAILABLE']);

    expect(ai).toHaveBeenCalledTimes(1);
    expect((await aiRows()).map((r) => [r.attempt, r.status, r.error])).toEqual([
      [1, 'invalid', 'The answer is not valid JSON.'],
      [2, 'error', 'No time was left for the AI call'],
    ]);
  });

  it('counts an upper estimate of the draft prompt for a Workers AI call it stopped', async () => {
    const examId = await addExam();
    const provider = createAiProvider(env) as { name: string };
    provider.name = 'workers-ai'; // the fake's calls cost nothing, so only Workers AI's count
    onTestFinished(() => void (provider.name = 'fake'));
    const called = hang('draftTests');
    const res = ask(examId, 'tests');
    await called;
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);

    expect(await errorOf(await res)).toEqual([503, 'AI_UNAVAILABLE']);
    const [request] = vi.mocked(createAiProvider(env).draftTests).mock.calls[0]!;
    const neurons = stoppedCallNeurons(env.AI_MODEL, buildDraftMessages('tests', request));
    expect(neurons).toBeGreaterThan(0);
    expect((await aiRows()).map((r) => [r.status, r.neurons])).toEqual([['error', neurons]]);
  });
});
