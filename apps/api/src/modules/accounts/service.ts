import {
  LIMITS,
  type Access,
  type FinishExamResponse,
  type JoinExamBody,
  type JoinExamResponse,
  type Member,
  type Scope,
  type UpdateMeBody,
  type UpdateMemberBody,
  type UserRole,
} from '@codemark/contracts';
import { sha256Hex, stateOf } from '@codemark/core';
import { and, asc, count, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { BatchItem, Db } from '../../db/client';
import { exams } from '../../db/schema';
import type { AppEnv, SessionUser } from '../../http/context';
import { ApiError } from '../../http/errors';
import { classList, examMembers, sessions, users } from './schema';

export type Membership = {
  examId: string;
  userId: string;
  role: UserRole;
  enrolmentNo: string | null;
  joinedAt: number;
  finishedAt: number | null;
};

/** Map a submission or a score record to its exam. The owning modules wire them in app.ts. */
export type ScopeResolvers = {
  submission: (db: Db, submissionId: string) => Promise<string | null>; // submissions.submissionExamId
  scoreRecord: (db: Db, scoreRecordId: string) => Promise<string | null>; // review.scoreRecordExamId
};

// SEC-5. Max-Age is in seconds.
const SESSION_COOKIE = '__Host-session';
export const cookieFlags = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const;

const meColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  enrolmentNo: users.enrolmentNo,
  locale: users.locale,
  demo: users.demo,
};

/** SEC-5: a new session row (only the token's hash) and its cookie on the response. */
export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, ''); // base64url
  const now = c.get('now');
  await c
    .get('db')
    .insert(sessions)
    .values({
      tokenHash: await sha256Hex(token),
      userId,
      createdAt: now,
      expiresAt: now + LIMITS.sessionMs,
    });
  setCookie(c, SESSION_COOKIE, token, { ...cookieFlags, maxAge: LIMITS.sessionMs / 1000 });
}

/** Logout: deletes this session's row and clears the cookie. Other sessions of the user stay. */
export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c
      .get('db')
      .delete(sessions)
      .where(eq(sessions.tokenHash, await sha256Hex(token)));
  }
  setCookie(c, SESSION_COOKIE, '', { ...cookieFlags, maxAge: 0 });
}

export async function getMe(db: Db, userId: string): Promise<SessionUser | null> {
  return (await db.select(meColumns).from(users).where(eq(users.id, userId)).get()) ?? null;
}

/** Changes only the caller's users row, never an exam_members.enrolment_no (api.md #6). */
export async function updateMe(db: Db, userId: string, fields: UpdateMeBody): Promise<SessionUser> {
  const me = await db
    .update(users)
    .set(fields)
    .where(eq(users.id, userId))
    .returning(meColumns)
    .get();
  if (!me) throw new ApiError('UNAUTHENTICATED', 'The user no longer exists');
  return me;
}

async function getSessionUser(db: Db, token: string, now: number): Promise<SessionUser | null> {
  const user = await db
    .select(meColumns)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, await sha256Hex(token)), gt(sessions.expiresAt, now)))
    .get();
  return user ?? null;
}

export async function getMembership(
  db: Db,
  examId: string,
  userId: string,
): Promise<Membership | null> {
  const member = await db
    .select()
    .from(examMembers)
    .where(and(eq(examMembers.examId, examId), eq(examMembers.userId, userId)))
    .get();
  return member ?? null;
}

export function addMemberQuery(db: Db, member: Omit<Membership, 'finishedAt'>): BatchItem {
  return db.insert(examMembers).values(member);
}

