import {
  ApiErrorBody,
  endpoints,
  LIMITS,
  type EndpointKey,
  type UserRole,
} from '@codemark/contracts';
import { DEMO_USERS, sha256Hex } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signIn } from '../../../test/client';
import { seedLoadExam, T0 } from '../../../test/rows';
import { app } from '../../app';
import { createDb } from '../../db/client';
import { scoreRecords, sessions, submissions, users } from '../../db/schema';
import { clock } from '../../platform/clock';
import { addMemberQuery } from './index';

// S4, G8, G15: every endpoint turns away a signed-out caller, a non-member and a member with the
// other role before its handler runs (API-5). No body is sent: the schemas come after these checks.

// A stub answers 501 to everyone and checks no access (registry.ts). The pull request that builds
// one of these removes it here, so the cases below cover it.
const NOT_BUILT: EndpointKey[] = [];

// The access column of api.md. The cases below take each endpoint's rule from the registry, so this
// keeps a registry change from loosening a rule without failing a test.
const API_MD_ACCESS: Record<EndpointKey, string> = {
  'auth.start': 'public',
  'auth.callback': 'public',
  'auth.demo': 'public',
  'auth.logout': 'signed-in',
  'me.get': 'signed-in',
  'me.update': 'signed-in',
  'exams.join': 'student',
  'exams.classList': 'professor, exam',
  'members.update': 'professor, exam',
  'exams.status': 'signed-in, exam',
  'exams.create': 'professor',
  'exams.list': 'signed-in',
  'exams.get': 'signed-in, exam',
  'exams.saveDraft': 'professor, exam',
  'exams.updateSettings': 'professor, exam',
  'exams.publish': 'professor, exam',
  'exams.newVersion': 'professor, exam',
  'exams.adjustTask': 'professor, exam',
  'exams.adjustCriterion': 'professor, exam',
  'exams.gradesCsv': 'professor, exam',
  'submissions.create': 'student, exam',
  'submissions.mine': 'student, exam',
  'submissions.list': 'professor, exam',
  'submissions.lateDecision': 'professor, submission',
  'recheck.next': 'professor, exam',
  'recheck.submit': 'professor, exam',
  'grading.trial': 'professor, exam',
  'grading.aiStatus': 'professor, exam',
  'grading.draft': 'professor, exam',
  'review.queue': 'professor, exam',
  'review.submission': 'professor, submission',
  'review.confirm': 'professor, scoreRecord',
  'review.confirmAll': 'professor, submission',
  'review.release': 'professor, exam',
  'review.myResults': 'student, exam',
  'review.statistics': 'professor, exam',
  'exams.finish': 'student, exam',
  'sandbox.next': 'sandbox',
  'sandbox.submit': 'sandbox',
};

type Call = (method: string, path: string, body?: unknown) => Promise<Response>;

const db = createDb(env.DB);
const NOW = T0 + 600_000; // the seeded exam is open
const built = (Object.keys(endpoints) as EndpointKey[]).filter((key) => !NOT_BUILT.includes(key));
const builtWhere = (test: (access: string, scoped: boolean) => boolean) =>
  built.filter((key) => test(endpoints[key].access, endpoints[key].scope !== 'none'));
const accessErrors = [401, 403, 404];

const call =
  (headers: Record<string, string>): Call =>
  async (method, path) =>
    app.request(`/api${path}`, { method, headers: { Origin: env.APP_ORIGIN, ...headers } }, env);
const signedOut = call({});

let params: Record<string, string>;
let other: { examId: string; taskIds: string[] }; // another exam, closed
let professor: Call; // the exam's professor
let student: Call; // a student of the exam
let outsider: Call; // a student of another exam, not this one
let otherProfessor: Call; // the professor of another exam, not this one
// PROFESSOR_EMAILS changed after they joined: their role in the exam is the other one.
let promoted: Call; // a professor who is a student of the exam
let demoted: Call; // a student who is the exam's professor

function pathOf(key: EndpointKey): string {
  return endpoints[key].path.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`No test value for :${name} of ${key}`);
    return value;
  });
}

async function errorOf(res: Response) {
  return { status: res.status, code: ApiErrorBody.parse(await res.json()).error.code };
}

