import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  endpoints,
  ExamSummary,
  FinishExamResponse,
  LIMITS,
  Me,
  Member,
  type DemoUser,
} from '@codemark/contracts';
import { DEMO_USERS, sha256Hex } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import { classList, examMembers, exams, sessions, users } from '../../db/schema';
import { clock } from '../../platform/clock';
import { addMemberQuery, getMembership } from './index';
import { finishExam } from './service';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');

const demoSignIn = (user: string, workerEnv: Env = env) =>
  app.request(
    '/api/auth/demo',
    { method: 'POST', headers: { Origin: env.APP_ORIGIN }, body: JSON.stringify({ user }) },
    workerEnv,
  );

async function errorCode(res: Response) {
  return { status: res.status, code: ApiErrorBody.parse(await res.json()).error.code };
}

async function errorOf(res: Response) {
  const { code, message } = ApiErrorBody.parse(await res.json()).error;
  return { status: res.status, code, message };
}

/** The cookie's value and its attributes, in any order. */
function parseCookie(header: string | null) {
  const [pair = '', ...attributes] = (header ?? '').split('; ');
  const [name, value] = pair.split('=');
  return { name, value, attributes: [...attributes].sort() };
}

afterEach(() => {
  vi.restoreAllMocks();
  clock.set(null);
});

describe('auth.demo', () => {
  it.each(Object.entries(DEMO_USERS))('signs in %s as the seeded user', async (key, u) => {
    const { me } = await signIn(key as DemoUser);
    const { id, email, name, role, enrolmentNo } = u;
    expect(me).toEqual({ id, email, name, role, enrolmentNo, locale: 'sl', demo: true });
  });

  it('sets the SEC-5 cookie and stores only the SHA-256 of the token', async () => {
    clock.set(T0);
    const res = await demoSignIn('student1');
    const cookie = parseCookie(res.headers.get('Set-Cookie'));
    expect(cookie.name).toBe('__Host-session');
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes in base64url
    expect(cookie.attributes).toEqual(
      ['HttpOnly', 'Max-Age=1166400', 'Path=/', 'SameSite=Lax', 'Secure'].sort(),
    );

    const row = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, await sha256Hex(cookie.value!)))
      .get();
    expect(row).toEqual({
      tokenHash: await sha256Hex(cookie.value!),
      userId: DEMO_USERS.student1.id,
      createdAt: T0,
      expiresAt: T0 + LIMITS.sessionMs,
    });
  });

  it('answers 403 DEMO_DISABLED unless DEMO_MODE is "true"', async () => {
    const res = await demoSignIn('professor', { ...env, DEMO_MODE: 'false' });
    expect(await errorCode(res)).toEqual({ status: 403, code: 'DEMO_DISABLED' });
  });

  it('answers 404 when the seed did not run', async () => {
    const seeded = await db.select().from(users).where(eq(users.id, DEMO_USERS.student3.id)).get();
    await db.delete(users).where(eq(users.id, DEMO_USERS.student3.id));
    try {
      expect(await errorCode(await demoSignIn('student3'))).toEqual({
        status: 404,
        code: 'NOT_FOUND',
      });
    } finally {
      await db.insert(users).values(seeded!);
    }
  });

  it('answers 400 for an unknown demo user', async () => {
    expect(await errorCode(await demoSignIn('student9'))).toEqual({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });
});