/** api.md #7, rules 1 to 6. */
export async function joinExam(
  db: Db,
  user: SessionUser,
  { joinCode, enrolmentNo }: JoinExamBody,
  now: number,
): Promise<JoinExamResponse> {
  // The exam and the caller's membership in one read-only join with exams (G3).
  const found = await db
    .select({
      exam: {
        id: exams.id,
        phase: exams.phase,
        opensAt: exams.opensAt,
        closesAt: exams.closesAt,
        closedAt: exams.closedAt,
        practice: exams.practice,
      },
      memberId: examMembers.userId,
    })
    .from(exams)
    .leftJoin(examMembers, and(eq(examMembers.examId, exams.id), eq(examMembers.userId, user.id)))
    .where(eq(exams.joinCode, joinCode.trim().toUpperCase()))
    .get();
  const state = found && stateOf(found.exam, now);
  if (!found || state === 'draft') throw new ApiError('NOT_FOUND', 'No exam with this join code');
  const examId = found.exam.id;
  if (found.memberId) return { examId };
  if (state === 'closed' || state === 'released') {
    throw new ApiError('EXAM_CLOSED', 'The exam has closed');
  }

  const list = await db
    .select({
      size: count(),
      listed: count(sql`CASE WHEN ${classList.enrolmentNo} = ${enrolmentNo} THEN 1 END`),
    })
    .from(classList)
    .where(eq(classList.examId, examId))
    .get();
  if (list && list.size > 0 && list.listed === 0) {
    throw new ApiError('ENROLMENT_NOT_LISTED', 'The enrolment number is not on the class list');
  }

  try {
    await db.batch([
      addMemberQuery(db, { examId, userId: user.id, role: 'student', enrolmentNo, joinedAt: now }),
      db
        .update(users)
        .set({ enrolmentNo })
        .where(and(eq(users.id, user.id), isNull(users.enrolmentNo))),
    ]);
  } catch (error) {
    // Rules 2 and 5 for two joins at once come from the table's unique keys. SQLite may name
    // either key when both fail, so the membership decides which rule applies.
    if (!isUniqueError(error)) throw error;
    if (await getMembership(db, examId, user.id)) return { examId };
    throw new ApiError('ENROLMENT_TAKEN', 'Another member of this exam has this number');
  }
  return { examId };
}

// A batch throws D1's error; a single query wraps it in a DrizzleQueryError as its cause.
const isUniqueError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message.includes('UNIQUE constraint failed') || isUniqueError(error.cause));

/** api.md #9: sets a student member's enrolment number in this exam only, not users.enrolment_no. */
export async function updateMember(
  db: Db,
  examId: string,
  userId: string,
  { enrolmentNo }: UpdateMemberBody,
): Promise<Member> {
  let updated: { userId: string } | undefined;
  try {
    updated = await db
      .update(examMembers)
      .set({ enrolmentNo })
      .where(
        and(
          eq(examMembers.examId, examId),
          eq(examMembers.userId, userId),
          eq(examMembers.role, 'student'),
        ),
      )
      .returning({ userId: examMembers.userId })
      .get();
  } catch (error) {
    if (!isUniqueError(error)) throw error;
    throw new ApiError('ENROLMENT_TAKEN', 'Another member of this exam has this number');
  }
  if (!updated) throw new ApiError('NOT_FOUND', 'No such student in this exam');
  const user = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!user) throw new Error(`exam_members row of ${userId} has no users row`);
  return { userId, ...user, role: 'student', enrolmentNo };
}

/** api.md #35: ends the exam for the caller only (S53). */
export async function finishExam(
  db: Db,
  { examId, userId, finishedAt }: Membership,
  now: number,
): Promise<FinishExamResponse> {
  const answer = (ms: number) => ({ finishedAt: new Date(ms).toISOString() });
  // 1. A second click or a resend gets the same time; no other check runs.
  if (finishedAt !== null) return answer(finishedAt);

  // 2. The practice flag and the state.
  const exam = await db
    .select({
      phase: exams.phase,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      closedAt: exams.closedAt,
      practice: exams.practice,
    })
    .from(exams)
    .where(eq(exams.id, examId))
    .get();
  if (!exam) throw new Error(`Exam ${examId} has a member but no row`);
  if (exam.practice) throw new ApiError('BAD_REQUEST', 'A practice exam cannot be finished');
  const state = stateOf(exam, now);
  if (state === 'draft' || state === 'scheduled') {
    throw new ApiError('EXAM_NOT_OPEN', 'The exam has not opened yet');
  }
  if (state !== 'open') throw new ApiError('EXAM_CLOSED', 'The exam has closed');

  // 3. Only the first of two requests at once sets the time; the other one returns it.
  const updated = await db
    .update(examMembers)
    .set({ finishedAt: now })
    .where(
      and(
        eq(examMembers.examId, examId),
        eq(examMembers.userId, userId),
        isNull(examMembers.finishedAt),
      ),
    )
    .returning({ userId: examMembers.userId });
  if (updated.length === 1) return answer(now);
  const stored = (await getMembership(db, examId, userId))?.finishedAt;
  if (!stored) throw new Error(`Member ${userId} of exam ${examId} could not finish it`);
  return answer(stored);
}

