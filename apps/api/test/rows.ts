import { DEFAULT_SETTINGS, LIMITS, type DemoUser, type ExamContent } from '@codemark/contracts';
import { buildStudentView, DEMO_USERS } from '@codemark/core';
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { getTableColumns, type Table } from 'drizzle-orm';
import { app } from '../src/app';
import { createDb, type BatchItem, type Db } from '../src/db/client';
import {
  criterionAdjustments,
  examMembers,
  examVersions,
  exams,
  submissions,
  users,
} from '../src/db/schema';
import { signIn } from './client';

/** The seeded exams open at T0 and close at T0 + 1 hour; set `clock` to the state you need. */
export const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const HOUR = 3_600_000;

/** One statement a request ran, and the rows D1 read for it. */
export type ReadRows = { sql: string; rows: number };

/**
 * `env` with a `DB` that adds up D1's `rows_read` for every statement (CAP-8). Drizzle reads
 * through `raw()`, which reports no meta, so a SELECT there runs a second time through `all()`
 * to read it; any other statement runs once through `run()`.
 */
export function countRowsRead(base: Env = env): { env: Env; statements: ReadRows[] } {
  const statements: ReadRows[] = [];
  // The real statement and its SQL behind each wrapped one, for batch().
  const real = new WeakMap<object, { stmt: D1PreparedStatement; sql: string }>();
  const record = (sql: string, result: D1Result) => {
    statements.push({ sql, rows: result.meta.rows_read });
    return result;
  };
  const wrap = (stmt: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const wrapped = {
      bind: (...values: unknown[]) => wrap(stmt.bind(...values), sql),
      run: async () => record(sql, await stmt.run()),
      all: async () => record(sql, await stmt.all()),
      first: async (column?: string) => {
        const row = record(sql, await stmt.all()).results[0] as Record<string, unknown> | undefined;
        return (column === undefined ? row : row?.[column]) ?? null;
      },
      raw: async (options?: { columnNames?: boolean }) => {
        if (/^\s*select\b/i.test(sql)) {
          const rows = await stmt.raw(options as { columnNames: true });
          record(sql, await stmt.all());
          return rows;
        }
        const { results } = record(sql, await stmt.run());
        const rows = (results as Record<string, unknown>[]).map((row) => Object.values(row));
        return options?.columnNames ? [Object.keys(results[0] ?? {}), ...rows] : rows;
      },
    };
    real.set(wrapped, { stmt, sql });
    return wrapped as unknown as D1PreparedStatement;
  };
  const db = {
    prepare: (sql: string) => wrap(base.DB.prepare(sql), sql),
    batch: async (stmts: D1PreparedStatement[]) => {
      const parts = stmts.map((s, i) => real.get(s) ?? { stmt: s, sql: `batch[${i}]` });
      const results = await base.DB.batch(parts.map((p) => p.stmt));
      results.forEach((result, i) =>
        statements.push({ sql: parts[i]?.sql ?? `batch[${i}]`, rows: result.meta.rows_read }),
      );
      return results;
    },
    exec: () => {
      throw new Error("countRowsRead can't count DB.exec(): it reports no rows read");
    },
  };
  return { env: { ...base, DB: db as unknown as D1Database }, statements };
}

function content(taskIds: string[]): ExamContent {
  return {
    schemaVersion: 1,
    tasks: taskIds.map((id, i) => ({
      id,
      title: `Task ${i + 1}`,
      instructions: 'Print the input',
      tips: '',
      starterCode: '',
      timeLimitMs: LIMITS.timeLimitMs.default,
      criteria: [
        // the task's own ID, so that a test can name the criterion in a path
        { id, name: 'Works', description: '', maxPoints: 1, kind: 'ai' },
      ],
      tests: [
        {
          id: crypto.randomUUID(),
          visibility: 'hidden',
          input: 'SECRET',
          expectedOutput: 'ANSWER',
        },
      ],
    })),
  };
}

/** A seeded exam: its ID, its task IDs and its student members other than student1. */
export type LoadExam = { examId: string; taskIds: string[]; studentIds: string[] };

/**
 * A published exam with 3 tasks, the demo professor, student1 with 2 submissions per task, and
 * `students` more students with `perTask` submissions per task each.
 */
