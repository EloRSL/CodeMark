import { ApiErrorBody, ExamSummary, LIMITS } from '@codemark/contracts';
import { DEMO_USERS } from '@codemark/core';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { signIn } from '../../../test/client';
import { expectRowsGrowth, T0 as LOAD_T0 } from '../../../test/rows';
import { createDb } from '../../db/client';
import { classList, examMembers, exams } from '../../db/schema';
import { clock } from '../../platform/clock';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

type Client = Awaited<ReturnType<typeof signIn>>;
let professor: Client;
let ana: Client;
let bor: Client;
beforeAll(async () => {
  [professor, ana, bor] = await Promise.all([
    signIn('professor'),
    signIn('student1'),
    signIn('student2'),
  ]);
});
afterEach(() => clock.set(null));

/** An exam of the demo professor that opens at T0 + 1 hour, in `phase`; returns its ID and join code. */
async function makeExam(phase: 'draft' | 'published' | 'released' = 'published') {
  clock.set(T0);
  const res = await professor.request('POST', '/exams', {
    title: 'Class list',
    opensAt: iso(T0 + HOUR),
    closesAt: iso(T0 + 3 * HOUR),
    practice: false,
  });
  const { id } = ExamSummary.parse(await res.json());
  await db.update(exams).set({ phase, currentVersion: 1 }).where(eq(exams.id, id));
  const row = await db.select({ joinCode: exams.joinCode }).from(exams).where(eq(exams.id, id));
  return { examId: id, joinCode: row[0]!.joinCode };
}

const put = (examId: string, body: unknown) =>
  professor.request('PUT', `/exams/${examId}/class-list`, body);
const listOf = async (examId: string) =>
  (await db.select().from(classList).where(eq(classList.examId, examId)))
    .map((row) => row.enrolmentNo)
    .sort();
const join = (who: Client, joinCode: string, enrolmentNo: string) =>
  who.request('POST', '/exams/join', { joinCode, enrolmentNo });
const numberOf = async (examId: string, userId: string) =>
  (
    await db
      .select({ enrolmentNo: examMembers.enrolmentNo })
      .from(examMembers)
      .where(and(eq(examMembers.examId, examId), eq(examMembers.userId, userId)))
      .get()
  )?.enrolmentNo;
const errorOf = async (res: Response) => ({
  status: res.status,
  code: ApiErrorBody.parse(await res.json()).error.code,
});

describe('exams.classList (api.md #8)', () => {
  it("stores each number once and counts them, in this exam's list only", async () => {
    const { examId } = await makeExam();
    const other = await makeExam();
    await put(other.examId, { enrolmentNos: ['63249999'] });

    // A leading zero stays: the numbers are stored as text.
    const res = await put(examId, { enrolmentNos: ['63240002', '01240001', '63240002'] });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 2 });
    expect(await listOf(examId)).toEqual(['01240001', '63240002']);
    expect(await listOf(other.examId)).toEqual(['63249999']);
  });

  it('replaces the whole list, and [] removes it', async () => {
    const { examId } = await makeExam();
    await put(examId, { enrolmentNos: ['63240001', '63240002'] });

    expect(await (await put(examId, { enrolmentNos: ['63240003'] })).json()).toEqual({
      count: 1,
    });
    expect(await listOf(examId)).toEqual(['63240003']);

    expect(await (await put(examId, { enrolmentNos: [] })).json()).toEqual({ count: 0 });
    expect(await listOf(examId)).toEqual([]);
  });

  it('lets only listed numbers join while the list exists, and anyone once it is removed', async () => {
    const { examId, joinCode } = await makeExam();
    await put(examId, { enrolmentNos: [DEMO_USERS.student1.enrolmentNo!] });

    expect(await errorOf(await join(bor, joinCode, '63240002'))).toEqual({
      status: 403,
      code: 'ENROLMENT_NOT_LISTED',
    });
    expect((await join(ana, joinCode, DEMO_USERS.student1.enrolmentNo!)).status).toBe(200);

    await put(examId, { enrolmentNos: [] });
    expect((await join(bor, joinCode, '63240002')).status).toBe(200);
  });

  it('keeps members whose number a new list leaves out', async () => {
    const { examId, joinCode } = await makeExam();
    expect((await join(ana, joinCode, '63240001')).status).toBe(200);

    await put(examId, { enrolmentNos: ['63240002'] });

    expect(await numberOf(examId, ana.me.id)).toBe('63240001');
  });

  it.each(['draft', 'published', 'released'] as const)(
    'is allowed for a %s exam',
    async (phase) => {
      const { examId } = await makeExam(phase);
      clock.set(T0 + 4 * HOUR); // a published exam is closed by then
      expect((await put(examId, { enrolmentNos: ['63240001'] })).status).toBe(200);
      expect(await listOf(examId)).toEqual(['63240001']);
    },
  );

  it(`stores a full list of ${LIMITS.classListMax} numbers`, async () => {
    const { examId } = await makeExam();
    const numbers = Array.from({ length: LIMITS.classListMax }, (_, i) => String(70_000_000 + i));
    const res = await put(examId, { enrolmentNos: numbers });
    expect(await res.json()).toEqual({ count: LIMITS.classListMax });
    expect(await listOf(examId)).toEqual(numbers);
  });

  it.each([
    ['a number with 7 digits', { enrolmentNos: ['6324000'] }],
    ['a number with 9 digits', { enrolmentNos: ['632400011'] }],
    ['a number with a letter', { enrolmentNos: ['6324000a'] }],
    ['a number as a number', { enrolmentNos: [63240001] }],
    [
      `more than ${LIMITS.classListMax} numbers`,
      {
        enrolmentNos: Array.from({ length: LIMITS.classListMax + 1 }, (_, i) =>
          String(70_000_000 + i),
        ),
      },
    ],
    ['no list', {}],
  ])('answers 400 BAD_REQUEST for %s and keeps the list', async (_, body) => {
    const { examId } = await makeExam();
    await put(examId, { enrolmentNos: ['63240001'] });

    expect(await errorOf(await put(examId, body))).toEqual({ status: 400, code: 'BAD_REQUEST' });
    expect(await listOf(examId)).toEqual(['63240001']);
  });

  it('grows at most linearly with the list (CAP-8)', async () => {
    clock.set(LOAD_T0);
    await expectRowsGrowth({
      user: 'professor',
      growth: 'linear',
      method: 'PUT',
      // A list as long as the class, so the delete reads the stored list of the same size.
      setup: async (setupDb, exam) => {
        await setupDb.insert(classList).select(
          setupDb
            .select({ examId: examMembers.examId, enrolmentNo: examMembers.enrolmentNo })
            .from(examMembers)
            .where(and(eq(examMembers.examId, exam.examId), eq(examMembers.role, 'student'))),
        );
      },
      path: (exam) => `/exams/${exam.examId}/class-list`,
      body: (exam) => ({
        enrolmentNos: exam.studentIds.map((_, i) => String(70_000_000 + i)),
      }),
    });
  });
});
