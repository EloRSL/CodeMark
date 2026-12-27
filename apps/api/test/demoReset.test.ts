import { DEMO_EXAM_IDS, DEMO_SUBMISSION_IDS, DEMO_USERS } from '@codemark/core/demo';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { DEMO_EXAM_CLOSES_AT, demoResetSql } from '../seed/demoReset';
import { demoSeedSql } from '../seed/sql';

// The demo reset of issue #183, on the test database that setup.ts seeded.

const R = Date.parse('2026-12-22T10:00:00Z');
const run = (statements: string[]) =>
  env.DB.batch(statements.map((statement) => env.DB.prepare(statement)));

async function tables(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name",
  ).all<{ name: string }>();
  return results.map((r) => r.name);
}

/** Every row of every table, as sorted JSON, so two databases compare with toEqual. */
async function snapshot(): Promise<Record<string, string[]>> {
  const all = await Promise.all(
    (await tables()).map(async (table) => {
      const { results } = await env.DB.prepare(`SELECT * FROM ${table}`).all();
      return [table, results.map((row) => JSON.stringify(row)).sort()] as const;
    }),
  );
  return Object.fromEntries(all);
}

/** The demo seed again under new IDs and join codes: a second set of exams in each seeded table. */
function seedCopy(suffix: string) {
  const users = new Set(Object.values(DEMO_USERS).map((u) => u.id));
  const ids = new Map<string, string>();
  const newId = (id: string) => {
    if (users.has(id)) return id;
    if (!ids.has(id)) ids.set(id, crypto.randomUUID());
    return ids.get(id)!;
  };
  const statements = demoSeedSql(R)
    .filter((statement) => !statement.startsWith('INSERT INTO users '))
    .map((statement) =>
      statement
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, newId)
        .replace(/'(DEMO-2026|PRACTICE|CLOSED-2026)'/g, `'$1-${suffix}'`),
    );
  return { statements, id: newId };
}

/** What visitors and a rehearsal leave behind, in every table that holds an exam's rows. */
const usedRows = (exam: string, submission: string) => [
  `UPDATE exams SET released_at = ${R} WHERE id = '${exam}';`,
  `INSERT INTO class_list (exam_id, enrolment_no) VALUES ('${exam}', '63249999');`,
  `INSERT INTO task_adjustments (exam_id, task_id, removed, keep_as_bonus, decided_by, decided_at) VALUES ('${exam}', '${crypto.randomUUID()}', 1, 0, '${DEMO_USERS.professor.id}', ${R});`,
  `INSERT INTO criterion_adjustments (exam_id, task_id, criterion_id, removed, keep_as_bonus, decided_by, decided_at) VALUES ('${exam}', '${crypto.randomUUID()}', '${crypto.randomUUID()}', 1, 0, '${DEMO_USERS.professor.id}', ${R});`,
  `INSERT INTO grading_rounds (id, submission_id, round, points, ai_request_id, created_at) VALUES ('${crypto.randomUUID()}', '${submission}', 2, NULL, NULL, ${R});`,
  `INSERT INTO notices (exam_id, user_id, kind, payload, created_at) VALUES ('${exam}', NULL, 'results_released', '{}', ${R});`,
  `INSERT INTO sandbox_queue (exam_id, queued_at, open_batches) VALUES ('${exam}', ${R}, 1);`,
  `INSERT INTO jobs (id, type, payload, status, attempts, run_after, locked_until, last_error, dedupe_key, created_at, updated_at) VALUES ('${crypto.randomUUID()}', 'grade.repeat', '{"submissionId":"${submission}","round":2}', 'queued', 0, ${R}, NULL, NULL, 'repeat:${submission}:2', ${R}, ${R});`,
  `INSERT INTO ai_requests (id, exam_id, submission_id, kind, model, prompt_version, attempt, input_tokens, output_tokens, neurons, status, error, latency_ms, created_at) VALUES ('${crypto.randomUUID()}', '${exam}', '${submission}', 'grade', 'fake', 1, 1, 10, 10, 0, 'ok', NULL, 1, ${R});`,
];

const realAiRequest = crypto.randomUUID();
const session = 'a'.repeat(64);
const { closed } = DEMO_EXAM_IDS;
const { ana } = DEMO_SUBMISSION_IDS;