/** A new user with a session row (auth.demo has only the demo users), a member of `exam` if given. */
async function signInNewUser(
  role: UserRole,
  exam?: { examId: string; role: UserRole },
): Promise<Call> {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  await db.batch([
    db
      .insert(users)
      .values({ id, email: `${id}@access.invalid`, name: 'New', role, createdAt: T0 }),
    db.insert(sessions).values({
      tokenHash: await sha256Hex(token),
      userId: id,
      createdAt: NOW,
      expiresAt: NOW + LIMITS.sessionMs,
    }),
    ...(exam
      ? [
          addMemberQuery(db, {
            ...exam,
            userId: id,
            enrolmentNo: exam.role === 'student' ? '99999999' : null,
            joinedAt: T0,
          }),
        ]
      : []),
  ]);
  return call({ Cookie: `__Host-session=${token}` });
}

beforeAll(async () => {
  clock.set(NOW);
  // The demo professor and student1 are members; student2 isn't.
  const exam = await seedLoadExam(db, { students: 0, perTask: 0 });
  // The non-members are members of another exam, so membership must be of this exam.
  other = await seedLoadExam(db, { students: 0, perTask: 0, closed: true });
  await addMemberQuery(db, {
    examId: other.examId,
    userId: DEMO_USERS.student2.id,
    role: 'student',
    enrolmentNo: '99999998',
    joinedAt: T0,
  });
  const submission = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.examId, exam.examId))
    .get();
  if (!submission) throw new Error('seedLoadExam made no submission');
  const scoreRecordId = crypto.randomUUID();
  await db.insert(scoreRecords).values({
    id: scoreRecordId,
    submissionId: submission.id,
    criterionId: crypto.randomUUID(),
    state: 'suggested',
    updatedAt: T0,
  });
  params = {
    provider: 'github',
    examId: exam.examId,
    taskId: exam.taskIds[0]!,
    criterionId: crypto.randomUUID(),
    userId: DEMO_USERS.student1.id,
    submissionId: submission.id,
    scoreRecordId,
  };
  professor = (await signIn('professor')).request;
  student = (await signIn('student1')).request;
  outsider = (await signIn('student2')).request;
  otherProfessor = await signInNewUser('professor', { examId: other.examId, role: 'professor' });
  promoted = await signInNewUser('professor', { examId: exam.examId, role: 'student' });
  demoted = await signInNewUser('student', { examId: exam.examId, role: 'professor' });
});
afterAll(() => clock.set(null));