describe('sessions', () => {
  it('last 13.5 days to the millisecond, so none ends at the hour it began', async () => {
    const day = 24 * 3_600_000;
    expect(LIMITS.sessionMs).toBe(13.5 * day);
    clock.set(T0);
    const ana = await signIn('student1');
    clock.set(T0 + LIMITS.sessionMs - 1);
    expect((await ana.request('GET', '/me')).status).toBe(200);
    clock.set(T0 + LIMITS.sessionMs);
    expect(await errorCode(await ana.request('GET', '/me'))).toEqual({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('logout deletes only this session and clears the cookie', async () => {
    const laptop = await signIn('student2');
    const phone = await signIn('student2');
    const res = await laptop.request('POST', '/auth/logout');
    expect(await res.json()).toEqual({ ok: true });
    const cookie = parseCookie(res.headers.get('Set-Cookie'));
    expect(cookie).toEqual({
      name: '__Host-session',
      value: '',
      attributes: ['HttpOnly', 'Max-Age=0', 'Path=/', 'SameSite=Lax', 'Secure'].sort(),
    });

    const token = laptop.cookie.slice('__Host-session='.length);
    const row = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, await sha256Hex(token)))
      .get();
    expect(row).toBeUndefined();
    expect((await laptop.request('GET', '/me')).status).toBe(401);
    expect((await phone.request('GET', '/me')).status).toBe(200);
  });
});

describe('me', () => {
  it('me.get returns the caller', async () => {
    const bor = await signIn('student2');
    expect(Me.parse(await (await bor.request('GET', '/me')).json())).toEqual(bor.me);
  });

  describe('addMemberQuery', () => {
    it('creates a membership through the public query for use in a transaction batch', async () => {
      const member = {
        examId: crypto.randomUUID(),
        userId: DEMO_USERS.professor.id,
        role: 'professor' as const,
        enrolmentNo: null,
        joinedAt: T0,
      };

      await db.batch([addMemberQuery(db, member)]);

      const stored = await db
        .select()
        .from(examMembers)
        .where(eq(examMembers.examId, member.examId))
        .get();
      expect(stored).toEqual({ ...member, finishedAt: null });
    });
  });

  it("me.update changes the caller's row and never an exam membership", async () => {
    const cvetka = await signIn('student3');
    const examId = '00000000-0000-4000-8000-000000000100';
    const member = { examId, userId: cvetka.me.id, role: 'student' as const, joinedAt: 0 };
    await db.insert(examMembers).values({ ...member, enrolmentNo: '63240003' });

    const res = await cvetka.request('PATCH', '/me', { enrolmentNo: '63249999', locale: 'en' });
    const changed = { ...cvetka.me, enrolmentNo: '63249999', locale: 'en' };
    expect(await res.json()).toEqual(changed);
    expect(await (await cvetka.request('GET', '/me')).json()).toEqual(changed);
    const membership = await db
      .select()
      .from(examMembers)
      .where(eq(examMembers.userId, cvetka.me.id))
      .get();
    expect(membership?.enrolmentNo).toBe('63240003');

    const other = await db.select().from(users).where(eq(users.id, DEMO_USERS.student1.id)).get();
    expect(other).toMatchObject({ enrolmentNo: '63240001', locale: 'sl' });
  });

  it.each([{}, { enrolmentNo: '1234' }, { locale: 'de' }])('me.update rejects %j', async (body) => {
    const ana = await signIn('student1');
    expect(await errorCode(await ana.request('PATCH', '/me', body))).toEqual({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });
});

describe('exams.join', () => {
  const HOUR = 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();

  /** An exam opening at T0 + 1 h and closing at T0 + 3 h; the clock stands at T0. */
  async function makeExam(phase: 'draft' | 'published' | 'released' = 'published') {
    clock.set(T0);
    const professor = await signIn('professor');
    const res = await professor.request('POST', '/exams', {
      title: 'Join',
      opensAt: iso(T0 + HOUR),
      closesAt: iso(T0 + 3 * HOUR),
      practice: false,
    });
    const { id } = ExamSummary.parse(await res.json());
    await db.update(exams).set({ phase, currentVersion: 1 }).where(eq(exams.id, id));
    const row = await db.select({ joinCode: exams.joinCode }).from(exams).where(eq(exams.id, id));
    return { examId: id, joinCode: row[0]!.joinCode, professor };
  }

  type Client = Awaited<ReturnType<typeof signIn>>;
  const join = (who: Client, joinCode: string, enrolmentNo: string) =>
    who.request('POST', '/exams/join', { joinCode, enrolmentNo });
  const memberOf = (examId: string, userId: string) =>
    db
      .select()
      .from(examMembers)
      .where(and(eq(examMembers.examId, examId), eq(examMembers.userId, userId)))
      .get();

  it('adds the caller as a student member, with the code trimmed and uppercased', async () => {
    const { examId, joinCode } = await makeExam();
    const ana = await signIn('student1');
    const res = await join(ana, `  ${joinCode.toLowerCase()} `, '63240001');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ examId });
    expect(await memberOf(examId, ana.me.id)).toEqual({
      examId,
      userId: ana.me.id,
      role: 'student',
      enrolmentNo: '63240001',
      joinedAt: T0,
      finishedAt: null,
    });
    expect((await ana.request('GET', `/exams/${examId}`)).status).toBe(200);
  });

  it('returns the exam to a member and changes nothing, even after it closes', async () => {
    const { examId, joinCode } = await makeExam();
    const ana = await signIn('student1');
    await join(ana, joinCode, '63240001');
    clock.set(T0 + 4 * HOUR);
    const res = await join(ana, joinCode, '63249999');
    expect(await res.json()).toEqual({ examId });
    expect(await memberOf(examId, ana.me.id)).toMatchObject({
      enrolmentNo: '63240001',
      joinedAt: T0,
    });
  });

  it('answers both of two joins at once with the exam and stores one membership', async () => {
    const { examId, joinCode } = await makeExam();
    const ana = await signIn('student1');
    const answers = await Promise.all([1, 2].map(() => join(ana, joinCode, '63240001')));
    expect(await Promise.all(answers.map((res) => res.json()))).toEqual([{ examId }, { examId }]);
    const rows = await db.select().from(examMembers).where(eq(examMembers.examId, examId));
    expect(rows.filter((row) => row.userId === ana.me.id)).toHaveLength(1);
  });

  it('sets users.enrolment_no only when it is empty', async () => {
    const { examId, joinCode } = await makeExam();
    const [ana, bor] = [await signIn('student1'), await signIn('student2')];
    const userRow = (id: string) => db.select().from(users).where(eq(users.id, id)).get();
    await db.update(users).set({ enrolmentNo: null }).where(eq(users.id, bor.me.id));
    try {
      expect((await join(bor, joinCode, '63240002')).status).toBe(200);
      expect((await join(ana, joinCode, '63241111')).status).toBe(200);
      expect((await userRow(bor.me.id))?.enrolmentNo).toBe('63240002');
      expect((await userRow(ana.me.id))?.enrolmentNo).toBe('63240001');
      expect((await memberOf(examId, ana.me.id))?.enrolmentNo).toBe('63241111');
    } finally {
      await db.update(users).set({ enrolmentNo: '63240002' }).where(eq(users.id, bor.me.id));
    }
  });

  it('answers 404 NOT_FOUND for an unknown code and for a draft exam', async () => {
    const { joinCode } = await makeExam('draft');
    const ana = await signIn('student1');
    for (const code of ['NOPE-NOPE', joinCode]) {
      expect(await errorOf(await join(ana, code, '63240001'))).toEqual({
        status: 404,
        code: 'NOT_FOUND',
        message: 'No exam with this join code',
      });
    }
  });

  it('answers 409 EXAM_CLOSED once the exam is closed or released', async () => {
    const closed = await makeExam();
    const released = await makeExam('released');
    clock.set(T0 + 3 * HOUR + LIMITS.graceMs);
    const ana = await signIn('student1');
    for (const { joinCode } of [closed, released]) {
      expect(await errorOf(await join(ana, joinCode, '63240001'))).toEqual({
        status: 409,
        code: 'EXAM_CLOSED',
        message: 'The exam has closed',
      });
    }
  });

  it('answers 403 ENROLMENT_NOT_LISTED for a number missing from the class list', async () => {
    const { examId, joinCode } = await makeExam();
    await db.insert(classList).values({ examId, enrolmentNo: '63240001' });
    const [ana, bor] = [await signIn('student1'), await signIn('student2')];
    expect(await errorOf(await join(bor, joinCode, '63240002'))).toEqual({
      status: 403,
      code: 'ENROLMENT_NOT_LISTED',
      message: 'The enrolment number is not on the class list',
    });
    expect((await join(ana, joinCode, '63240001')).status).toBe(200);
  });

  it("answers 409 ENROLMENT_TAKEN for another member's number", async () => {
    const { examId, joinCode } = await makeExam();
    const [ana, bor] = [await signIn('student1'), await signIn('student2')];
    await join(ana, joinCode, '63240001');
    expect(await errorOf(await join(bor, joinCode, '63240001'))).toEqual({
      status: 409,
      code: 'ENROLMENT_TAKEN',
      message: 'Another member of this exam has this number',
    });
    expect(await memberOf(examId, bor.me.id)).toBeUndefined();
  });

  it('answers 500 INTERNAL, logs the cause and stores nothing when the insert fails otherwise', async () => {
    const { examId, joinCode } = await makeExam();
    const ana = await signIn('student1');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Only the join's batch fails, and not on a unique key, so it isn't ENROLMENT_TAKEN.
    const busy = new Error('D1_ERROR: the database is busy');
    const DB = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'batch') return () => Promise.reject(busy);
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const res = await app.request(
      '/api/exams/join',
      {
        method: 'POST',
        headers: { Cookie: ana.cookie, Origin: env.APP_ORIGIN },
        body: JSON.stringify({ joinCode, enrolmentNo: '63240001' }),
      },
      { ...env, DB },
    );
    expect(await errorCode(res)).toEqual({ status: 500, code: 'INTERNAL' });
    expect(log).toHaveBeenCalledWith('POST /api/exams/join failed', busy);
    expect(await memberOf(examId, ana.me.id)).toBeUndefined();
  });

  it('answers 401 signed out, 403 for a professor and 400 for a bad body', async () => {
    const { joinCode, professor } = await makeExam();
    const signedOut = await app.request(
      '/api/exams/join',
      {
        method: 'POST',
        headers: { Origin: env.APP_ORIGIN },
        body: JSON.stringify({ joinCode, enrolmentNo: '63240001' }),
      },
      env,
    );
    expect(await errorCode(signedOut)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
    expect(await errorCode(await join(professor, joinCode, '63240001'))).toEqual({
      status: 403,
      code: 'FORBIDDEN',
    });
    const ana = await signIn('student1');
    expect(await errorCode(await join(ana, joinCode, '1234'))).toEqual({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });
});

describe('exams.finish', () => {
  const HOUR = 3_600_000;
  const { professor, student1: ana, student2: bor } = DEMO_USERS;
  const finish = async (examId: string) =>
    (await signIn('student1')).request('POST', `/exams/${examId}/finish`);
  const finishedAtOf = async (examId: string) =>
    Object.fromEntries(
      (await db.select().from(examMembers).where(eq(examMembers.examId, examId))).map((row) => [
        row.userId,
        row.finishedAt,
      ]),
    );

  /** An exam open from T0 to T0 + 1 h (a practice exam never closes), with Ana and Bor. */
  async function makeExam(
    options: { phase?: 'draft' | 'published' | 'released'; practice?: boolean } = {},
  ) {
    const { phase = 'published', practice = false } = options;
    const examId = crypto.randomUUID();
    const member = { examId, role: 'student' as const, joinedAt: T0 };
    await db.batch([
      db.insert(exams).values({
        id: examId,
        title: 'Finish',
        joinCode: examId.slice(0, 9).toUpperCase(),
        opensAt: T0,
        closesAt: practice ? null : T0 + HOUR,
        phase,
        practice,
        settings: DEFAULT_SETTINGS,
        draft: { schemaVersion: 1, tasks: [] },
        currentVersion: 1,
        createdBy: professor.id,
        createdAt: T0,
        updatedAt: T0,
      }),
      addMemberQuery(db, { ...member, userId: ana.id, enrolmentNo: '63240001' }),
      addMemberQuery(db, { ...member, userId: bor.id, enrolmentNo: '63240002' }),
    ]);
    return examId;
  }

  it('finishes the exam for the caller only, and keeps the first time', async () => {
    const examId = await makeExam();
    const otherExam = await makeExam();
    clock.set(T0 + 1000);
    const res = await finish(examId);
    expect(res.status).toBe(200);
    const first = { finishedAt: new Date(T0 + 1000).toISOString() };
    expect(FinishExamResponse.parse(await res.json())).toEqual(first);
    expect(await finishedAtOf(examId)).toEqual({ [ana.id]: T0 + 1000, [bor.id]: null });
    expect(await finishedAtOf(otherExam)).toEqual({ [ana.id]: null, [bor.id]: null });

    // Again while open, and once closed: rule 1 comes before the state.
    for (const at of [T0 + 2000, T0 + 2 * HOUR]) {
      clock.set(at);
      const again = await finish(examId);
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual(first);
    }
    expect(await finishedAtOf(examId)).toEqual({ [ana.id]: T0 + 1000, [bor.id]: null });
  });

  it('returns the first time when another request finished the exam meanwhile', async () => {
    const examId = await makeExam();
    const membership = (await getMembership(db, examId, ana.id))!;
    // The other request finishes after this one's checks, just before its update runs.
    const DB = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') {
          return (query: string) =>
            query.startsWith('update "exam_members"')
              ? {
                  bind: (...values: unknown[]) => ({
                    raw: async () => {
                      await finishExam(db, membership, T0 + 1000);
                      return target
                        .prepare(query)
                        .bind(...values)
                        .raw();
                    },
                  }),
                }
              : target.prepare(query);
        }
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    expect(await finishExam(createDb(DB), membership, T0 + 2000)).toEqual({
      finishedAt: new Date(T0 + 1000).toISOString(),
    });
    expect(await finishedAtOf(examId)).toEqual({ [ana.id]: T0 + 1000, [bor.id]: null });
  });

  it.each([
    ['draft', { phase: 'draft' }, T0, 409, 'EXAM_NOT_OPEN', 'The exam has not opened yet'],
    ['scheduled', {}, T0 - 1, 409, 'EXAM_NOT_OPEN', 'The exam has not opened yet'],
    ['closed', {}, T0 + HOUR + LIMITS.graceMs, 409, 'EXAM_CLOSED', 'The exam has closed'],
    ['released', { phase: 'released' }, T0, 409, 'EXAM_CLOSED', 'The exam has closed'],
    ['practice', { practice: true }, T0, 400, 'BAD_REQUEST', 'A practice exam cannot be finished'],
    [
      'scheduled practice',
      { practice: true },
      T0 - 1,
      400,
      'BAD_REQUEST',
      'A practice exam cannot be finished',
    ],
  ] as const)('refuses a %s exam', async (_, options, at, status, code, message) => {
    const examId = await makeExam(options);
    clock.set(at);
    expect(await errorOf(await finish(examId))).toEqual({ status, code, message });
    expect(await finishedAtOf(examId)).toEqual({ [ana.id]: null, [bor.id]: null });
  });

  it("doesn't grow with the class (CAP-8)", async () => {
    clock.set(T0 + 1000);
    await expectRowsGrowth({
      user: 'student1',
      growth: 'none',
      method: 'POST',
      path: (exam) => `/exams/${exam.examId}/finish`,
    });
  });
});

describe('members.update', () => {
  const HOUR = 3_600_000;
  const { student1: ana, student2: bor } = DEMO_USERS;

  /** A draft exam with Ana (63240001) and Bor (63240002) as students; the clock stands at T0. */
  async function makeExam() {
    clock.set(T0);
    const professor = await signIn('professor');
    const res = await professor.request('POST', '/exams', {
      title: 'Members',
      opensAt: new Date(T0 + HOUR).toISOString(),
      closesAt: new Date(T0 + 2 * HOUR).toISOString(),
      practice: false,
    });
    const { id: examId } = ExamSummary.parse(await res.json());
    await db.batch([
      addMemberQuery(db, {
        examId,
        userId: ana.id,
        role: 'student',
        enrolmentNo: '63240001',
        joinedAt: T0,
      }),
      addMemberQuery(db, {
        examId,
        userId: bor.id,
        role: 'student',
        enrolmentNo: '63240002',
        joinedAt: T0,
      }),
    ]);
    const update = (userId: string, enrolmentNo: string) =>
      professor.request('PATCH', `/exams/${examId}/members/${userId}`, { enrolmentNo });
    return { examId, update };
  }
  const numberOf = async (examId: string, userId: string) =>
    (
      await db
        .select({ enrolmentNo: examMembers.enrolmentNo })
        .from(examMembers)
        .where(and(eq(examMembers.examId, examId), eq(examMembers.userId, userId)))
        .get()
    )?.enrolmentNo;

  it("sets the number in this exam only, also one that isn't on the class list", async () => {
    const { examId, update } = await makeExam();
    const other = await makeExam();
    await db.insert(classList).values({ examId, enrolmentNo: '63240001' });

    const res = await update(ana.id, '63249999');

    expect(res.status).toBe(200);
    expect(Member.parse(await res.json())).toEqual({
      userId: ana.id,
      name: ana.name,
      email: ana.email,
      role: 'student',
      enrolmentNo: '63249999',
    });
    expect(await numberOf(examId, ana.id)).toBe('63249999');
    expect(await numberOf(other.examId, ana.id)).toBe('63240001');
    const user = await db.select().from(users).where(eq(users.id, ana.id)).get();
    expect(user?.enrolmentNo).toBe(ana.enrolmentNo);
  });

  it.each(['draft', 'released'] as const)('is allowed while the exam is %s', async (phase) => {
    const { examId, update } = await makeExam();
    await db.update(exams).set({ phase, currentVersion: 1 }).where(eq(exams.id, examId));
    expect((await update(ana.id, '63249999')).status).toBe(200);
  });

  it('answers 200 and keeps the number when it is set again', async () => {
    const { examId, update } = await makeExam();
    expect((await update(ana.id, '63240001')).status).toBe(200);
    expect(await numberOf(examId, ana.id)).toBe('63240001');
  });

  it("answers 409 ENROLMENT_TAKEN for another member's number and changes nothing", async () => {
    const { examId, update } = await makeExam();
    expect(await errorOf(await update(ana.id, '63240002'))).toEqual({
      status: 409,
      code: 'ENROLMENT_TAKEN',
      message: 'Another member of this exam has this number',
    });
    expect(await numberOf(examId, ana.id)).toBe('63240001');
  });

  it.each([
    ['the professor', DEMO_USERS.professor.id],
    ["a student who isn't a member", DEMO_USERS.student3.id],
    ['an unknown user', crypto.randomUUID()],
  ])('answers 404 NOT_FOUND for %s', async (_, userId) => {
    const { update } = await makeExam();
    expect(await errorOf(await update(userId, '63249999'))).toEqual({
      status: 404,
      code: 'NOT_FOUND',
      message: 'No such student in this exam',
    });
  });

  it('answers 500 INTERNAL and logs the cause when the update fails otherwise', async () => {
    const { examId } = await makeExam();
    const professor = await signIn('professor');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Only the update fails, and not on a unique key, so it isn't ENROLMENT_TAKEN.
    const busy = new Error('D1_ERROR: the database is busy');
    const reject = () => Promise.reject(busy);
    const failing = {
      bind: () => failing,
      ...{ run: reject, all: reject, raw: reject, first: reject },
    } as unknown as D1PreparedStatement;
    const DB = new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') {
          return (query: string) => (query.startsWith('update') ? failing : target.prepare(query));
        }
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const path = `/api/exams/${examId}/members/${ana.id}`;
    const res = await app.request(
      path,
      {
        method: 'PATCH',
        headers: { Cookie: professor.cookie, Origin: env.APP_ORIGIN },
        body: JSON.stringify({ enrolmentNo: '63249999' }),
      },
      { ...env, DB },
    );
    expect(await errorCode(res)).toEqual({ status: 500, code: 'INTERNAL' });
    expect(log).toHaveBeenCalledWith(
      `PATCH ${path} failed`,
      expect.objectContaining({ cause: busy }),
    );
    expect(await numberOf(examId, ana.id)).toBe('63240001');
  });

  it('answers 400 BAD_REQUEST for a number without 8 digits', async () => {
    const { update } = await makeExam();
    expect(await errorCode(await update(ana.id, '6324000'))).toEqual({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });

  it("doesn't read more rows as the class grows (CAP-8)", async () => {
    clock.set(T0);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'none',
      method: 'PATCH',
      path: (exam) => `/exams/${exam.examId}/members/${exam.studentIds[0]}`,
      body: () => ({ enrolmentNo: '69999999' }),
    });
  });
});

describe('Origin check (SEC-4) on the accounts endpoints that change data', () => {
  const changing = (
    ['auth.demo', 'auth.logout', 'me.update', 'exams.join', 'members.update'] as const
  ).flatMap((key) => [undefined, 'https://evil.example'].map((origin) => ({ key, origin })));

  it.each(changing)('$key with Origin $origin answers 403', async ({ key, origin }) => {
    const ana = await signIn('student1');
    const { method, path } = endpoints[key];
    const headers = { Cookie: ana.cookie, ...(origin ? { Origin: origin } : {}) };
    const body = JSON.stringify(key === 'auth.demo' ? { user: 'student1' } : { locale: 'en' });
    const res = await app.request(`/api${path}`, { method, headers, body }, env);
    expect(await errorCode(res)).toEqual({ status: 403, code: 'FORBIDDEN_ORIGIN' });
  });
});