/** The exam's student members with their names, by enrolment number. */
export async function listStudentMembers(
  db: Db,
  examId: string,
): Promise<(Member & { finishedAt: number | null })[]> {
  return db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: examMembers.role,
      enrolmentNo: examMembers.enrolmentNo,
      finishedAt: examMembers.finishedAt,
    })
    .from(examMembers)
    .innerJoin(users, eq(users.id, examMembers.userId))
    .where(and(eq(examMembers.examId, examId), eq(examMembers.role, 'student')))
    .orderBy(asc(examMembers.enrolmentNo));
}

/** User id to name. Unknown ids are left out. */
export async function getUserNames(db: Db, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  // One bound JSON array instead of IN (?, ?, ...): D1 allows at most 100 bound parameters.
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(sql`${users.id} IN (SELECT value FROM json_each(${JSON.stringify(userIds)}))`);
  return new Map(rows.map((row) => [row.id, row.name]));
}

export async function resolveScopeExamId(
  db: Db,
  scope: Scope,
  params: Record<string, string>,
  resolvers: Partial<ScopeResolvers>,
): Promise<string | null> {
  if (scope === 'none') return null;
  // A missing exam has no members, so the membership check answers 404 without reading exams.
  if (scope === 'exam') return params.examId ?? null;
  const resolve = resolvers[scope];
  if (!resolve) throw new ApiError('INTERNAL', 'scope resolver not wired');
  const id = params[`${scope}Id`];
  return id === undefined ? null : resolve(db, id);
}

/** API-5 step 2 for the server sandbox (S44, SEC-14): SANDBOX_SECRET instead of a session. */
async function checkSandboxSecret(c: Context<AppEnv>): Promise<void> {
  // optional, so `wrangler types` doesn't type it: unset turns the sandbox off
  const secret = (c.env as { SANDBOX_SECRET?: string }).SANDBOX_SECRET;
  if (!secret) throw new ApiError('NOT_FOUND', 'The server sandbox is off');
  // hashes have the same length, as timingSafeEqual needs, and compare in constant time
  const [sent, expected] = await Promise.all(
    [c.req.header('Authorization') ?? '', `Bearer ${secret}`].map((text) =>
      crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
    ),
  );
  if (!crypto.subtle.timingSafeEqual(sent!, expected!)) {
    throw new ApiError('UNAUTHENTICATED', 'Wrong or missing sandbox secret');
  }
}

/** SEC-3: API-5 steps 2 to 4 (session, scope, role) for every implemented route. */
export async function checkAccess(
  c: Context<AppEnv>,
  access: Access,
  scope: Scope,
): Promise<{ user: SessionUser | null; examId: string | null; membership: Membership | null }> {
  const db = c.get('db');
  if (access === 'sandbox') {
    await checkSandboxSecret(c);
    return { user: null, examId: null, membership: null };
  }
  let user: SessionUser | null = null;
  if (access !== 'public') {
    const token = getCookie(c, SESSION_COOKIE);
    user = token ? await getSessionUser(db, token, c.get('now')) : null;
    if (!user) throw new ApiError('UNAUTHENTICATED', 'Sign in first');
  }
  const examId = await resolveScopeExamId(db, scope, c.req.param(), c.get('resolvers'));
  let membership: Membership | null = null;
  if (scope !== 'none') {
    membership = examId && user ? await getMembership(db, examId, user.id) : null;
    if (!membership) throw new ApiError('NOT_FOUND', `No such ${scope}, or not a member`);
  }
  const role = membership?.role ?? user?.role;
  if ((access === 'professor' || access === 'student') && role !== access) {
    throw new ApiError('FORBIDDEN', `Only a ${access} may do this`);
  }
  return { user, examId, membership };
}