describe('access to every endpoint (S4, G8)', () => {
  it('gives each endpoint the access of api.md', () => {
    const access = Object.fromEntries(
      Object.entries(endpoints).map(([key, { access, scope }]) => [
        key,
        scope === 'none' ? access : `${access}, ${scope}`,
      ]),
    );
    expect(access).toEqual(API_MD_ACCESS);
  });

  it.each(builtWhere((access) => access === 'public'))(
    '%s lets a signed-out caller through',
    async (key) => {
      const res = await signedOut(endpoints[key].method, pathOf(key));
      expect(accessErrors).not.toContain(res.status);
    },
  );

  it.each(builtWhere((access) => access !== 'public' && access !== 'sandbox'))(
    '%s answers 401 UNAUTHENTICATED to a signed-out caller',
    async (key) => {
      const res = await signedOut(endpoints[key].method, pathOf(key));
      expect(await errorOf(res)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
    },
  );

  it.each(builtWhere((_, scoped) => scoped))(
    '%s answers 404 NOT_FOUND to a student and a professor who are not members',
    async (key) => {
      const answers = [outsider, otherProfessor].map(async (caller) =>
        errorOf(await caller(endpoints[key].method, pathOf(key))),
      );
      const notFound = { status: 404, code: 'NOT_FOUND' };
      expect(await Promise.all(answers)).toEqual([notFound, notFound]);
    },
  );

  it.each(builtWhere((access) => access === 'professor' || access === 'student'))(
    '%s answers 403 FORBIDDEN to the other role',
    async (key) => {
      const caller = endpoints[key].access === 'professor' ? student : professor;
      const res = await caller(endpoints[key].method, pathOf(key));
      expect(await errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
    },
  );

  // API-5 step 4: in an exam, the role in the exam counts, not the user's role.
  it.each(builtWhere((access, scoped) => scoped && access !== 'signed-in'))(
    '%s answers 403 FORBIDDEN to a user whose role in the exam is the other one',
    async (key) => {
      const caller = endpoints[key].access === 'professor' ? promoted : demoted;
      const res = await caller(endpoints[key].method, pathOf(key));
      expect(await errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
    },
  );

  it.each(builtWhere((_, scoped) => scoped))(
    '%s lets a member with its role through',
    async (key) => {
      const access = endpoints[key].access;
      // promoted and demoted get through by their role in the exam, not their account's.
      const callers =
        access === 'professor'
          ? [professor, demoted]
          : access === 'student'
            ? [student, promoted]
            : [professor, student, promoted, demoted];
      for (const caller of callers) {
        const res = await caller(endpoints[key].method, pathOf(key));
        expect(accessErrors).not.toContain(res.status);
      }
    },
  );

  // A path ID besides the exam's must belong to that exam (the demo professor is in both exams).
  it("exams.adjustTask answers 404 NOT_FOUND for another exam's task", async () => {
    const adjust = (taskId: string) =>
      professor('PUT', `/exams/${other.examId}/tasks/${taskId}/adjustment`, {
        removed: true,
        keepAsBonus: false,
      });
    expect((await adjust(other.taskIds[0]!)).status).toBe(200);
    expect(await errorOf(await adjust(params.taskId!))).toEqual({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('exams.get answers with the role in the exam', async () => {
    const roleOf = async (caller: Call) =>
      ((await (await caller('GET', pathOf('exams.get'))).json()) as { role: string }).role;
    expect([await roleOf(promoted), await roleOf(demoted)]).toEqual(['student', 'professor']);
  });

  // S44, SEC-14: the server sandbox proves itself with SANDBOX_SECRET, never with a session.
  const sandboxKeys = builtWhere((access) => access === 'sandbox');
  const SECRET = 'test-sandbox-secret-0123456789abcdef';
  const asSandbox =
    (headers: Record<string, string>, secret: string | null = SECRET) =>
    async (key: EndpointKey) => {
      const { method } = endpoints[key];
      const sandboxEnv = { ...env, SANDBOX_SECRET: secret ?? undefined };
      return app.request(`/api${pathOf(key)}`, { method, headers }, sandboxEnv);
    };

  it('has the two sandbox endpoints', () => {
    expect(sandboxKeys).toEqual(['sandbox.next', 'sandbox.submit']);
  });

  it.each(sandboxKeys)('%s answers 404 NOT_FOUND while SANDBOX_SECRET is unset', async (key) => {
    const callers = [
      asSandbox({}, null),
      asSandbox({ Authorization: 'Bearer ' }, ''),
      asSandbox({ Authorization: `Bearer ${SECRET}` }, null),
    ];
    const notFound = { status: 404, code: 'NOT_FOUND' };
    for (const caller of callers) expect(await errorOf(await caller(key))).toEqual(notFound);
    expect(await errorOf(await professor(endpoints[key].method, pathOf(key)))).toEqual(notFound);
  });

  it.each(sandboxKeys)('%s answers 401 UNAUTHENTICATED without the right secret', async (key) => {
    const session = (await signIn('professor')).cookie;
    const callers = [
      asSandbox({}),
      asSandbox({ Cookie: session, Origin: env.APP_ORIGIN }),
      asSandbox({ Authorization: SECRET }),
      asSandbox({ Authorization: `Bearer ${SECRET.slice(0, -1)}` }),
      asSandbox({ Authorization: `Bearer ${SECRET}x` }),
      asSandbox({ Authorization: `bearer ${SECRET}` }),
    ];
    for (const caller of callers) {
      expect(await errorOf(await caller(key))).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
    }
  });

  it.each(sandboxKeys)('%s lets the sandbox through without an Origin header', async (key) => {
    const res = await asSandbox({ Authorization: `Bearer ${SECRET}` })(key);
    expect([...accessErrors, 403]).not.toContain(res.status);
  });

  it.each(NOT_BUILT)('%s is still a 501 stub; remove it from NOT_BUILT once built', async (key) => {
    const res = await signedOut(endpoints[key].method, pathOf(key));
    expect(await errorOf(res)).toEqual({ status: 501, code: 'NOT_IMPLEMENTED' });
  });
});
