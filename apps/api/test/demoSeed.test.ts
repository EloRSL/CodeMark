import { env } from 'cloudflare:workers';
import { DEMO_EXAM_IDS, DEMO_SUBMISSION_IDS } from '@codemark/core/demo';
import { buildStudentView, expectNoHiddenData, sha256Hex, stateOf } from '@codemark/core';
import { ExamForStudent } from '@codemark/contracts';
import { signIn } from './client';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { demoSeedSql } from '../seed/sql';
import {
  users,
  exams,
  examVersions,
  examMembers,
  submissions,
  hiddenResults,
  scoreRecords,
  scoreHistory,
  aiRequests,
  jobs,
} from '../src/db/schema';

const db = createDb(env.DB);

describe('full demo seed', () => {
  it('applies the demo seed over existing demo users', async () => {
    await db.update(users).set({ locale: 'en' });

    const existingUsers = await db.select().from(users);
    await db.delete(jobs);
    await db.delete(scoreHistory);
    await db.delete(scoreRecords);
    await db.delete(aiRequests);
    await db.delete(hiddenResults);
    await db.delete(submissions);
    await db.delete(examMembers);
    await db.delete(examVersions);
    await db.delete(exams);

    await env.DB.batch(demoSeedSql(Date.now()).map((statement) => env.DB.prepare(statement)));

    expect(await db.select().from(users)).toEqual(existingUsers);
    expect(await db.select().from(exams)).toHaveLength(3);
    expect(await db.select().from(examMembers)).toHaveLength(12);
  });
  it('rejects a demo email associated with a different user ID', async () => {
    const existingUser = (await db.select().from(users))[0]!;

    const statements = demoSeedSql(Date.now()).filter((statement) =>
      statement.startsWith('INSERT INTO users ('),
    );

    await expect(
      env.DB.batch([
        env.DB.prepare('UPDATE users SET id = ? WHERE id = ?').bind(
          '00000000-0000-4000-8000-000000009999',
          existingUser.id,
        ),
        ...statements.map((statement) => env.DB.prepare(statement)),
      ]),
    ).rejects.toThrow('UNIQUE constraint failed: users.email');
  });

  it('creates all documented demo rows', async () => {
    expect(await db.select().from(users)).toHaveLength(4);
    expect(await db.select().from(exams)).toHaveLength(3);
    expect(await db.select().from(examVersions)).toHaveLength(3);
    expect(await db.select().from(examMembers)).toHaveLength(12);
    expect(await db.select().from(submissions)).toHaveLength(4);
    expect(await db.select().from(hiddenResults)).toHaveLength(2);
    expect(await db.select().from(scoreRecords)).toHaveLength(4);
    expect(await db.select().from(scoreHistory)).toHaveLength(4);
    expect(await db.select().from(aiRequests)).toHaveLength(1);
    expect(await db.select().from(jobs)).toHaveLength(2);
  });
  it('creates the documented memberships for every exam', async () => {
    const members = await db.select().from(examMembers);

    const expected = Object.values(DEMO_EXAM_IDS).flatMap((examId) => [
      {
        examId,
        userId: '00000000-0000-4000-8000-000000000001',
        role: 'professor',
        enrolmentNo: null,
      },
      {
        examId,
        userId: '00000000-0000-4000-8000-000000000002',
        role: 'student',
        enrolmentNo: '63240001',
      },
      {
        examId,
        userId: '00000000-0000-4000-8000-000000000003',
        role: 'student',
        enrolmentNo: '63240002',
      },
      {
        examId,
        userId: '00000000-0000-4000-8000-000000000004',
        role: 'student',
        enrolmentNo: '63240003',
      },
    ]);

    expect(members).toHaveLength(12);

    expect(
      members.map(({ examId, userId, role, enrolmentNo }) => ({
        examId,
        userId,
        role,
        enrolmentNo,
      })),
    ).toEqual(expect.arrayContaining(expected));
  });
  it('creates open, practice and closed exams', async () => {
    const demo = await db.select().from(exams).where(eq(exams.id, DEMO_EXAM_IDS.demo)).get();

    const practice = await db
      .select()
      .from(exams)
      .where(eq(exams.id, DEMO_EXAM_IDS.practice))
      .get();

    const closed = await db.select().from(exams).where(eq(exams.id, DEMO_EXAM_IDS.closed)).get();

    expect(demo).toBeDefined();
    expect(practice).toBeDefined();
    expect(closed).toBeDefined();

    const r = demo!.opensAt;

    expect(stateOf(demo!, r)).toBe('open');
    expect(stateOf(practice!, r)).toBe('open');
    expect(stateOf(closed!, r)).toBe('closed');

    expect(demo!.closesAt).toBe(r + 2 * 60 * 60_000);
    expect(practice!.practice).toBe(true);
    expect(practice!.closesAt).toBeNull();
    expect(closed!.closesAt).toBe(r - 60 * 60_000);
    expect(demo!.title).toBe('Demo exam');
    expect(demo!.joinCode).toBe('DEMO-2026');
    expect(demo!.practice).toBe(false);
    expect(demo!.closedAt).toBeNull();

    expect(practice!.title).toBe('Practice');
    expect(practice!.joinCode).toBe('PRACTICE');
    expect(practice!.opensAt).toBe(r - 24 * 60 * 60_000);
    expect(practice!.closedAt).toBeNull();

    expect(closed!.title).toBe('Closed exam');
    expect(closed!.joinCode).toBe('CLOSED-2026');
    expect(closed!.practice).toBe(false);
    expect(closed!.opensAt).toBe(r - 3 * 60 * 60_000);
    expect(closed!.closedAt).toBe(r - 59 * 60_000);

    for (const exam of [demo!, practice!, closed!]) {
      expect(exam.phase).toBe('published');
      expect(exam.currentVersion).toBe(1);
      expect(exam.releasedAt).toBeNull();
    }
  });

  it('stores student views without hidden test data', async () => {
    const versions = await db.select().from(examVersions);

    expect(versions).toHaveLength(3);

    for (const version of versions) {
      expect(version.version).toBe(1);
      expect(version.studentView).toEqual(buildStudentView(version.snapshot));
    }
  });
  it('does not expose hidden test data to students in seeded exams', async () => {
    const student = await signIn('student1');
    const versions = await db.select().from(examVersions);

    expect(versions).toHaveLength(3);

    for (const version of versions) {
      const response = await student.request('GET', `/exams/${version.examId}`);

      expect(response.status).toBe(200);

      const body: unknown = await response.json();

      expectNoHiddenData(body, version.snapshot);

      const detail = ExamForStudent.parse(body);

      expect(detail.view).not.toBeNull();

      expect(() => expectNoHiddenData(version.snapshot, version.snapshot)).toThrow('SEC-1');
    }
  });
  it('stores the correct SHA-256 hash for every submission', async () => {
    const rows = await db.select().from(submissions);

    expect(rows).toHaveLength(4);

    for (const submission of rows) {
      expect(submission.sha256).toBe(await sha256Hex(submission.code));
    }
  });

  it('marks only the fixed Bor submission as late and pending', async () => {
    const rows = await db.select().from(submissions);
    const demo = await db.select().from(exams).where(eq(exams.id, DEMO_EXAM_IDS.demo)).get();

    const r = demo!.opensAt;

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: DEMO_SUBMISSION_IDS.ana,
          arrivedAt: r - 70 * 60_000,
          late: false,
          lateDecision: null,
        }),
        expect.objectContaining({
          id: DEMO_SUBMISSION_IDS.bor,
          arrivedAt: r - 65 * 60_000,
          late: false,
          lateDecision: null,
        }),
        expect.objectContaining({
          id: DEMO_SUBMISSION_IDS.cvetka,
          arrivedAt: r - 62 * 60_000,
          late: false,
          lateDecision: null,
        }),
        expect.objectContaining({
          id: DEMO_SUBMISSION_IDS.borLate,
          arrivedAt: r - 55 * 60_000,
          late: true,
          lateDecision: 'pending',
        }),
      ]),
    );

    expect(rows.filter((submission) => submission.late)).toEqual([
      expect.objectContaining({
        id: DEMO_SUBMISSION_IDS.borLate,
        late: true,
        lateDecision: 'pending',
      }),
    ]);
  });

  it('stores hidden checks for Ana and Bor only', async () => {
    const rows = await db.select().from(hiddenResults);

    expect(rows).toHaveLength(2);

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          submissionId: DEMO_SUBMISSION_IDS.ana,
          passed: 3,
          total: 3,
        }),
        expect.objectContaining({
          submissionId: DEMO_SUBMISSION_IDS.bor,
          passed: 2,
          total: 3,
        }),
      ]),
    );

    const bor = rows.find((row) => row.submissionId === DEMO_SUBMISSION_IDS.bor);
    const ana = rows.find((row) => row.submissionId === DEMO_SUBMISSION_IDS.ana);
    expect(
      ana!.results.map(({ testId, stdout, passed, exitCode }) => ({
        testId,
        stdout,
        passed,
        exitCode,
      })),
    ).toEqual([
      {
        testId: '00000000-0000-4000-8000-000000000403',
        stdout: '36\n',
        passed: true,
        exitCode: 0,
      },
      {
        testId: '00000000-0000-4000-8000-000000000404',
        stdout: '9\n',
        passed: true,
        exitCode: 0,
      },
      {
        testId: '00000000-0000-4000-8000-000000000405',
        stdout: '1\n',
        passed: true,
        exitCode: 0,
      },
    ]);

    expect(
      bor!.results.map(({ testId, stdout, passed, exitCode }) => ({
        testId,
        stdout,
        passed,
        exitCode,
      })),
    ).toEqual([
      {
        testId: '00000000-0000-4000-8000-000000000403',
        stdout: '36\n',
        passed: true,
        exitCode: 0,
      },
      {
        testId: '00000000-0000-4000-8000-000000000404',
        stdout: '',
        passed: false,
        exitCode: 1,
      },
      {
        testId: '00000000-0000-4000-8000-000000000405',
        stdout: '1\n',
        passed: true,
        exitCode: 0,
      },
    ]);

    expect(bor!.results.filter((result) => !result.passed)).toEqual([
      expect.objectContaining({
        exitCode: 1,
        stderr: expect.stringContaining('ValueError'),
      }),
    ]);
  });

  it('stores four unconfirmed suggestions and their history', async () => {
    const scores = await db.select().from(scoreRecords);
    const history = await db.select().from(scoreHistory);

    expect(scores).toHaveLength(4);
    expect(history).toHaveLength(4);

    for (const score of scores) {
      expect(score.submissionId).toBe(DEMO_SUBMISSION_IDS.ana);
      expect(score.state).toBe('suggested');
      expect(score.points).toBeNull();

      expect(history).toContainEqual(
        expect.objectContaining({
          scoreRecordId: score.id,
          oldState: null,
          newState: 'suggested',
          newPoints: score.suggestedPoints,
        }),
      );
    }

    expect(
      scores.map((score) => ({
        criterionId: score.criterionId,
        suggestedPoints: score.suggestedPoints,
        source: score.source,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          criterionId: '00000000-0000-4000-8000-000000000301',
          suggestedPoints: 1,
          source: 'ai',
        },
        {
          criterionId: '00000000-0000-4000-8000-000000000302',
          suggestedPoints: 2,
          source: 'ai',
        },
        {
          criterionId: '00000000-0000-4000-8000-000000000303',
          suggestedPoints: 1,
          source: 'ai',
        },
        {
          criterionId: '00000000-0000-4000-8000-000000000304',
          suggestedPoints: 3,
          source: 'tests',
        },
      ]),
    );
  });

  it('stores a completed Ana job and a queued Bor job', async () => {
    const rows = await db.select().from(jobs);

    expect(rows).toHaveLength(2);

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dedupeKey: `grade:${DEMO_SUBMISSION_IDS.ana}`,
          status: 'done',
          attempts: 1,
        }),
        expect.objectContaining({
          dedupeKey: `grade:${DEMO_SUBMISSION_IDS.bor}`,
          status: 'queued',
          attempts: 0,
        }),
      ]),
    );

    expect(await db.select().from(aiRequests)).toEqual([
      expect.objectContaining({
        submissionId: DEMO_SUBMISSION_IDS.ana,
        model: 'fake',
        status: 'ok',
      }),
    ]);
  });
});