export async function seedLoadExam(
  db: Db,
  options: { students: number; perTask: number; closed?: boolean },
): Promise<LoadExam> {
  const examId = crypto.randomUUID();
  const taskIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const studentIds = Array.from({ length: options.students }, () => crypto.randomUUID());
  const snapshot = content(taskIds);
  const professor = DEMO_USERS.professor.id;
  const student1 = DEMO_USERS.student1.id;
  // D1 allows 100 bound parameters per statement, and a row binds at most one per column.
  const chunked = <T>(table: Table, rows: T[], insert: (part: T[]) => BatchItem) => {
    const size = Math.floor(100 / Object.keys(getTableColumns(table)).length);
    return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
      insert(rows.slice(i * size, (i + 1) * size)),
    );
  };
  const submissionRows = [
    ...taskIds.flatMap((taskId) => [0, 1].map((n) => ({ taskId, studentId: student1, n }))),
    ...studentIds.flatMap((studentId) =>
      taskIds.flatMap((taskId) =>
        Array.from({ length: options.perTask }, (_, n) => ({ taskId, studentId, n })),
      ),
    ),
  ].map(({ taskId, studentId, n }) => ({
    id: crypto.randomUUID(),
    examId,
    taskId,
    studentId,
    version: 1,
    code: 'print(input())',
    sha256: '0'.repeat(64),
    arrivedAt: T0 + (n + 1) * 60_000,
    late: false,
    retryKey: crypto.randomUUID(),
  }));
  const [first, ...rest]: BatchItem[] = [
    db.insert(exams).values({
      id: examId,
      title: 'Load',
      joinCode: examId.slice(0, 9).toUpperCase(),
      opensAt: T0,
      closesAt: T0 + HOUR,
      phase: 'published',
      settings: DEFAULT_SETTINGS,
      draft: snapshot,
      currentVersion: 1,
      closedAt: options.closed ? T0 + HOUR + LIMITS.graceMs : null,
      createdBy: professor,
      createdAt: T0 - HOUR,
      updatedAt: T0 - HOUR,
    }),
    db.insert(examVersions).values({
      examId,
      version: 1,
      snapshot,
      studentView: buildStudentView(snapshot),
      note: '',
      createdAt: T0 - HOUR,
    }),
    ...chunked(users, studentIds, (ids) =>
      db.insert(users).values(
        ids.map((id) => ({
          id,
          email: `${id}@load.invalid`,
          name: `Student ${id.slice(0, 4)}`,
          role: 'student' as const,
          enrolmentNo: null,
          createdAt: T0 - HOUR,
        })),
      ),
    ),
    ...chunked(
      examMembers,
      [
        { userId: professor, role: 'professor' as const, enrolmentNo: null },
        {
          userId: student1,
          role: 'student' as const,
          enrolmentNo: DEMO_USERS.student1.enrolmentNo,
        },
        ...studentIds.map((userId, i) => ({
          userId,
          role: 'student' as const,
          enrolmentNo: String(70_000_000 + i),
        })),
      ],
      (rows) => db.insert(examMembers).values(rows.map((r) => ({ ...r, examId, joinedAt: T0 }))),
    ),
    ...chunked(submissions, submissionRows, (rows) => db.insert(submissions).values(rows)),
    // `removed` is false, so these change no grade: only a query without its exam notices them.
    ...chunked(
      criterionAdjustments,
      taskIds.flatMap((taskId) =>
        Array.from({ length: 10 }, () => ({
          examId,
          taskId,
          criterionId: crypto.randomUUID(),
          removed: false,
          keepAsBonus: false,
          decidedBy: professor,
          decidedAt: T0,
        })),
      ),
      (rows) => db.insert(criterionAdjustments).values(rows),
    ),
  ];
  if (!first) throw new Error('seedLoadExam built no statements');
  await db.batch([first, ...rest]);
  return { examId, taskIds, studentIds };
}

/**
 * CAP-8. Sends `method path(exam)` as `user` to an exam with 150 students and 2 submissions per
 * task, then to one with 300 students and 4 (four times the submissions), and checks the rows D1
 * reads. 'linear': at most 5 times as many (twice as many students and submissions per task
 * already make 8 when a query grows with their square). 'none': at most 1.25 times as many, for a
 * request about one student, which must not grow with the class. Either way the first exam's
 * request must read no more after the second exam exists, or it reads other exams' rows.
 * `setup` adds the rows of your module's own tables to each exam before the request.
 */
export async function expectRowsGrowth(options: {
  user: DemoUser;
  growth: 'linear' | 'none';
  method?: string;
  path: (exam: LoadExam) => string;
  body?: (exam: LoadExam) => unknown;
  closed?: boolean;
  setup?: (db: Db, exam: LoadExam) => Promise<void>;
}): Promise<{ small: number; large: number }> {
  const db = createDb(env.DB);
  const { cookie } = await signIn(options.user);
  const method = options.method ?? 'GET';
  const measure = async (exam: LoadExam) => {
    const counted = countRowsRead();
    const body = options.body?.(exam);
    const res = await app.request(
      `/api${options.path(exam)}`,
      {
        method,
        headers: { Cookie: cookie, Origin: env.APP_ORIGIN },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      counted.env,
      createExecutionContext(), // for waitUntil (grading.trial)
    );
    if (!res.ok) {
      throw new Error(
        `${method} ${options.path(exam)} answered ${res.status}: ${await res.text()}`,
      );
    }
    return counted.statements;
  };
  const sum = (statements: ReadRows[]) => statements.reduce((n, s) => n + s.rows, 0);
  const top = (statements: ReadRows[]) =>
    [...statements]
      .sort((a, b) => b.rows - a.rows)
      .slice(0, 5)
      .map((s) => `  ${s.rows} rows: ${s.sql.slice(0, 300)}`)
      .join('\n');

  const small = await seedLoadExam(db, { students: 150, perTask: 2, closed: options.closed });
  await options.setup?.(db, small);
  const smallBefore = await measure(small);
  const large = await seedLoadExam(db, { students: 300, perTask: 4, closed: options.closed });
  await options.setup?.(db, large);
  const smallAfter = await measure(small);
  const largeRun = await measure(large);

  const [s1, s2, l] = [sum(smallBefore), sum(smallAfter), sum(largeRun)];
  const what = `${method} ${options.path({ examId: ':examId', taskIds: [':taskId'], studentIds: [] })}`;
  if (s2 > s1 * 1.05 + 2) {
    throw new Error(
      `CAP-8: ${what} read ${s1} rows, and ${s2} once a second exam existed, so it reads other exams' rows. Its biggest statements then:\n${top(smallAfter)}`,
    );
  }
  const allowed = options.growth === 'linear' ? s1 * 5 : s1 * 1.25 + 2;
  if (l > allowed) {
    throw new Error(
      `CAP-8: ${what} read ${s1} rows at 150 students and ${l} at 300 (${(l / Math.max(s1, 1)).toFixed(1)} times); '${options.growth}' allows ${Math.floor(allowed)}. Its biggest statements at 300:\n${top(largeRun)}`,
    );
  }
  return { small: s1, large: l };
}