/** The same exams again, created by another professor, with rows in every exam table. */
function othersExams() {
  const { statements, id } = seedCopy('OTHER');
  const examIds = Object.values(DEMO_EXAM_IDS).map((e) => `'${id(e)}'`);
  return [
    ...statements,
    `UPDATE exams SET created_by = '${crypto.randomUUID()}' WHERE id IN (${examIds.join(', ')});`,
    ...usedRows(id(closed), id(ana)),
  ];
}

/** The demo professor's exams used: a copy, the Closed exam released, a session and a real AI call. */
const used = [
  ...seedCopy('COPY').statements,
  ...usedRows(closed, ana),
  `INSERT INTO ai_requests (id, exam_id, submission_id, kind, model, prompt_version, attempt, input_tokens, output_tokens, neurons, status, error, latency_ms, created_at) VALUES ('${realAiRequest}', '${closed}', '${ana}', 'grade', '@cf/google/gemma-4-26b-a4b-it', 1, 1, 900, 300, 13.5, 'ok', NULL, 800, ${R});`,
  `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ('${session}', '${DEMO_USERS.student1.id}', ${R}, ${R + 86_400_000});`,
];

describe('demoResetSql', () => {
  it("puts every table back as a fresh seed leaves it, and keeps sessions, real AI calls and other professors' exams", async () => {
    await run(demoResetSql(R)); // over setup.ts's seed, with another R
    await run(othersExams()); // must survive every reset
    const fresh = await snapshot();
    const demo = await env.DB.prepare('SELECT closes_at FROM exams WHERE id = ?')
      .bind(DEMO_EXAM_IDS.demo)
      .first<{ closes_at: number }>();
    expect(demo?.closes_at).toBe(DEMO_EXAM_CLOSES_AT);

    await run(used);
    const before = await snapshot();
    for (const table of Object.keys(fresh)) {
      if (table !== 'users' && table !== 'sandbox_status' && table !== 'oauth_accounts')
        expect(before[table], table).not.toEqual(fresh[table]); // the use reached every table
    }

    await run(demoResetSql(R));
    const after = await snapshot();
    const kept = (row: string) => row.includes(realAiRequest) || row.includes(session);
    expect(after.ai_requests!.filter(kept)).toHaveLength(1);
    expect(after.sessions!.filter(kept)).toHaveLength(1);
    expect(
      Object.fromEntries(
        Object.entries(after).map(([t, rows]) => [t, rows.filter((r) => !kept(r))]),
      ),
    ).toEqual(fresh);
  });

  it("changes nothing while a job of the demo professor's exams runs, and ignores other jobs", async () => {
    const job = (submission: string) =>
      `INSERT INTO jobs (id, type, payload, status, attempts, run_after, locked_until, last_error, dedupe_key, created_at, updated_at) VALUES ('${crypto.randomUUID()}', 'grade.submission', '{"submissionId":"${submission}"}', 'running', 1, ${R}, ${R}, NULL, 'running:${submission}', ${R}, ${R});`;
    await run([...demoResetSql(R), job(crypto.randomUUID())]);
    await run(demoResetSql(R)); // the other job runs on, and the reset goes through

    await run([job(ana)]);
    const before = await snapshot();
    await expect(run(demoResetSql(R + 1000))).rejects.toThrow(/still running, nothing was reset/);
    expect(await snapshot()).toEqual(before);
    await run(["DELETE FROM jobs WHERE dedupe_key LIKE 'running:%';"]);
  });

  it('keeps two hours for the Demo exam when it resets after 2027-01-06', async () => {
    const later = Date.parse('2027-01-10T09:00:00Z');
    await run(demoResetSql(later));
    const demo = await env.DB.prepare('SELECT opens_at, closes_at FROM exams WHERE id = ?')
      .bind(DEMO_EXAM_IDS.demo)
      .first<{ opens_at: number; closes_at: number }>();
    expect(demo).toEqual({ opens_at: later, closes_at: later + 2 * 60 * 60_000 });
  });

  it('deletes from every table that holds an exam or a submission', async () => {
    const reset = demoResetSql(R).join('\n');
    for (const table of await tables()) {
      const { results } = await env.DB.prepare(
        `SELECT name FROM pragma_table_info('${table}')`,
      ).all<{ name: string }>();
      const columns = results.map((c) => c.name);
      if (['exam_id', 'submission_id', 'score_record_id'].some((c) => columns.includes(c)))
        expect(reset, table).toContain(`DELETE FROM ${table} `);
    }
  });
});
