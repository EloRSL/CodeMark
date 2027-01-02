import { env } from 'cloudflare:workers';
import {
  ApiErrorBody,
  DEFAULT_SETTINGS,
  ExamForProfessor,
  ExamForStudent,
  ExamListResponse,
} from '@codemark/contracts';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signIn } from '../../../test/client';
import { app } from '../../app';
import { createDb } from '../../db/client';
import {
  criterionAdjustments,
  examMembers,
  examVersions,
  exams,
  notices,
  taskAdjustments,
  users,
} from '../../db/schema';
import { clock } from '../../platform/clock';
import { buildGradesCsvRows } from './routes';
import { closeDueExams, getExam, getExamDetail, updateExamSettings } from './service';

const db = createDb(env.DB);
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const anonymousRequest = (method: string, path: string, body?: unknown) =>
  app.request(
    `/api${path}`,
    {
      method,
      headers: { Origin: env.APP_ORIGIN },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );

async function errorCode(res: Response) {
  if (res.status === 0) return null;
  const body = ApiErrorBody.parse(await res.clone().json());
  return { status: res.status, code: body.error.code };
}

afterEach(() => {
  clock.set(null);
  vi.restoreAllMocks();
});

describe('exams endpoints', () => {
  it('builds removed-task CSV rows with per-task confirmed scores', () => {
    const taskOne = crypto.randomUUID();
    const taskTwo = crypto.randomUUID();
    const criterionOne = crypto.randomUUID();
    const criterionTwo = crypto.randomUUID();
    const tasks = [
      {
        id: taskOne,
        title: 'First task',
        instructions: '',
        tips: '',
        starterCode: '',
        timeLimitMs: 2000,
        criteria: [
          {
            id: criterionOne,
            name: 'Correctness',
            description: '',
            maxPoints: 4,
            kind: 'ai' as const,
          },
        ],
        tests: [],
      },
      {
        id: taskTwo,
        title: 'Second task',
        instructions: '',
        tips: '',
        starterCode: '',
        timeLimitMs: 2000,
        criteria: [
          {
            id: criterionTwo,
            name: 'Style',
            description: '',
            maxPoints: 6,
            kind: 'ai' as const,
          },
        ],
        tests: [],
      },
    ];
    const rows = buildGradesCsvRows(
      [
        { userId: 'student-1', name: 'Ana-Marija', enrolmentNo: '63240001' },
        { userId: 'student-2', name: '=SUM(1)', enrolmentNo: '63240002' },
        { userId: 'student-3', name: 'Cene', enrolmentNo: null },
      ],
      tasks,
      [
        { studentId: 'student-1', taskId: taskOne, criterionId: criterionOne, points: 4 },
        { studentId: 'student-1', taskId: taskTwo, criterionId: criterionTwo, points: 3 },
        { studentId: 'student-2', taskId: taskTwo, criterionId: criterionTwo, points: 6 },
      ],
      [
        {
          taskId: taskOne,
          removed: true,
          keepAsBonus: false,
          decidedAt: new Date(T0).toISOString(),
        },
      ],
      [],
      DEFAULT_SETTINGS,
    );
    expect(rows).toEqual([
      ['63240001', 'Ana-Marija', '4,00', '3,00', '3,00', '6,00', '50,00', '6'],
      ['63240002', '=SUM(1)', '', '6,00', '6,00', '6,00', '100,00', '10'],
      ['', 'Cene', '', '', '0,00', '6,00', '0,00', '5'],
    ]);
  });

  it("leaves a criterion removed without bonus out of its task's column (S50)", () => {
    const [taskId, kept, gone] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const otherId = crypto.randomUUID();
    const criterion = (id: string, maxPoints: number) => ({
      id,
      name: 'Criterion',
      description: '',
      maxPoints,
      kind: 'ai' as const,
    });
    const task = {
      id: taskId,
      title: 'Task',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [criterion(kept, 4), criterion(gone, 6)],
      tests: [],
    };
    const row = (keepAsBonus: boolean, points: [string, number][], removed = true) =>
      buildGradesCsvRows(
        [{ userId: 'student-1', name: 'Ana', enrolmentNo: '63240001' }],
        [task, { ...task, id: otherId }], // the same criterion IDs in another task
        [
          ...points.map(([criterionId, p]) => ({
            studentId: 'student-1',
            taskId,
            criterionId,
            points: p,
          })),
          { studentId: 'student-1', taskId: otherId, criterionId: gone, points: 2 },
        ],
        [],
        [
          {
            taskId,
            criterionId: gone,
            removed,
            keepAsBonus,
            decidedAt: new Date(T0).toISOString(),
          },
        ],
        DEFAULT_SETTINGS,
      )[0]!.slice(2);
    const both: [string, number][] = [
      [kept, 3],
      [gone, 5],
    ];
    expect(row(false, both)).toEqual(['3,00', '2,00', '5,00', '14,00', '35,71', '5']);
    expect(row(true, both)).toEqual(['8,00', '2,00', '10,00', '14,00', '71,43', '8']);
    expect(row(false, both, false)).toEqual(['8,00', '2,00', '10,00', '20,00', '50,00', '6']);
    expect(row(false, [[gone, 5]])).toEqual(['', '2,00', '2,00', '14,00', '14,29', '5']);
  });

  it('creates and lists an exam, then protects student draft access', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Algebra',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    expect(create.status).toBe(200);
    const summary = (await create.json()) as { id: string };
    const stored = await db
      .select({ joinCode: exams.joinCode })
      .from(exams)
      .where(eq(exams.id, summary.id))
      .get();
    expect(stored?.joinCode).toMatch(
      /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    );
    const list = await professor.request('GET', '/exams');
    const listBody = ExamListResponse.parse(await list.json());
    expect(listBody.exams).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: summary.id, title: 'Algebra' }),
        expect.objectContaining({ title: 'Demo exam' }),
        expect.objectContaining({ title: 'Practice' }),
        expect.objectContaining({ title: 'Closed exam' }),
      ]),
    );

    expect(listBody.exams).toHaveLength(4);
    const student = await signIn('student1');
    const studentGet = await student.request('GET', `/exams/${summary.id}`);
    expect(studentGet.status).toBe(404);
  });

  it('retries exam creation only after a join-code collision', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const existing = await professor.request('POST', '/exams', {
      title: 'Existing code',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const existingExam = (await existing.json()) as { id: string };
    await db.update(exams).set({ joinCode: 'AAAA-AAAA' }).where(eq(exams.id, existingExam.id));

    let generated = 0;
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint8Array) array.fill(generated++ === 0 ? 0 : 1);
      return array;
    });
    const response = await professor.request('POST', '/exams', {
      title: 'Retry code collision',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    expect(response.status).toBe(200);
    const created = (await response.json()) as { id: string };
    const stored = await db
      .select({ joinCode: exams.joinCode })
      .from(exams)
      .where(eq(exams.id, created.id))
      .get();
    expect(generated).toBe(2);
    expect(stored?.joinCode).toBe('BBBB-BBBB');
  });

  it('saves and publishes a valid draft, and does not leak hidden tests to students', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Secrets',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const summary = (await create.json()) as { id: string };
    await db.update(exams).set({ joinCode: 'SECR-ETS2' }).where(eq(exams.id, summary.id));
    const taskId = crypto.randomUUID();
    const criterionId = crypto.randomUUID();
    const publicTestId = crypto.randomUUID();
    const hiddenTestId = crypto.randomUUID();
    const draft = {
      schemaVersion: 1,
      tasks: [
        {
          id: taskId,
          title: 'Task',
          instructions: 'Solve',
          tips: 'Use a loop',
          starterCode: '',
          timeLimitMs: 2000,
          criteria: [
            {
              id: criterionId,
              name: 'Correctness',
              description: '',
              maxPoints: 1,
              kind: 'ai' as const,
            },
          ],
          tests: [
            { id: publicTestId, visibility: 'public', input: '1', expectedOutput: '1' },
            { id: hiddenTestId, visibility: 'hidden', input: 'SECRET', expectedOutput: 'ANSWER' },
          ],
        },
      ],
    };
    expect((await professor.request('PUT', `/exams/${summary.id}/draft`, draft)).status).toBe(200);
    expect((await professor.request('POST', `/exams/${summary.id}/publish`)).status).toBe(200);
    const changedDraft = {
      ...draft,
      tasks: draft.tasks.map((task) => ({ ...task, title: 'Current draft title' })),
    };
    expect(
      (await professor.request('PUT', `/exams/${summary.id}/draft`, changedDraft)).status,
    ).toBe(200);
    const professorGet = (await (
      await professor.request('GET', `/exams/${summary.id}`)
    ).json()) as {
      draft: { tasks: { title: string }[] };
      finalVersionTasks: { id: string; title: string; criteria: unknown[] }[];
      joinCode: string;
    };
    expect(professorGet.draft.tasks[0]?.title).toBe('Current draft title');
    expect(professorGet.finalVersionTasks).toMatchObject([
      { id: taskId, title: 'Task', criteria: [{ id: criterionId }] },
    ]);
    expect(professorGet.joinCode).toBe('SECR-ETS2');
    clock.set(T0 + 600000);
    await db
      .insert(examMembers)
      .values([
        {
          examId: summary.id,
          userId: (await signIn('student1')).me.id,
          role: 'student',
          enrolmentNo: '63240001',
          joinedAt: T0,
        },
        {
          examId: summary.id,
          userId: (await signIn('student2')).me.id,
          role: 'student',
          enrolmentNo: '63240002',
          joinedAt: T0,
          finishedAt: T0 + 300000,
        },
      ])
      .run();
    const studentGet = await (await signIn('student1')).request('GET', `/exams/${summary.id}`);
    expect(studentGet.status).toBe(200);
    const studentBody = await studentGet.json();
    expect(ExamForStudent.parse(studentBody).finishedAt).toBeNull();
    const finishedGet = await (await signIn('student2')).request('GET', `/exams/${summary.id}`);
    expect(ExamForStudent.parse(await finishedGet.json()).finishedAt).toBe(
      new Date(T0 + 300000).toISOString(),
    );
    const studentText = JSON.stringify(studentBody);
    expect(studentText).not.toContain('SECRET');
    expect(studentText).not.toContain('ANSWER');
    expect(studentText).not.toContain(hiddenTestId);
    expect(studentText).not.toContain('"draft"');
    expect(studentText).not.toContain('"snapshot"');
  });

  it('fails loudly when the current published version row is missing', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const student = await signIn('student3');
    const create = await professor.request('POST', '/exams', {
      title: 'Missing version row',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const task = {
      id: crypto.randomUUID(),
      title: 'Task',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        {
          id: crypto.randomUUID(),
          name: 'Correctness',
          description: '',
          maxPoints: 1,
          kind: 'ai' as const,
        },
      ],
      tests: [],
    };
    await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [task],
    });
    expect((await professor.request('POST', `/exams/${exam.id}/publish`)).status).toBe(200);
    await db.insert(examMembers).values({
      examId: exam.id,
      userId: student.me.id,
      role: 'student',
      enrolmentNo: '63240003',
      joinedAt: T0,
    });
    await db.delete(examVersions).where(eq(examVersions.examId, exam.id));

    await expect(
      getExamDetail(db, exam.id, { role: 'professor', finishedAt: null }, T0),
    ).rejects.toThrow(`Exam ${exam.id} has no row for version 1`);
    const professorResponse = await professor.request('GET', `/exams/${exam.id}`);
    expect(await errorCode(professorResponse)).toEqual({ status: 500, code: 'INTERNAL' });
    const studentResponse = await student.request('GET', `/exams/${exam.id}`);
    expect(await errorCode(studentResponse)).toEqual({ status: 500, code: 'INTERNAL' });
  });

  it('fails loudly when a published version task row is broken', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Broken version row',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    await db
      .update(exams)
      .set({ phase: 'published', currentVersion: 1 })
      .where(eq(exams.id, exam.id));
    await db.insert(examVersions).values({
      examId: exam.id,
      version: 1,
      snapshot: {
        schemaVersion: 1,
        tasks: [
          {
            id: crypto.randomUUID(),
            title: 'Broken task',
            instructions: '',
            tips: '',
            starterCode: '',
            timeLimitMs: 2000,
            criteria: [],
            tests: [],
          },
        ],
      },
      studentView: { schemaVersion: 1, tasks: [] },
      note: 'broken',
      createdAt: T0,
    });
    await db.run(
      sql`UPDATE exam_versions
          SET snapshot = json_remove(snapshot, '$.tasks[0].title')
          WHERE exam_id = ${exam.id} AND version = 1`,
    );
    expect(await errorCode(await professor.request('GET', `/exams/${exam.id}`))).toEqual({
      status: 500,
      code: 'INTERNAL',
    });
  });

  it('checks authentication, membership, and role on every exam endpoint', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const student = await signIn('student1');
    const outsider = await signIn('student3');
    const create = await professor.request('POST', '/exams', {
      title: 'Access checks',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    await db.insert(examMembers).values({
      examId: exam.id,
      userId: student.me.id,
      role: 'student',
      enrolmentNo: '63240001',
      joinedAt: T0,
    });

    expect(await errorCode(await anonymousRequest('POST', '/exams', {}))).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(await errorCode(await student.request('POST', '/exams', {}))).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(await errorCode(await anonymousRequest('GET', '/exams'))).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect((await student.request('GET', '/exams')).status).toBe(200);
    const studentList = (await (await student.request('GET', '/exams')).json()) as {
      exams: Record<string, unknown>[];
    };
    expect(studentList.exams[0]).not.toHaveProperty('draft');
    expect(studentList.exams[0]).not.toHaveProperty('snapshot');
    expect(studentList.exams[0]).not.toHaveProperty('joinCode');

    const detailPath = `/exams/${exam.id}`;
    expect(await errorCode(await anonymousRequest('GET', detailPath))).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(await errorCode(await outsider.request('GET', detailPath))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect((await student.request('GET', detailPath)).status).toBe(200);

    const professorEndpoints: [string, string, unknown?][] = [
      ['PUT', `${detailPath}/draft`, { schemaVersion: 1, tasks: [] }],
      ['PATCH', `${detailPath}/settings`, { title: 'Updated' }],
      ['POST', `${detailPath}/publish`],
      ['POST', `${detailPath}/versions`, { note: 'Change' }],
      [
        'PUT',
        `${detailPath}/tasks/${crypto.randomUUID()}/adjustment`,
        { removed: false, keepAsBonus: false },
      ],
      ['GET', `${detailPath}/grades.csv`],
    ];
    for (const [method, path, body] of professorEndpoints) {
      expect(await errorCode(await anonymousRequest(method, path, body))).toMatchObject({
        status: 401,
        code: 'UNAUTHENTICATED',
      });
      expect(await errorCode(await outsider.request(method, path, body))).toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
      expect(await errorCode(await student.request(method, path, body))).toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
    }
  });

  it('exports the whole CSV text with a removed task in both languages', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const students = [await signIn('student1'), await signIn('student2')];
    const originalUsers = await db.select().from(users);
    const create = await professor.request('POST', '/exams', {
      title: 'Whole CSV',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const task = (title: string, maxPoints: number) => ({
      id: crypto.randomUUID(),
      title,
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        { id: crypto.randomUUID(), name: title, description: '', maxPoints, kind: 'ai' as const },
      ],
      tests: [],
    });
    const [kept, removed] = [task('=HYPERLINK("x");\ncontinued', 4), task('-Loop', 6)];
    await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [kept, removed],
    });
    expect((await professor.request('POST', `/exams/${exam.id}/publish`)).status).toBe(200);
    await db.insert(examMembers).values(
      students.map((student, index) => ({
        examId: exam.id,
        userId: student.me.id,
        role: 'student' as const,
        enrolmentNo: `6324000${index + 1}`,
        joinedAt: T0,
      })),
    );
    clock.set(T0 + 7200000);
    expect(
      (
        await professor.request('PUT', `/exams/${exam.id}/tasks/${removed.id}/adjustment`, {
          removed: true,
          keepAsBonus: false,
        })
      ).status,
    ).toBe(200);

    try {
      await db.update(users).set({ name: 'Ana-Marija' }).where(eq(users.id, students[0]!.me.id));
      await db.update(users).set({ name: '=SUM("1")' }).where(eq(users.id, students[1]!.me.id));
      const rows =
        '63240001;Ana-Marija;;;0,00;4,00;0,00;5\r\n' +
        `63240002;"'=SUM(""1"")";;;0,00;4,00;0,00;5\r\n`;
      const titles = (removedSuffix: string) =>
        `"'=HYPERLINK(""x"");\ncontinued";'-Loop (${removedSuffix})`;
      for (const [locale, header] of [
        ['en', `Enrolment number;Name;${titles('removed')};Total;Max;Percent;Grade`],
        ['sl', `Vpisna številka;Ime;${titles('odstranjena')};Skupaj;Največ;Odstotek;Ocena`],
      ] as const) {
        await db.update(users).set({ locale }).where(eq(users.id, professor.me.id));
        const response = await professor.request('GET', `/exams/${exam.id}/grades.csv`);
        expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
        expect(response.headers.get('Content-Disposition')).toBe(
          `attachment; filename="grades-${exam.id}.csv"`,
        );
        // ignoreBOM keeps the BOM, which text() would strip.
        const csv = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          await response.arrayBuffer(),
        );
        expect(csv).toBe(`\ufeff${header}\r\n${rows}`);
      }
    } finally {
      for (const user of originalUsers) {
        await db
          .update(users)
          .set({ name: user.name, locale: user.locale })
          .where(eq(users.id, user.id));
      }
    }
  });

  it('publishes changed drafts as new versions and rejects invalid version transitions', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Versions',
      opensAt: new Date(T0 + 3600000).toISOString(),
      closesAt: new Date(T0 + 7200000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    expect(
      await errorCode(await professor.request('POST', `/exams/${exam.id}/versions`, { note: '' })),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    const draft = {
      schemaVersion: 1,
      tasks: [
        {
          id: crypto.randomUUID(),
          title: 'Versioned task',
          instructions: 'Solve',
          tips: '',
          starterCode: 'print(1)',
          timeLimitMs: 2000,
          criteria: [
            {
              id: crypto.randomUUID(),
              name: 'Correctness',
              description: '',
              maxPoints: 1,
              kind: 'ai',
            },
          ],
          tests: [],
        },
      ],
    };
    expect(
      (await professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Before' })).status,
    ).toBe(409);
    expect(
      await errorCode(
        await professor.request('PUT', `/exams/${exam.id}/draft`, {
          schemaVersion: 1,
          tasks: [{}],
        }),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    await professor.request('PUT', `/exams/${exam.id}/draft`, draft);
    expect((await professor.request('POST', `/exams/${exam.id}/publish`)).status).toBe(200);
    expect(await professor.request('POST', `/exams/${exam.id}/publish`)).toMatchObject({
      status: 409,
    });
    expect(
      await errorCode(
        await professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Same' }),
      ),
    ).toMatchObject({ status: 409, code: 'CONFLICT' });
    await professor.request('PUT', `/exams/${exam.id}/draft`, { schemaVersion: 1, tasks: [] });
    expect(
      await errorCode(
        await professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Empty' }),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });

    const retitled = (title: string) => ({
      ...draft,
      tasks: draft.tasks.map((task) => ({ ...task, title })),
    });
    await professor.request('PUT', `/exams/${exam.id}/draft`, retitled('Scheduled title'));
    expect(
      (await professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Scheduled' })).status,
    ).toBe(200);
    await professor.request('PUT', `/exams/${exam.id}/draft`, retitled('Updated title'));
    clock.set(T0 + 3600001);
    expect(
      (
        await professor.request('POST', `/exams/${exam.id}/versions`, {
          note: 'Updated',
        })
      ).status,
    ).toBe(200);
    const versions = await db
      .select({ version: examVersions.version })
      .from(examVersions)
      .where(eq(examVersions.examId, exam.id));
    expect(versions.map(({ version }) => version)).toEqual([1, 2, 3]);
    expect(
      (await db.select().from(notices).where(eq(notices.examId, exam.id))).filter(
        (notice) => notice.kind === 'task_changed',
      ),
    ).toEqual([
      expect.objectContaining({
        userId: null,
        kind: 'task_changed',
        payload: { version: 3, note: 'Updated' },
      }),
    ]);
  });

  it('returns conflict when publishing the same exam concurrently', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Concurrent publish',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const task = {
      id: crypto.randomUUID(),
      title: 'Task',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        {
          id: crypto.randomUUID(),
          name: 'Correctness',
          description: '',
          maxPoints: 1,
          kind: 'ai',
        },
      ],
      tests: [],
    };
    await professor.request('PUT', `/exams/${exam.id}/draft`, { schemaVersion: 1, tasks: [task] });
    const responses = await Promise.all([
      professor.request('POST', `/exams/${exam.id}/publish`),
      professor.request('POST', `/exams/${exam.id}/publish`),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it('returns conflict when creating the same version concurrently', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Concurrent version',
      opensAt: new Date(T0 + 60000).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const task = {
      id: crypto.randomUUID(),
      title: 'Task',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        {
          id: crypto.randomUUID(),
          name: 'Correctness',
          description: '',
          maxPoints: 1,
          kind: 'ai',
        },
      ],
      tests: [],
    };
    await professor.request('PUT', `/exams/${exam.id}/draft`, { schemaVersion: 1, tasks: [task] });
    expect((await professor.request('POST', `/exams/${exam.id}/publish`)).status).toBe(200);
    await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [{ ...task, title: 'Updated task' }],
    });
    const requests = [
      professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Concurrent A' }),
      professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Concurrent B' }),
    ];
    const responses = await Promise.all(requests);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it('updates settings and rejects closing practice exams', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const practiceCreate = await professor.request('POST', '/exams', {
      title: 'Practice',
      opensAt: new Date(T0).toISOString(),
      closesAt: null,
      practice: true,
    });
    const practice = (await practiceCreate.json()) as { id: string };
    expect(
      await errorCode(await professor.request('PATCH', `/exams/${practice.id}/settings`, {})),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(
      await errorCode(
        await professor.request('PATCH', `/exams/${practice.id}/settings`, {
          closesAt: new Date(T0 + 1000).toISOString(),
        }),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });

    const normalCreate = await professor.request('POST', '/exams', {
      title: 'Normal',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 3600000).toISOString(),
      practice: false,
    });
    const normal = (await normalCreate.json()) as { id: string };
    const moved = await professor.request('PATCH', `/exams/${normal.id}/settings`, {
      opensAt: new Date(T0 + 500).toISOString(),
    });
    expect(((await moved.json()) as { opensAt: string }).opensAt).toBe(
      new Date(T0 + 500).toISOString(),
    );
    expect((await getExam(db, normal.id))?.opensAt).toBe(T0 + 500);
    await db.update(exams).set({ phase: 'published' }).where(eq(exams.id, normal.id));
    clock.set(T0 + 1000);
    expect(
      await errorCode(
        await professor.request('PATCH', `/exams/${normal.id}/settings`, {
          opensAt: new Date(T0 + 500).toISOString(),
        }),
      ),
    ).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(
      (
        await professor.request('PATCH', `/exams/${normal.id}/settings`, {
          closesAt: new Date(T0 - 1000).toISOString(),
        })
      ).status,
    ).toBe(200);
  });

  it('covers publish, version, adjustment, and CSV state errors', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Transitions',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 7200000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const emptyDraft = { schemaVersion: 1, tasks: [] };
    expect(
      await errorCode(await professor.request('POST', `/exams/${exam.id}/publish`)),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(
      await errorCode(await professor.request('GET', `/exams/${exam.id}/grades.csv`)),
    ).toMatchObject({ status: 409, code: 'CONFLICT' });
    await professor.request('PUT', `/exams/${exam.id}/draft`, emptyDraft);

    const taskId = crypto.randomUUID();
    const task = {
      id: taskId,
      title: 'Adjustment target',
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria: [
        {
          id: crypto.randomUUID(),
          name: 'Correctness',
          description: '',
          maxPoints: 1,
          kind: 'ai',
        },
      ],
      tests: [],
    };
    await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [task],
    });
    expect(
      await errorCode(
        await professor.request('PUT', `/exams/${exam.id}/tasks/${taskId}/adjustment`, {
          removed: true,
          keepAsBonus: false,
        }),
      ),
    ).toMatchObject({ status: 409, code: 'CONFLICT' });
    await professor.request('POST', `/exams/${exam.id}/publish`);
    await db.update(exams).set({ closedAt: T0 }).where(eq(exams.id, exam.id));
    expect(
      await errorCode(
        await professor.request('PUT', `/exams/${exam.id}/tasks/${taskId}/adjustment`, {}),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(
      await errorCode(
        await professor.request('POST', `/exams/${exam.id}/versions`, { note: 'Closed' }),
      ),
    ).toMatchObject({ status: 409, code: 'EXAM_CLOSED' });
    expect(
      await errorCode(
        await professor.request(
          'PUT',
          `/exams/${exam.id}/tasks/${crypto.randomUUID()}/adjustment`,
          {
            removed: true,
            keepAsBonus: false,
          },
        ),
      ),
    ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(
      (
        await professor.request('PUT', `/exams/${exam.id}/tasks/${taskId}/adjustment`, {
          removed: true,
          keepAsBonus: true,
        })
      ).status,
    ).toBe(200);
    expect(
      await db.select().from(taskAdjustments).where(eq(taskAdjustments.examId, exam.id)),
    ).toContainEqual(expect.objectContaining({ taskId, removed: true, keepAsBonus: true }));
    // no student has a grade to change before the release
    expect(await db.select().from(notices).where(eq(notices.examId, exam.id))).toEqual([]);
    const student = await signIn('student2');
    await db.insert(examMembers).values({
      examId: exam.id,
      userId: student.me.id,
      role: 'student',
      enrolmentNo: '63240002',
      joinedAt: T0,
    });
    await db.update(exams).set({ phase: 'released' }).where(eq(exams.id, exam.id));
    expect(
      (
        await professor.request('PUT', `/exams/${exam.id}/tasks/${taskId}/adjustment`, {
          removed: false,
          keepAsBonus: false,
        })
      ).status,
    ).toBe(200);
    const gradeChanged = await db.select().from(notices).where(eq(notices.examId, exam.id));
    expect(gradeChanged.filter((notice) => notice.kind === 'grade_changed')).toEqual([
      expect.objectContaining({ userId: null, kind: 'grade_changed' }),
    ]);
    expect(
      (
        await professor.request('PATCH', `/exams/${exam.id}/settings`, {
          settings: {
            scale: 'percent',
            thresholds: { '6': 50, '7': 60, '8': 70, '9': 80, '10': 90 },
            autocomplete: true,
          },
        })
      ).status,
    ).toBe(409);
  });

  it('adjusts one criterion, only after closing, and tells the students after the release (S50)', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Criteria',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 7200000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    const shared = crypto.randomUUID(); // both tasks have it: IDs are unique only within a task
    const criterion = (id: string, name: string) => ({
      id,
      name,
      description: '',
      maxPoints: 2,
      kind: 'ai' as const,
    });
    const only = crypto.randomUUID();
    const task = (title: string, criteria: ReturnType<typeof criterion>[]) => ({
      id: crypto.randomUUID(),
      title,
      instructions: '',
      tips: '',
      starterCode: '',
      timeLimitMs: 2000,
      criteria,
      tests: [],
    });
    const [first, second] = [
      task('First', [criterion(shared, 'Shared'), criterion(only, 'Only')]),
      task('Second', [criterion(shared, 'Shared')]),
    ];
    await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [first, second],
    });
    await professor.request('POST', `/exams/${exam.id}/publish`);
    const adjust = (taskId: string, criterionId: string, body: unknown) =>
      professor.request(
        'PUT',
        `/exams/${exam.id}/tasks/${taskId}/criteria/${criterionId}/adjustment`,
        body,
      );
    const removed = { removed: true, keepAsBonus: false };
    expect(await errorCode(await adjust(first!.id, shared, removed))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    await db.update(exams).set({ closedAt: T0 }).where(eq(exams.id, exam.id));
    expect(await errorCode(await adjust(first!.id, shared, {}))).toMatchObject({ status: 400 });
    for (const [taskId, criterionId] of [
      [crypto.randomUUID(), shared],
      [first!.id, crypto.randomUUID()],
      [second!.id, only], // another task's criterion
    ] as const) {
      expect(await errorCode(await adjust(taskId, criterionId, removed))).toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    }

    const detail = async () =>
      ExamForProfessor.parse(await (await professor.request('GET', `/exams/${exam.id}`)).json());
    const saved = { taskId: first!.id, criterionId: shared, decidedAt: new Date(T0).toISOString() };
    const res = await adjust(first!.id, shared, removed);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...saved, ...removed });
    const before = await detail();
    expect(before.criterionAdjustments).toEqual([{ ...saved, ...removed }]);
    expect(before.adjustments).toEqual([]);
    expect(before.finalVersionTasks).toEqual([
      {
        id: first!.id,
        title: 'First',
        criteria: [
          { id: shared, name: 'Shared', maxPoints: 2 },
          { id: only, name: 'Only', maxPoints: 2 },
        ],
      },
      { id: second!.id, title: 'Second', criteria: [{ id: shared, name: 'Shared', maxPoints: 2 }] },
    ]);
    expect(
      await db
        .select({ by: criterionAdjustments.decidedBy })
        .from(criterionAdjustments)
        .where(eq(criterionAdjustments.examId, exam.id)),
    ).toEqual([{ by: professor.me.id }]);
    // The CSV leaves the criterion out too: 4 of the 6 points are left.
    const student = await signIn('student1');
    await db.insert(examMembers).values({
      examId: exam.id,
      userId: student.me.id,
      role: 'student',
      enrolmentNo: '63240001',
      joinedAt: T0,
    });
    const csv = await (await professor.request('GET', `/exams/${exam.id}/grades.csv`)).text();
    expect(csv.split('\r\n')[1]).toMatch(/;0,00;4,00;0,00;5$/);
    const sent = () => db.select().from(notices).where(eq(notices.examId, exam.id));
    expect(await sent()).toEqual([]); // no grade to change before the release

    await db.update(exams).set({ phase: 'released' }).where(eq(exams.id, exam.id));
    clock.set(T0 + 1000);
    const bonus = { removed: true, keepAsBonus: true };
    expect((await adjust(first!.id, shared, bonus)).status).toBe(200);
    expect((await detail()).criterionAdjustments).toEqual([
      { ...saved, ...bonus, decidedAt: new Date(T0 + 1000).toISOString() },
    ]);
    expect(await sent()).toEqual([
      expect.objectContaining({
        userId: null,
        kind: 'grade_changed',
        payload: { taskId: first!.id },
      }),
    ]);
  });

  it('returns the documented create, save, and settings errors', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    expect(
      await errorCode(
        await professor.request('POST', '/exams', {
          title: '',
          opensAt: new Date(T0).toISOString(),
          closesAt: new Date(T0 + 1000).toISOString(),
          practice: false,
        }),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });

    const create = await professor.request('POST', '/exams', {
      title: 'Settings errors',
      opensAt: new Date(T0 + 5000).toISOString(),
      closesAt: new Date(T0 + 10000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    expect(
      await errorCode(
        await professor.request('PATCH', `/exams/${exam.id}/settings`, {
          closesAt: new Date(T0 + 3000).toISOString(),
        }),
      ),
    ).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    await db.update(exams).set({ phase: 'released' }).where(eq(exams.id, exam.id));
    const releasedDraft = await professor.request('PUT', `/exams/${exam.id}/draft`, {
      schemaVersion: 1,
      tasks: [],
    });
    expect(await errorCode(releasedDraft)).toMatchObject({ status: 409, code: 'EXAM_CLOSED' });
    expect(
      await errorCode(
        await professor.request('PATCH', `/exams/${exam.id}/settings`, {
          settings: {
            scale: 'percent',
            thresholds: { '6': 50, '7': 60, '8': 70, '9': 80, '10': 90 },
            autocomplete: true,
          },
        }),
      ),
    ).toMatchObject({ status: 409, code: 'EXAM_CLOSED' });
    expect(
      await errorCode(
        await professor.request('PATCH', `/exams/${exam.id}/settings`, {
          closesAt: new Date(T0 + 12000).toISOString(),
        }),
      ),
    ).toMatchObject({ status: 409, code: 'EXAM_CLOSED' });
  });

  it('closes due exams once and stores a closing notification', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const create = await professor.request('POST', '/exams', {
      title: 'Deadline',
      opensAt: new Date(T0).toISOString(),
      closesAt: new Date(T0 + 1000).toISOString(),
      practice: false,
    });
    const exam = (await create.json()) as { id: string };
    await db.update(exams).set({ phase: 'published', closedAt: null }).where(eq(exams.id, exam.id));
    clock.set(T0 + 61000);
    const runJobs = () =>
      import('../../app').then(({ app: workerApp }) =>
        workerApp.request(
          '/api/test/run-jobs',
          { method: 'POST', headers: { Origin: env.APP_ORIGIN } },
          env,
        ),
      );
    await db.run(
      sql.raw(
        `CREATE TRIGGER fail_exam_closed_notice BEFORE INSERT ON notices
         WHEN NEW.exam_id = '${exam.id}' AND NEW.kind = 'exam_closed'
         BEGIN SELECT RAISE(FAIL, 'test notice failure'); END`,
      ),
    );
    try {
      const failedClose = await runJobs();
      expect(failedClose.status).toBe(500);
      expect(
        await db
          .select({ closedAt: exams.closedAt })
          .from(exams)
          .where(eq(exams.id, exam.id))
          .get(),
      ).toMatchObject({ closedAt: null });
    } finally {
      await db.run(sql.raw('DROP TRIGGER fail_exam_closed_notice'));
    }
    const closed = await runJobs();
    expect(closed.status).toBe(200);
    const firstRun = (await closed.json()) as { examsClosed: number };
    expect(firstRun.examsClosed).toBeGreaterThan(0);
    const stored = await db.select().from(exams).where(eq(exams.id, exam.id)).get();
    expect(stored?.closedAt).toBe(T0 + 61000);
    const closingNotices = await db.select().from(notices).where(eq(notices.examId, exam.id));
    expect(closingNotices).toEqual([
      expect.objectContaining({
        examId: exam.id,
        userId: professor.me.id,
        kind: 'exam_closed',
      }),
    ]);
    const secondRun = await runJobs();
    expect(secondRun.status).toBe(200);
    expect(await secondRun.json()).toMatchObject({ examsClosed: 0 });
    expect(await db.select().from(notices).where(eq(notices.examId, exam.id))).toHaveLength(1);
  });
});

describe('what each exam state allows', () => {
  const HOUR = 3600000;
  const iso = (ms: number) => new Date(ms).toISOString();
  type Client = Awaited<ReturnType<typeof signIn>>;

  const draftWith = (title: string) => ({
    schemaVersion: 1,
    tasks: [
      {
        id: '00000000-0000-4000-8000-0000000000a1',
        title,
        instructions: '',
        tips: '',
        starterCode: '',
        timeLimitMs: 2000,
        criteria: [
          {
            id: '00000000-0000-4000-8000-0000000000a2',
            name: 'Correctness',
            description: '',
            maxPoints: 1,
            kind: 'ai',
          },
        ],
        tests: [],
      },
    ],
  });

  /** An exam from T0 + 1 hour to T0 + 2 hours, published unless told otherwise. */
  async function newExam(professor: Client, publish = true): Promise<string> {
    const create = await professor.request('POST', '/exams', {
      title: 'States',
      opensAt: iso(T0 + HOUR),
      closesAt: iso(T0 + 2 * HOUR),
      practice: false,
    });
    const { id } = (await create.json()) as { id: string };
    await professor.request('PUT', `/exams/${id}/draft`, draftWith('First'));
    if (publish) {
      expect((await professor.request('POST', `/exams/${id}/publish`)).status).toBe(200);
    }
    return id;
  }

  const setPhase = (id: string, fields: Partial<typeof exams.$inferInsert>) =>
    db.update(exams).set(fields).where(eq(exams.id, id));

  it('stores a new title in every state, the release included', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor, false);
    const rename = async (title: string) => {
      const res = await professor.request('PATCH', `/exams/${id}/settings`, { title });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ title });
      expect((await getExam(db, id))?.title).toBe(title);
    };
    await rename('Draft title');
    await professor.request('POST', `/exams/${id}/publish`);
    await rename('Scheduled title');
    clock.set(T0 + HOUR);
    await rename('Open title');
    await setPhase(id, { closedAt: T0 + HOUR });
    await rename('Closed title');
    await setPhase(id, { phase: 'released', releasedAt: T0 + HOUR });
    await rename('Released title');
  });

  it('stores the grading settings until the release', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    const save = async (six: number) => {
      const settings = {
        scale: 'points' as const,
        thresholds: { '6': six, '7': 60, '8': 70, '9': 80, '10': 120 },
        autocomplete: false,
      };
      const res = await professor.request('PATCH', `/exams/${id}/settings`, { settings });
      expect(res.status).toBe(200);
      expect((await getExam(db, id))?.settings).toEqual(settings);
    };
    await save(1); // scheduled
    clock.set(T0 + HOUR);
    await save(2); // open
    await setPhase(id, { closedAt: T0 + HOUR });
    await save(3); // closed
  });

  it('moves both times of a scheduled exam, and the closing time of an open one', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    const move = async (body: { opensAt?: string; closesAt?: string }) => {
      const res = await professor.request('PATCH', `/exams/${id}/settings`, body);
      expect(res.status).toBe(200);
      return res.json();
    };
    const times = { opensAt: iso(T0 + HOUR / 2), closesAt: iso(T0 + 3 * HOUR) };
    expect(await move(times)).toMatchObject({ ...times, state: 'scheduled' });

    clock.set(T0 + HOUR);
    const later = iso(T0 + 4 * HOUR);
    expect(await move({ closesAt: later })).toMatchObject({ closesAt: later, state: 'open' });
    expect(await getExam(db, id)).toMatchObject({
      opensAt: T0 + HOUR / 2,
      closesAt: T0 + 4 * HOUR,
    });

    // a time that has passed closes the exam now, never earlier (api.md #15 rule 4)
    await move({ closesAt: iso(T0 + HOUR - 1) });
    expect((await getExam(db, id))?.closesAt).toBe(T0 + HOUR);
  });

  it('refuses a closing time equal to the opening time', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    const res = await professor.request('PATCH', `/exams/${id}/settings`, {
      closesAt: iso(T0 + HOUR),
    });
    expect(await errorCode(res)).toEqual({ status: 400, code: 'BAD_REQUEST' });
    expect((await getExam(db, id))?.closesAt).toBe(T0 + 2 * HOUR);
  });

  it('refuses a draft once the exam closes, also before the release', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    clock.set(T0 + HOUR);
    const save = (title: string) =>
      professor.request('PUT', `/exams/${id}/draft`, draftWith(title));
    expect((await save('Open')).status).toBe(200);
    await setPhase(id, { closedAt: T0 + HOUR });
    expect(await errorCode(await save('Closed'))).toEqual({ status: 409, code: 'EXAM_CLOSED' });
    const stored = await db.select().from(exams).where(eq(exams.id, id)).get();
    expect(stored?.draft.tasks[0]?.title).toBe('Open');
  });

  it('refuses a draft that started from an older one than the stored draft', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor, false);
    const detail = async () =>
      ExamForProfessor.parse(await (await professor.request('GET', `/exams/${id}`)).json());
    const save = (title: string, rev: number) =>
      professor.request('PUT', `/exams/${id}/draft?rev=${rev}`, draftWith(title));

    const { draftRev } = await detail(); // two tabs load the same draft
    const saved = await save('Tab one', draftRev);
    expect(await saved.json()).toEqual({ savedAt: iso(T0), rev: draftRev + 1 });
    expect(await errorCode(await save('Tab two', draftRev))).toEqual({
      status: 409,
      code: 'CONFLICT',
    });
    expect(await detail()).toMatchObject({
      draftRev: draftRev + 1,
      draft: { tasks: [{ title: 'Tab one' }] },
    });
    expect((await save('Tab one again', draftRev + 1)).status).toBe(200);
  });

  // Every page starts from revision 0. `closing` marks the last save of a page that closes.
  it.each<[string, { title: string; page?: 1 | 2; rev?: number; closing?: boolean }[], number[]]>([
    [
      'the save that still ran arrives first',
      [{ title: 'Running' }, { title: 'Last', closing: true }],
      [200, 200],
    ],
    [
      'the last save arrives first',
      [{ title: 'Last', closing: true }, { title: 'Running' }],
      [200, 409],
    ],
    [
      'another page saved instead of the save that still ran',
      [{ title: 'Last', page: 2 }, { title: 'Running' }, { title: 'Mine', closing: true }],
      [200, 409, 409],
    ],
    [
      'another page saved after the save that still ran',
      [{ title: 'Running' }, { title: 'Last', page: 2, rev: 1 }, { title: 'Mine', closing: true }],
      [200, 200, 409],
    ],
    [
      'two later saves of its own',
      [{ title: 'Running' }, { title: 'Last', rev: 1 }, { title: 'Late', closing: true }],
      [200, 200, 409],
    ],
    [
      'a save that says it is not the last one',
      [{ title: 'Last' }, { title: 'Next', closing: false }],
      [200, 409],
    ],
    [
      'a save without a page after its answered one',
      [
        { title: 'Running' },
        { title: 'Last', page: undefined, rev: 1 },
        { title: 'Mine', rev: 1, closing: true },
      ],
      [200, 200, 409],
    ],
  ])('keeps the newest draft of a closing page: %s', async (_case, sends, statuses) => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor, false);
    await db.update(exams).set({ draftRev: 0, draftPage: null }).where(eq(exams.id, id));
    const pages = { 1: crypto.randomUUID(), 2: crypto.randomUUID() };
    // another exam that the same page saved last
    const other = await newExam(professor, false);
    await db.update(exams).set({ draftRev: 1, draftPage: pages[1] }).where(eq(exams.id, other));

    const got: number[] = [];
    for (const send of sends) {
      const { title, page, rev = 0, closing } = { page: 1 as const, ...send };
      const query = new URLSearchParams({
        rev: String(rev),
        ...(page && { page: pages[page] }),
        ...(closing !== undefined && { closing: String(closing) }),
      });
      const res = await professor.request('PUT', `/exams/${id}/draft?${query}`, draftWith(title));
      got.push(res.status);
    }
    expect(got).toEqual(statuses);
    const stored = await db.select().from(exams).where(eq(exams.id, id)).get();
    expect(stored?.draft.tasks[0]?.title).toBe('Last');
    const untouched = await db.select().from(exams).where(eq(exams.id, other)).get();
    expect(untouched?.draftRev).toBe(1);
  });

  it('refuses a new version after the release, and still exports the grades', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    await setPhase(id, {
      phase: 'released',
      closedAt: T0,
      releasedAt: T0,
      draft: { ...(draftWith('Changed') as typeof exams.$inferSelect.draft) },
    });
    const version = await professor.request('POST', `/exams/${id}/versions`, { note: 'Late' });
    expect(await errorCode(version)).toEqual({ status: 409, code: 'EXAM_CLOSED' });
    expect((await professor.request('GET', `/exams/${id}/grades.csv`)).status).toBe(200);
  });

  it("refuses a new version that changes a published task's language", async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    const [python] = draftWith('First').tasks;
    const save = (tasks: unknown[]) =>
      professor.request('PUT', `/exams/${id}/draft`, { schemaVersion: 1, tasks });
    const publish = () => professor.request('POST', `/exams/${id}/versions`, { note: 'SQL' });

    expect((await save([{ ...python, language: 'sql' }])).status).toBe(200);
    expect(await errorCode(await publish())).toEqual({ status: 400, code: 'BAD_REQUEST' });
    expect((await getExam(db, id))?.currentVersion).toBe(1);

    const added = { ...python, id: crypto.randomUUID(), language: 'sql' };
    expect((await save([python, added])).status).toBe(200);
    expect((await publish()).status).toBe(200);
    expect((await getExam(db, id))?.currentVersion).toBe(2);

    // back to Python, which a task without a language is
    expect((await save([python, { ...added, language: undefined }])).status).toBe(200);
    expect(await errorCode(await publish())).toEqual({ status: 400, code: 'BAD_REQUEST' });
  });

  it('publishes version 1 without a note', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    expect(await (await professor.request('GET', `/exams/${id}`)).json()).toMatchObject({
      versions: [{ version: 1, createdAt: iso(T0), note: '' }],
    });
  });

  it('gives up after five join codes that are all taken', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor);
    await setPhase(id, { joinCode: 'CCCC-CCCC' });
    let generated = 0;
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      generated++;
      if (array instanceof Uint8Array) array.fill(2);
      return array;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const create = await professor.request('POST', '/exams', {
      title: 'No free code',
      opensAt: iso(T0),
      closesAt: iso(T0 + HOUR),
      practice: false,
    });
    expect(await errorCode(create)).toEqual({ status: 500, code: 'INTERNAL' });
    expect(generated).toBe(5);
  });

  it('refuses to publish an exam whose closing time has passed, until it gets a later one', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const id = await newExam(professor, false);
    clock.set(T0 + 2 * HOUR);
    const publish = () => professor.request('POST', `/exams/${id}/publish`);
    expect(await errorCode(await publish())).toEqual({ status: 400, code: 'BAD_REQUEST' });
    expect((await getExam(db, id))?.phase).toBe('draft'); // published, it would be closed for good
    const later = { closesAt: iso(T0 + 3 * HOUR) };
    expect((await professor.request('PATCH', `/exams/${id}/settings`, later)).status).toBe(200);
    expect((await publish()).status).toBe(200);
  });

  /** The database, but `first` runs just before a matching statement, or before any batch. */
  function dbAfter(match: RegExp, first: () => Promise<unknown>) {
    const late = (stmt: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(stmt, {
        get: (target, key: keyof D1PreparedStatement) =>
          key === 'bind'
            ? (...values: unknown[]) => late(target.bind(...values))
            : async (...args: unknown[]) => {
                await first();
                return (target[key] as (...a: unknown[]) => unknown)(...args);
              },
      });
    return createDb({
      prepare: (sql: string) => (match.test(sql) ? late(env.DB.prepare(sql)) : env.DB.prepare(sql)),
      batch: async (statements: D1PreparedStatement[]) => {
        await first();
        return env.DB.batch(statements);
      },
    } as unknown as D1Database);
  }

  it('refuses a new closing time when the exam closes while it is being saved', async () => {
    clock.set(T0);
    const id = await newExam(await signIn('professor'));
    const closing = dbAfter(/^update "exams"/, () => setPhase(id, { closedAt: T0 + 2 * HOUR }));
    const extend = updateExamSettings(closing, id, { closesAt: iso(T0 + 3 * HOUR) }, T0 + 2 * HOUR);
    await expect(extend).rejects.toMatchObject({ code: 'EXAM_CLOSED' });
    expect((await getExam(db, id))?.closesAt).toBe(T0 + 2 * HOUR);
  });

  it("doesn't close an exam that got a later closing time meanwhile", async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const now = T0 + 3 * HOUR;
    while ((await closeDueExams(db, now)) > 0); // the exams of the tests above
    const id = await newExam(professor);
    const extended = dbAfter(/^$/, () => setPhase(id, { closesAt: T0 + 4 * HOUR }));
    expect(await closeDueExams(extended, now)).toBe(0);
    expect((await getExam(db, id))?.closedAt).toBeNull();
    expect(await db.select().from(notices).where(eq(notices.examId, id))).toEqual([]);
  });

  it('counts an exam that two runs close at once only once', async () => {
    clock.set(T0);
    const professor = await signIn('professor');
    const now = T0 + 3 * HOUR;
    while ((await closeDueExams(db, now)) > 0); // the exams of the tests above
    const id = await newExam(professor);
    const closed = await Promise.all([closeDueExams(db, now), closeDueExams(db, now)]);
    expect(closed[0] + closed[1]).toBe(1);
    expect(await db.select().from(notices).where(eq(notices.examId, id))).toHaveLength(1);
  });
});
